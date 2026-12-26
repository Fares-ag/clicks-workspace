/**
 * The office phone system in Sanad (25 Dec 2026).
 *
 * The phone system (FIBERME FCM7105) is only reachable inside the office, so
 * a small program on an office computer (tools/phone-link) reads it there and
 * calls out to this API. Nothing on the internet connects to the office.
 *
 *   - live calls: kept in memory only, for the caller card;
 *   - ended calls: PhoneCall rows, matched to leads and jobs by the number;
 *   - recordings: passed straight from the phone system to the person who
 *     pressed Play. No copy is written anywhere.
 *
 * Live calls and Play requests live in this process. The admin API runs as
 * one instance; with more, the link program and a browser could be talking to
 * different ones, and this would need a shared store.
 *
 *   PHONE_LINK_KEY_SHA256     SHA-256 of the link program's key. Not set: the
 *                             whole feature is off and nothing is shown.
 *   PHONE_LINK_COUNTRY        the office's market, default QA.
 *   PHONE_RECORDINGS_INSURER  "1" lets recordings of insurers' cases play.
 */
const crypto = require("crypto");
const PhoneCall = require("../../../clicks-shared/models/PhoneCall");
const Lead = require("../models/Lead");
const Job = require("../models/Job");
const { getCountry, normalizeCode, DEFAULT_COUNTRY_CODE } = require("../../../clicks-shared/services/countryRegistry");
const { normalizePhoneForCountry, digitsOnly } = require("../../../clicks-shared/utils/phone");

const ONLINE_MS = 60 * 1000;
/** A live list the program has not repeated for this long is no longer true. */
const LIVE_MS = 45 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
/** Fewer digits than this is an extension, not a customer. */
const MIN_OUTSIDE_DIGITS = 7;
const PLAY_PICKUP_MS = 20 * 1000;
const PLAY_START_MS = 60 * 1000;
const RINGING = new Set(["ringing", "dialing", "progress"]);

const state = { lastSeen: 0, live: [], liveAt: 0, plays: new Map(), queue: [], waiter: null };

function linkCountryCode() {
  return normalizeCode(process.env.PHONE_LINK_COUNTRY) || DEFAULT_COUNTRY_CODE;
}

function configured() {
  return /^[0-9a-f]{64}$/i.test(String(process.env.PHONE_LINK_KEY_SHA256 || "").trim());
}

function enabledFor(country) {
  return configured() && country?.code === linkCountryCode();
}

/** Compares the program's key with the stored fingerprint, in constant time. */
function keyMatches(key) {
  if (!configured() || !key) return false;
  const given = crypto.createHash("sha256").update(String(key)).digest();
  return crypto.timingSafeEqual(given, Buffer.from(process.env.PHONE_LINK_KEY_SHA256.trim(), "hex"));
}

function online() {
  return Date.now() - state.lastSeen < ONLINE_MS;
}

function seen() {
  state.lastSeen = Date.now();
}

const text = (value, max = 80) => String(value ?? "").trim().slice(0, max);
const isOutside = (number) => digitsOnly(number).length >= MIN_OUTSIDE_DIGITS;

/** A number as the phone system shows it, in E.164; "" when hidden. */
function customerNumber(raw, country, { dialled = false } = {}) {
  const typed = text(raw, 40);
  if (!isOutside(typed)) return "";
  let digits = digitsOnly(typed);
  const max = Number(country?.nationalLength?.max) || 0;
  // Dialled with the 9 or 0 that gets an outside line.
  if (dialled && !typed.startsWith("+") && max && digits.length === max + 1 && /^[09]/.test(digits)) {
    digits = digits.slice(1);
    return normalizePhoneForCountry(digits, country);
  }
  return normalizePhoneForCountry(typed.startsWith("+") ? typed : digits, country);
}

const callKey = (code, pbxId) => `${code}-${pbxId}`;
const validPbxId = (id) => /^[\w.:-]{1,64}$/.test(id);

// ---------------------------------------------------------------------------
// From the link program
// ---------------------------------------------------------------------------

/**
 * The calls on the phone system now. One call can be several lines (each phone
 * it rings), so they are joined by callId. Only customers calling in are kept.
 */
async function setLive(items) {
  const code = linkCountryCode();
  const country = await getCountry(code);
  const calls = new Map();
  for (const item of Array.isArray(items) ? items.slice(0, 200) : []) {
    const id = text(item?.callId || item?.id, 64);
    const number = text(item?.from?.number, 40);
    // An extension dialling out has its own short number as the caller.
    if (!validPbxId(id) || (number && /^\d+$/.test(number) && !isOutside(number))) continue;
    const ringing = RINGING.has(text(item?.state, 20).toLowerCase());
    const known = calls.get(id);
    if (known) {
      known.ringing = known.ringing || ringing;
      continue;
    }
    const before = state.live.find((c) => c.id === id);
    calls.set(id, { id, phone: customerNumber(number, country), ringing, firstSeen: before?.firstSeen || Date.now() });
  }
  state.live = [...calls.values()];
  state.liveAt = Date.now();
}

/** Newest customer call in progress, ringing ones first. */
function currentLiveCalls() {
  if (Date.now() - state.liveAt > LIVE_MS) return [];
  return [...state.live].sort((a, b) => Number(b.ringing) - Number(a.ringing) || b.firstSeen - a.firstSeen);
}

/** "2026-12-25T20:12:03" on the phone system's clock, with its offset. */
function pbxTime(value, offset) {
  const local = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})/.exec(text(value, 40));
  if (!local) return null;
  const date = new Date(`${local[1]}${offset}`);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Saves ended calls. Calls between two extensions are not kept. */
async function saveCalls(items, utcOffset) {
  const code = linkCountryCode();
  const country = await getCountry(code);
  const offset = /^[+-]\d{2}:\d{2}$/.test(String(utcOffset || "")) ? utcOffset : "+03:00";
  const ops = [];
  for (const item of Array.isArray(items) ? items.slice(0, 500) : []) {
    const pbxId = text(item?.id, 64);
    const direction = text(item?.direction, 20).toLowerCase();
    const startedAt = pbxTime(item?.start, offset);
    if (!validPbxId(pbxId) || !startedAt || !["inbound", "outbound"].includes(direction)) continue;
    const inbound = direction === "inbound";
    const available = item?.recording?.available === true;
    ops.push({
      updateOne: {
        filter: { _id: callKey(code, pbxId) },
        update: {
          $set: {
            countryCode: code,
            pbx_id: pbxId,
            complete: true,
            direction,
            status: text(item?.status, 30).toLowerCase(),
            phone: inbound
              ? customerNumber(item?.from?.number, country)
              : customerNumber(item?.to, country, { dialled: true }),
            started_at: startedAt,
            ended_at: pbxTime(item?.end, offset),
            talk_seconds: Math.max(0, Math.round(Number(item?.talkTime) || 0)),
            extension: text(inbound ? item?.answeredBy : item?.from?.number, 20),
            line: text(item?.trunk, 60),
            has_recording: available,
            no_recording_reason: available ? "" : text(item?.recording?.reason, 40),
          },
        },
        upsert: true,
      },
    });
  }
  if (ops.length) await PhoneCall.bulkWrite(ops, { ordered: false });
  return ops.length;
}

// ---------------------------------------------------------------------------
// Who is calling
// ---------------------------------------------------------------------------

const OPEN_JOB = ["pending", "assigned", "accepted", "en_route", "arrived", "in_progress", "on_hold"];
const DESCRIBE_MS = 15 * 1000;
const described = new Map();
const fullName = (row) => [row?.first_name ?? row?.firstName, row?.last_name ?? row?.lastName].filter(Boolean).join(" ").trim();
const carText = (parts) => parts.filter((p) => p && p !== "Unknown").join(" ");

/** What Sanad knows about a number: the person, their open job, car and membership. */
async function describeCaller(phone) {
  if (!phone) return { phone: "", known: false, name: "", pastJobs: 0 };
  const hit = described.get(phone);
  if (hit && Date.now() - hit.at < DESCRIBE_MS) return hit.value;
  if (described.size > 300) described.clear();
  // Kept as a promise, so ten open tabs asking at once make one look-up.
  const value = lookUp(phone);
  described.set(phone, { at: Date.now(), value });
  value.catch(() => described.delete(phone));
  return value;
}

async function lookUp(phone) {
  const Customer = require("../models/Customer");
  const country = await getCountry(linkCountryCode());
  const tail = digitsOnly(phone).slice(-8);
  const same = (row) => normalizePhoneForCountry(row.clientMobileNumber, country) === phone;
  const [customer, jobRows, leadRows] = await Promise.all([
    Customer.findOne({ phone_number: phone, deleted_at: null }).select("first_name last_name").lean(),
    Job.find({ search_phone: tail, deleted_at: null })
      .sort({ createdAt: -1 })
      .limit(60)
      .select("clientName clientMobileNumber job_status jobType location location_label assignedTechnician vehicleMake vehicleModel vehicleYear licensePlate createdAt")
      .populate("assignedTechnician", "firstName")
      .lean(),
    Lead.find({ search_phone: tail, status: { $in: Lead.OPEN_LEAD_STATUSES } })
      .sort({ createdAt: -1 })
      .limit(20)
      .select("clientName clientMobileNumber inquiry")
      .lean(),
  ]);
  const jobs = jobRows.filter(same);
  const lead = leadRows.find(same) || null;
  const openJob = jobs.find((j) => OPEN_JOB.includes(j.job_status)) || null;

  let membershipUntil = null;
  let car = "";
  if (customer) {
    const CustomerSubscription = require("../../../clicks-shared/models/CustomerSubscription");
    const membership = await CustomerSubscription.findOne({
      customer_id: customer._id, status: "active", endDate: { $gte: new Date() },
    }).sort({ endDate: -1 }).select("endDate").lean();
    membershipUntil = membership?.endDate || null;
  }
  const carJob = openJob || jobs.find((j) => j.vehicleMake);
  if (carJob) {
    car = [carText([carJob.vehicleYear, carJob.vehicleMake, carJob.vehicleModel]), carJob.licensePlate].filter(Boolean).join(" · ");
  }
  const isPin = (s) => /^\s*-?\d+(\.\d+)?\s*,\s*-?\d+(\.\d+)?\s*$/.test(s || "");
  return {
    phone,
    known: Boolean(customer || jobs.length || lead),
    name: fullName(customer) || jobs[0]?.clientName || lead?.clientName || "",
    customer_id: customer ? String(customer._id) : null,
    pastJobs: jobs.filter((j) => j.job_status === "completed").length,
    openJob: openJob
      ? {
          id: String(openJob._id),
          type: openJob.jobType || "",
          status: openJob.job_status,
          technician: openJob.assignedTechnician?.firstName || "",
          place: openJob.location_label || (isPin(openJob.location) ? "" : openJob.location) || "",
        }
      : null,
    openLead: lead ? { id: String(lead._id), inquiry: lead.inquiry || "" } : null,
    car,
    membershipUntil,
  };
}

/** The caller card: the newest customer on the line, or null. */
async function liveCard() {
  const call = currentLiveCalls()[0];
  if (!call) return null;
  return { id: call.id, ringing: call.ringing, caller: await describeCaller(call.phone) };
}

// ---------------------------------------------------------------------------
// Missed calls
// ---------------------------------------------------------------------------

const MISSED_WINDOW_MS = DAY_MS;

/**
 * Callers from the last 24 hours nobody has spoken to since: no answered call
 * either way, no new lead and no new job after their last missed one.
 */
async function missedCalls() {
  const rows = await PhoneCall.find({
    direction: "inbound", complete: true, status: { $ne: "answered" }, phone: { $ne: "" }, cleared_at: null,
    started_at: { $gte: new Date(Date.now() - MISSED_WINDOW_MS) },
  }).sort({ started_at: -1 }).limit(300).select("phone started_at").lean();
  const byPhone = new Map();
  for (const row of rows) {
    const entry = byPhone.get(row.phone);
    if (entry) entry.times += 1;
    else byPhone.set(row.phone, { phone: row.phone, at: row.started_at, times: 1 });
  }
  if (!byPhone.size) return [];

  const phones = [...byPhone.keys()];
  const oldest = new Date(Math.min(...[...byPhone.values()].map((e) => e.at.getTime())));
  const tails = phones.map((p) => digitsOnly(p).slice(-8));
  const country = await getCountry(linkCountryCode());
  const [spoken, leads, jobs] = await Promise.all([
    PhoneCall.find({ phone: { $in: phones }, status: "answered", started_at: { $gte: oldest } }).select("phone started_at").lean(),
    Lead.find({ search_phone: { $in: tails }, createdAt: { $gte: oldest } }).select("clientMobileNumber createdAt").lean(),
    Job.find({ search_phone: { $in: tails }, createdAt: { $gte: oldest } }).select("clientMobileNumber createdAt").lean(),
  ]);
  const settle = (phone, at) => {
    const entry = byPhone.get(phone);
    if (entry && at > entry.at) byPhone.delete(phone);
  };
  spoken.forEach((c) => settle(c.phone, c.started_at));
  [...leads, ...jobs].forEach((r) => settle(normalizePhoneForCountry(r.clientMobileNumber, country), r.createdAt));
  currentLiveCalls().forEach((c) => byPhone.delete(c.phone));

  const open = [...byPhone.values()].slice(0, 20);
  return Promise.all(open.map(async (e) => ({ ...e, caller: await describeCaller(e.phone) })));
}

async function clearMissed(phone, adminId) {
  const res = await PhoneCall.updateMany(
    { phone, direction: "inbound", status: { $ne: "answered" }, cleared_at: null },
    { $set: { cleared_at: new Date(), cleared_by: adminId } }
  );
  return res.modifiedCount || 0;
}

// ---------------------------------------------------------------------------
// Calls of a lead and of the job it became
// ---------------------------------------------------------------------------

const AROUND_MS = DAY_MS;
const MAX_CALLS = 50;

function insurerHeld(...rows) {
  if (String(process.env.PHONE_RECORDINGS_INSURER || "") === "1") return false;
  return rows.some((r) => r?.insurer?.insurer_id || r?.dealerMove?.insurer_id);
}

/**
 * Calls with the customer from a day before the lead (or job) was made until
 * a day after it ended, plus any call the lead was started from.
 */
async function callsAround(lead, job) {
  const country = await getCountry(linkCountryCode());
  const phones = [...new Set([lead, job].filter(Boolean).map((r) => normalizePhoneForCountry(r.clientMobileNumber, country)).filter(Boolean))];
  const starts = [lead?.createdAt, job?.createdAt].filter(Boolean).map((d) => d.getTime());
  const end = job ? job.completed_at || job.cancelled_at : lead?.lost_at;
  const window = {
    $gte: new Date(Math.min(...starts) - AROUND_MS),
    $lte: new Date((end ? new Date(end).getTime() : Date.now()) + AROUND_MS),
  };
  const or = [{ phone: { $in: phones }, started_at: window }];
  if (lead) or.push({ lead_id: lead._id });
  return PhoneCall.find({ complete: true, $or: or }).sort({ started_at: 1 }).limit(MAX_CALLS).lean();
}

const LEAD_FIELDS = "clientMobileNumber createdAt lost_at job_id insurer dealerMove";
const JOB_FIELDS = "clientMobileNumber createdAt completed_at cancelled_at lead_id insurer dealerMove";

async function loadPair(kind, id) {
  if (kind === "lead") {
    const lead = await Lead.findById(id).select(LEAD_FIELDS).lean();
    const job = lead?.job_id ? await Job.findById(lead.job_id).select(JOB_FIELDS).lean() : null;
    return { row: lead, lead, job };
  }
  const job = await Job.findById(id).select(JOB_FIELDS).lean();
  const lead = job ? await Lead.findOne(job.lead_id ? { _id: job.lead_id } : { job_id: job._id }).select(LEAD_FIELDS).lean() : null;
  return { row: job, lead, job };
}

/** { calls, insurerCase } for a lead or a job, or null when there is no such row. */
async function callsFor(kind, id) {
  const { row, lead, job } = await loadPair(kind, id);
  if (!row) return null;
  return { calls: await callsAround(lead, job), insurerCase: insurerHeld(lead, job) };
}

/** Ties a new lead to the call it was started from, which may still be going on. */
async function linkLead(pbxId, lead) {
  const id = text(pbxId, 64);
  if (!configured() || !validPbxId(id)) return;
  const code = linkCountryCode();
  if ((lead.countryCode || DEFAULT_COUNTRY_CODE) !== code) return;
  const live = state.live.find((c) => c.id === id);
  if (!live && !(await PhoneCall.exists({ _id: callKey(code, id) }))) return;
  await PhoneCall.updateOne(
    { _id: callKey(code, id) },
    { $set: { lead_id: lead._id }, $setOnInsert: { countryCode: code, pbx_id: id, phone: live?.phone || "", started_at: new Date() } },
    { upsert: true }
  );
}

// ---------------------------------------------------------------------------
// Playing a recording: browser <- this API <- link program <- phone system
// ---------------------------------------------------------------------------

function handOut() {
  while (state.waiter && state.queue.length) {
    const play = state.plays.get(state.queue.shift());
    if (!play) continue;
    const give = state.waiter;
    state.waiter = null;
    play.given = true;
    give({ id: play.id, call: play.pbxId });
  }
}

/** The link program waits here for something to do. Resolves null after `ms`. */
function nextPlay(ms, res) {
  // One program, one question at a time: a newer one ends the older.
  if (state.waiter) state.waiter(null);
  return new Promise((resolve) => {
    let timer = null;
    const answer = (value) => {
      clearTimeout(timer);
      if (state.waiter === answer) state.waiter = null;
      resolve(value);
    };
    timer = setTimeout(() => answer(null), ms);
    // The answer's side: a request with no body "closes" as soon as it is read.
    res.on("close", () => answer(null));
    state.waiter = answer;
    handOut();
  });
}

function endPlay(id) {
  const play = state.plays.get(id);
  if (!play) return null;
  clearTimeout(play.timer);
  state.plays.delete(id);
  return play;
}

/**
 * Asks the office for one recording. Resolves { stream, type, length } once it
 * starts to arrive, or { error, reason } with words for the person waiting.
 */
function requestRecording(call) {
  if (!online()) return Promise.resolve({ error: 503, reason: "offline" });
  return new Promise((resolve) => {
    const id = crypto.randomBytes(16).toString("hex");
    const play = { id, pbxId: call.pbx_id, resolve, given: false, timer: null };
    play.cancel = () => endPlay(id);
    play.timer = setTimeout(() => {
      if (!play.given) return void (endPlay(id) && resolve({ error: 503, reason: "offline" }));
      play.timer = setTimeout(() => endPlay(id) && resolve({ error: 504, reason: "slow" }), PLAY_START_MS);
    }, PLAY_PICKUP_MS);
    state.plays.set(id, play);
    state.queue.push(id);
    handOut();
  });
}

/** The office's answer to one request: the audio itself, or why there is none. */
function deliverRecording(id, stream, { type, length }) {
  const play = endPlay(id);
  if (!play) return false;
  play.resolve({ stream, type, length });
  return true;
}

function failRecording(id, reason) {
  const play = endPlay(id);
  if (!play) return false;
  play.resolve({ error: reason === "failed" ? 502 : 404, reason });
  return true;
}

function resetForTests() {
  for (const id of [...state.plays.keys()]) endPlay(id);
  if (state.waiter) state.waiter(null);
  Object.assign(state, { lastSeen: 0, live: [], liveAt: 0, queue: [], waiter: null });
  described.clear();
}

module.exports = {
  configured,
  enabledFor,
  keyMatches,
  linkCountryCode,
  online,
  seen,
  setLive,
  saveCalls,
  liveCard,
  missedCalls,
  clearMissed,
  callsFor,
  linkLead,
  nextPlay,
  requestRecording,
  deliverRecording,
  failRecording,
  resetForTests,
};
