/**
 * Alerts on the insurance portal (14 Dec 2026).
 *
 * What an insurer's staff hear about their cases, in the portal's bell, by
 * email and by text:
 *
 *   case_opened     the insurer's staff or Sanad's office opened a case
 *   not_covered     the case is the insurer's car, but this visit is not covered
 *   on_the_way      the technician set off (with minutes to arrival when known)
 *   arrived         the technician is with the car
 *   finished        the work is done (the case page has the report)
 *   running_late    no arrival within the insurer's response target (default 60 min)
 *   cancelled       the case was cancelled, or the office closed it without a visit
 *   cover_ending    08:00 Qatar time: the insurer's cars whose cover ends within 30 days
 *   contract_ending 08:00 Qatar time: the insurer's contract ends within 30 days
 *
 * One alert per event per case: InsurerAlert.key is unique, so a second
 * server, a retry or a re-run never writes (or sends) one twice. Each login
 * chooses per event where it hears (portal, email, text); a login that has
 * not chosen follows the account's defaults, set by the account owner.
 * Emails and texts go through the outbox: the admin API sends the emails
 * (mailer.js), the tech API the texts (its SMS provider).
 *
 * Nothing here ever breaks a job step: notifyInsurerCase never throws.
 * Never written into an alert: the technician's name, phone or photo, a
 * price, or Sanad's costs.
 */
const InsurerAlert = require("../models/InsurerAlert");
const Insurer = require("../models/Insurer");
const InsurerUser = require("../models/InsurerUser");
const OutboxEvent = require("../models/OutboxEvent");
const { captureHandledError, captureException } = require("../middleware/sentry");
const { runUnscoped } = require("../utils/countryContext");

const EVENTS = [
  "case_opened",
  "not_covered",
  "on_the_way",
  "arrived",
  "finished",
  "running_late",
  "cancelled",
  "car_coming",
  "cover_ending",
  "contract_ending",
];
const CASE_EVENTS = EVENTS.filter((e) => e !== "cover_ending" && e !== "contract_ending");
const CHANNELS = ["portal", "email", "text"];

/** What the settings page shows for each event. */
const EVENT_INFO = {
  case_opened: { label: "Case opened", hint: "Your team or Sanad's office opened a case for one of your cars" },
  not_covered: { label: "Not covered", hint: "A case for your car that your cover does not pay for" },
  on_the_way: { label: "Technician on the way", hint: "The technician set off, with the expected arrival when known" },
  arrived: { label: "Technician arrived", hint: "The technician is with the car" },
  finished: { label: "Case finished", hint: "The work is done; the case has the report" },
  running_late: { label: "Running late", hint: "No arrival within your response target" },
  cancelled: { label: "Case cancelled", hint: "The case was cancelled or closed without a visit" },
  car_coming: {
    label: "Car coming in",
    hint: "A covered car is being towed to one of your service centres, with the technician's notes",
    onlyFor: "dealer",
  },
  cover_ending: { label: "Cover ending", hint: "Each morning at 08:00: your cars whose cover ends within 30 days" },
  contract_ending: { label: "Contract ending", hint: "Each morning at 08:00 while your contract ends within 30 days" },
};

const EMAIL_ON = [
  "case_opened",
  "finished",
  "running_late",
  "not_covered",
  "cancelled",
  "car_coming",
  "cover_ending",
  "contract_ending",
];
const TEXT_ON = ["running_late"];

/** Portal on for everything; email for the important ones; texts only when late. */
const DEFAULT_PREFS = Object.freeze(
  Object.fromEntries(
    EVENTS.map((e) => [e, Object.freeze({ portal: true, email: EMAIL_ON.includes(e), text: TEXT_ON.includes(e) })])
  )
);

/** Statuses in which a case still waits for the technician to arrive. */
const BEFORE_ARRIVAL = ["pending", "assigned", "accepted", "en_route", "on_hold"];
const OPEN_LEAD_STATUSES = ["new", "contacted", "qualified"];
const CASE_SELECT =
  "insurer jobType serviceType licensePlate createdAt job_status status assignedTechnician locationCoordinates " +
  "en_route_at arrived_at completed_at cancelled_at cancelled_by lost_at countryCode";

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;
const QATAR_OFFSET_MS = 3 * 60 * MINUTE; // Qatar keeps UTC+3 all year
const MORNING_HOUR = 8;
const LATE_LOOKBACK_MS = DAY; // a case asked more than a day ago is not chased
const STEP_LOOKBACK_MS = 15 * MINUTE; // the catch-up sweep's window

const sameId = (a, b) => a != null && b != null && String(a) === String(b);

/** The portal's address; a dealership's is DEALER_PORTAL_URL (default dealers.clicks.qa). */
function portalUrl(kind) {
  const url =
    kind === "dealer"
      ? process.env.DEALER_PORTAL_URL || "https://dealers.clicks.qa"
      : process.env.INSURANCE_PORTAL_URL || "https://insurance.clicks.qa";
  return String(url).replace(/\/+$/, "");
}

// ---------------------------------------------------------------------------
// Preferences
// ---------------------------------------------------------------------------

/** Only known events and channels, only true/false. */
function cleanPrefs(input) {
  const out = {};
  if (!input || typeof input !== "object") return out;
  for (const event of EVENTS) {
    const row = input[event];
    if (!row || typeof row !== "object") continue;
    const clean = {};
    for (const ch of CHANNELS) if (typeof row[ch] === "boolean") clean[ch] = row[ch];
    if (Object.keys(clean).length) out[event] = clean;
  }
  return out;
}

function layer(base, over) {
  const out = {};
  for (const event of EVENTS) out[event] = { ...base[event], ...((over && over[event]) || {}) };
  return out;
}

/** The account's defaults: Sanad's, with the owner's choices over them. */
function accountDefaults(insurer) {
  return layer(DEFAULT_PREFS, cleanPrefs(insurer && insurer.alertDefaults));
}

/** What this login hears: its own choices, else the account's. */
function effectivePrefs(user, insurer) {
  return layer(accountDefaults(insurer), cleanPrefs(user && user.alertPrefs));
}

function portalEventsOf(user, insurer) {
  const prefs = effectivePrefs(user, insurer);
  return EVENTS.filter((e) => prefs[e].portal);
}

// ---------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------

function plural(n, one, many) {
  return `${n} ${n === 1 ? one : many}`;
}

const shortDay = (d) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short" }).format(new Date(d));
const longDay = (d) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" }).format(
    new Date(d)
  );

/** A job or a lead as one case. Null when it is not an insurer's case. */
function caseOf(doc) {
  const ins = doc && doc.insurer;
  if (!ins || !ins.insurer_id) return null;
  return {
    id: String(doc._id),
    insurerId: String(ins.insurer_id),
    caseNumber: String(ins.caseNumber || ""),
    covered: !!ins.covered,
    reason: String(ins.reason || ""),
    plate: String(ins.plate || doc.licensePlate || ""),
    service: String(doc.jobType || doc.serviceType || ""),
    openedBy: ins.opened_by || null,
    requestedAt: ins.requested_at || doc.createdAt || null,
  };
}

async function describe(event, c, extra) {
  const n = c.caseNumber || "Your case";
  const car = c.plate ? `plate ${c.plate}` : "the car";
  switch (event) {
    case "case_opened": {
      let who = "Sanad's office";
      if (c.openedBy) {
        const by = await InsurerUser.findById(c.openedBy).select("name").lean();
        who = by && by.name ? by.name : "your team";
      }
      return { title: `New case ${n}`, body: `${c.service || "Help"} for ${car}. Opened by ${who}.` };
    }
    case "not_covered": {
      const { REASONS } = require("./insurerCover");
      const why = REASONS[c.reason] || "it is outside the cover";
      return { title: `Not covered: ${n}`, body: `This visit for ${car} is not covered. Reason: ${why}.` };
    }
    case "on_the_way": {
      const eta = Number(extra.eta_minutes);
      return {
        title: `Technician on the way: ${n}`,
        body:
          Number.isFinite(eta) && eta > 0
            ? `The technician is driving to ${car}. Expected in about ${plural(Math.round(eta), "minute", "minutes")}.`
            : `The technician is driving to ${car}.`,
      };
    }
    case "arrived":
      return { title: `Technician arrived: ${n}`, body: `The technician is with ${car}.` };
    case "finished":
      return { title: `Case finished: ${n}`, body: `The work on ${car} is done. Open the case for the report.` };
    case "running_late": {
      const late = Math.max(1, Math.round(Number(extra.minutes) || 0));
      const target = Math.round(Number(extra.target) || 60);
      return {
        title: `Running late: ${n}`,
        body: `No arrival yet for ${car}, ${late} min after the request (target ${target} min). Sanad's dispatch is on it.`,
      };
    }
    case "car_coming": {
      const note = String(extra.note || "").replace(/\s+/g, " ").trim().slice(0, 300);
      return {
        title: `Car coming in: ${n}`,
        body:
          `${car.charAt(0).toUpperCase()}${car.slice(1)}, ${c.service || "a tow"}, is being towed to ${extra.centre || "your service centre"}.` +
          (note ? ` Technician's note: ${note}` : ""),
      };
    }
    case "cancelled": {
      const by = extra.by;
      const why =
        by === "customer"
          ? "The driver cancelled it."
          : by === "office"
            ? "Sanad's office closed it without a visit."
            : "Sanad cancelled it.";
      return { title: `Case cancelled: ${n}`, body: `${car.charAt(0).toUpperCase()}${car.slice(1)}: ${why}` };
    }
    default:
      return { title: n, body: "" };
  }
}

/** A short plain text: no link, no Arabic, under two SMS parts. */
function textOf(alert) {
  const text = `Sanad RSA: ${alert.title}. ${alert.body}`.replace(/\s+/g, " ").trim();
  return text.length > 300 ? `${text.slice(0, 297)}...` : text;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
}

function emailOf(alert, user, kind) {
  const base = portalUrl(kind);
  const portalName = kind === "dealer" ? "Sanad RSA dealer portal" : "Sanad RSA insurance portal";
  const url = `${base}${alert.link || "/"}`;
  const settings = `${base}/alerts/settings`;
  const action = alert.job_id ? "Open the case" : "Open the portal";
  const hello = user && user.name ? `Hello ${user.name},` : "Hello,";
  const text = [
    hello,
    "",
    alert.body,
    "",
    `${action}: ${url}`,
    "",
    portalName,
    `Choose which alerts you get: ${settings}`,
  ].join("\n");
  const html =
    `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#252525;line-height:1.5">` +
    `<p>${escapeHtml(hello)}</p>` +
    `<p style="font-size:16px;font-weight:600;margin:0 0 6px">${escapeHtml(alert.title)}</p>` +
    `<p style="margin:0 0 18px">${escapeHtml(alert.body)}</p>` +
    `<p><a href="${escapeHtml(url)}" style="display:inline-block;background:#981f1f;color:#fff;text-decoration:none;` +
    `padding:10px 18px;border-radius:8px;font-weight:600">${escapeHtml(action)}</a></p>` +
    `<p style="color:#667085;font-size:12px;margin-top:24px">${portalName}. ` +
    `<a href="${escapeHtml(settings)}" style="color:#667085">Choose which alerts you get</a>.</p></div>`;
  return { to: user.email, subject: `Sanad RSA: ${alert.title}`, text, html };
}

// ---------------------------------------------------------------------------
// Writing an alert and queueing its emails and texts
// ---------------------------------------------------------------------------

let indexesReady = null;
function ensureIndexes() {
  if (!indexesReady) indexesReady = InsurerAlert.init().catch(() => {});
  return indexesReady;
}

/** Logins that can sign in: active, and not an invitation still waiting for its password. */
function canHear(user) {
  if (!user || user.isActive === false) return false;
  if (user.invitedAt && !user.passwordSetAt) return false;
  return true;
}

async function queueDeliveries(alert, insurer) {
  const { enqueueOutboxEvent, OUTBOX_TYPES } = require("./outboxWorker");
  const users = await InsurerUser.find({ insurer_id: insurer._id, isActive: true })
    .select("name email phone isActive invitedAt passwordSetAt alertPrefs")
    .lean();
  const deliveries = [];
  for (const user of users) {
    if (!canHear(user)) continue;
    const prefs = effectivePrefs(user, insurer)[alert.event];
    if (prefs.email && user.email) {
      await enqueueOutboxEvent(OUTBOX_TYPES.INSURER_ALERT_EMAIL, { alert_id: String(alert._id), user_id: String(user._id) });
      deliveries.push({ channel: "email", user_id: user._id, status: "queued", at: new Date() });
    }
    if (prefs.text && String(user.phone || "").replace(/\D/g, "").length >= 7) {
      await enqueueOutboxEvent(OUTBOX_TYPES.INSURER_ALERT_SMS, { alert_id: String(alert._id), user_id: String(user._id) });
      deliveries.push({ channel: "text", user_id: user._id, status: "queued", at: new Date() });
    }
  }
  if (deliveries.length) {
    await InsurerAlert.updateOne({ _id: alert._id }, { $push: { deliveries: { $each: deliveries } } });
  }
  return deliveries;
}

/**
 * Write one alert and queue its emails and texts. Null when an alert with
 * this key already exists (it was written before, here or on another server).
 */
async function writeAlert(insurer, { event, key, caseId = null, caseNumber = "", title, body, link }) {
  await ensureIndexes();
  let alert;
  try {
    alert = await InsurerAlert.create({
      insurer_id: insurer._id,
      countryCode: insurer.countryCode || "QA",
      event,
      key,
      job_id: caseId,
      caseNumber,
      title: String(title || "").slice(0, 200),
      body: String(body || "").slice(0, 1000),
      link: link || "",
    });
  } catch (err) {
    if (err && err.code === 11000) return null;
    throw err;
  }
  await queueDeliveries(alert, insurer);
  return alert;
}

function caseKey(c, event) {
  return `${c.insurerId}:${event}:${c.caseNumber || c.id}`;
}

function hasInsurerField(doc) {
  if (typeof doc.isSelected === "function") return doc.isSelected("insurer");
  return Object.prototype.hasOwnProperty.call(doc, "insurer");
}

/** Minutes to arrival from the technician's last position, when it is fresh. */
async function etaOf(doc) {
  try {
    const techId = doc.assignedTechnician && (doc.assignedTechnician._id || doc.assignedTechnician);
    if (!techId || !doc.locationCoordinates) return null;
    const Technician = require("../models/Technician");
    const tech = await Technician.findById(techId).select("currentLocation lastLocationAt").lean();
    if (!tech) return null;
    const { etaMinutes } = require("./watchState");
    return etaMinutes({ job_status: "en_route", locationCoordinates: doc.locationCoordinates, assignedTechnician: tech });
  } catch {
    return null;
  }
}

/**
 * Tell the insurer about a step of one of its cases. `job` is a job or a
 * lead (a portal case waiting for dispatch). Does nothing for a job that is
 * not an insurer's case. Never throws; answers the alert written, or null.
 *
 * @param {object} job
 * @param {"case_opened"|"not_covered"|"on_the_way"|"arrived"|"finished"|"running_late"|"cancelled"} event
 * @param {{ eta_minutes?: number, minutes?: number, target?: number, by?: string }} [extra]
 */
async function notifyInsurerCase(job, event, extra = {}) {
  try {
    if (!job || !CASE_EVENTS.includes(event)) return null;
    let doc = job;
    if (!hasInsurerField(doc)) {
      if (!doc._id) return null;
      const Job = require("../models/Job");
      doc = await runUnscoped(() => Job.findById(job._id).select(CASE_SELECT).lean());
      if (!doc) return null;
    }
    const c = caseOf(doc);
    if (!c) return null;
    return await runUnscoped(async () => {
      const insurer = await Insurer.findById(c.insurerId).select("name countryCode isActive alertDefaults").lean();
      if (!insurer || insurer.isActive === false) return null;
      const more = { ...extra };
      if (event === "on_the_way" && more.eta_minutes == null) more.eta_minutes = await etaOf(doc);
      const words = await describe(event, c, more);
      const written = await writeAlert(insurer, {
        event,
        key: caseKey(c, event),
        caseId: c.id,
        caseNumber: c.caseNumber,
        title: words.title,
        body: words.body,
        link: `/cases/${c.id}`,
      });
      // A dealership's tow: its service team hears the car is coming once the technician is with it.
      if (event === "arrived") await tellServiceCentre(doc, c, insurer);
      return written;
    });
  } catch (err) {
    console.error(`[insurer-alerts] ${event} not written:`, err && err.message);
    captureHandledError(err);
    return null;
  }
}

/**
 * "Car coming in" for a dealership's tow, once: where it goes and what the
 * technician wrote. Marks the tow advised_at. Never throws.
 */
async function tellServiceCentre(doc, c, insurer) {
  try {
    const tow = doc.insurer && doc.insurer.towDestination;
    if (!tow || !tow.branch_id || tow.advised_at) return null;
    const full = await Insurer.findById(insurer._id).select("kind").lean();
    if (!full || full.kind !== "dealer") return null;
    const Job = require("../models/Job");
    const marked = await Job.updateOne(
      { _id: doc._id, "insurer.towDestination.branch_id": tow.branch_id, "insurer.towDestination.advised_at": null },
      { $set: { "insurer.towDestination.advised_at": new Date() } }
    );
    if (marked.modifiedCount !== 1) return null;
    const notes = await Job.findById(doc._id).select("completion_notes workshopVisitAdvised issue").lean();
    const note = (notes && (notes.workshopVisitAdvised?.note || notes.completion_notes || notes.issue)) || "";
    const words = await describe("car_coming", c, { centre: tow.name, note });
    return writeAlert(insurer, {
      event: "car_coming",
      key: caseKey(c, "car_coming"),
      caseId: c.id,
      caseNumber: c.caseNumber,
      title: words.title,
      body: words.body,
      link: "/incoming",
    });
  } catch (err) {
    console.error("[insurer-alerts] car_coming not written:", err && err.message);
    return null;
  }
}

/** A case was opened (by the portal or the office): "opened", and "not covered" when it is not. Never throws. */
async function notifyCaseOpened(doc) {
  const opened = await notifyInsurerCase(doc, "case_opened");
  let notCovered = null;
  if (doc && doc.insurer && doc.insurer.insurer_id && !doc.insurer.covered) {
    notCovered = await notifyInsurerCase(doc, "not_covered");
  }
  return { opened, notCovered };
}

// ---------------------------------------------------------------------------
// Sending (outbox handlers)
// ---------------------------------------------------------------------------

let smsSender = null;
/** The tech API hands its SMS sender over at boot; tests may hand a fake. */
function useSmsSender(fn) {
  smsSender = typeof fn === "function" ? fn : null;
}

function techSmsSender() {
  try {
    return require("../../clicks-customer-tech-api/src/services/smsService").sendSMS;
  } catch {
    return null;
  }
}

/** The text sender in force: the one handed over, else the tech API's (also for services/insurerTrackLinks.js). */
function smsSenderNow() {
  return smsSender || techSmsSender();
}

async function noteOutcome(event, outcome) {
  if (!event || !event._id) return;
  await OutboxEvent.updateOne({ _id: event._id }, { $set: { outcome } }).catch(() => {});
}

async function noteDelivery(alertId, userId, channel, status, reason = "") {
  await InsurerAlert.updateOne(
    { _id: alertId, deliveries: { $elemMatch: { user_id: userId, channel } } },
    { $set: { "deliveries.$.status": status, "deliveries.$.reason": reason, "deliveries.$.at": new Date() } }
  ).catch(() => {});
}

async function recipientOf(payload, event, channel) {
  const alert = await InsurerAlert.findById(payload && payload.alert_id).lean();
  if (!alert) {
    await noteOutcome(event, "NO_ALERT");
    return {};
  }
  const user = await InsurerUser.findById(payload.user_id).select("name email phone isActive invitedAt passwordSetAt").lean();
  if (!canHear(user)) {
    await noteOutcome(event, "LOGIN_OFF");
    await noteDelivery(alert._id, payload.user_id, channel, "skipped", "LOGIN_OFF");
    return {};
  }
  return { alert, user };
}

/** Outbox "insurer.alert.email". Mail switched off: done, noted NO_SENDER, not retried. */
async function deliverAlertEmail(payload, event) {
  const { alert, user } = await recipientOf(payload, event, "email");
  if (!alert) return;
  const mailer = require("./mailer");
  const account = await runUnscoped(() => Insurer.findById(alert.insurer_id).select("kind").lean()).catch(() => null);
  const result = await mailer.sendMail(emailOf(alert, user, account && account.kind));
  if (result && result.sent) {
    await noteOutcome(event, "SENT");
    await noteDelivery(alert._id, user._id, "email", "sent");
    return;
  }
  const reason = (result && result.reason) || "UNKNOWN";
  if (reason === "NO_SENDER" || reason === "NO_ADDRESS") {
    await noteOutcome(event, reason);
    await noteDelivery(alert._id, user._id, "email", "skipped", reason);
    return;
  }
  // A refused or failed send is tried again by the outbox.
  throw new Error(`Alert email not sent: ${reason}`);
}

/** Outbox "insurer.alert.sms". Sent by the tech API, which holds the SMS provider. */
async function deliverAlertText(payload, event) {
  const send = smsSender || techSmsSender();
  if (!send) throw new Error("No text sender on this server; the tech API sends alert texts");
  const { alert, user } = await recipientOf(payload, event, "text");
  if (!alert) return;
  if (String(user.phone || "").replace(/\D/g, "").length < 7) {
    await noteOutcome(event, "NO_PHONE");
    await noteDelivery(alert._id, user._id, "text", "skipped", "NO_PHONE");
    return;
  }
  await send(user.phone, textOf(alert));
  await noteOutcome(event, "SENT");
  await noteDelivery(alert._id, user._id, "text", "sent");
}

// ---------------------------------------------------------------------------
// Timers: running late, missed steps, the 08:00 morning run
// ---------------------------------------------------------------------------

async function existingKeys(keys) {
  if (!keys.length) return new Set();
  const rows = await InsurerAlert.find({ key: { $in: keys } }).select("key").lean();
  return new Set(rows.map((r) => r.key));
}

/** Cases with no arrival past their insurer's response target: one "running late" each. */
async function scanRunningLate({ now = new Date() } = {}) {
  const Job = require("../models/Job");
  const Lead = require("../models/Lead");
  return runUnscoped(async () => {
    const since = new Date(now.getTime() - LATE_LOOKBACK_MS);
    const [jobs, leads] = await Promise.all([
      Job.find({
        "insurer.insurer_id": { $type: "objectId" },
        job_status: { $in: BEFORE_ARRIVAL },
        arrived_at: null,
        createdAt: { $gte: since },
      })
        .select(CASE_SELECT)
        .limit(1000)
        .lean(),
      Lead.find({
        "insurer.insurer_id": { $type: "objectId" },
        status: { $in: OPEN_LEAD_STATUSES },
        createdAt: { $gte: since },
      })
        .select(CASE_SELECT)
        .limit(1000)
        .lean(),
    ]);
    const all = [...jobs, ...leads].map((doc) => ({ doc, c: caseOf(doc) })).filter((x) => x.c && x.c.requestedAt);
    if (!all.length) return 0;
    const insurerIds = [...new Set(all.map((x) => x.c.insurerId))];
    const insurers = await Insurer.find({ _id: { $in: insurerIds } }).select("responseTargetMinutes").lean();
    const targetOf = new Map(insurers.map((i) => [String(i._id), Number(i.responseTargetMinutes) || 60]));
    const late = all.filter((x) => {
      const target = targetOf.get(x.c.insurerId) || 60;
      x.target = target;
      x.minutes = (now.getTime() - new Date(x.c.requestedAt).getTime()) / MINUTE;
      return x.minutes > target;
    });
    const done = await existingKeys(late.map((x) => caseKey(x.c, "running_late")));
    let written = 0;
    for (const x of late) {
      if (done.has(caseKey(x.c, "running_late"))) continue;
      const alert = await notifyInsurerCase(x.doc, "running_late", { minutes: x.minutes, target: x.target });
      if (alert) written += 1;
    }
    return written;
  });
}

/**
 * Steps of the last 15 minutes whose alert is missing (a path that changed a
 * job without calling notifyInsurerCase, or a server stopped half-way).
 */
async function scanMissedSteps({ now = new Date() } = {}) {
  const Job = require("../models/Job");
  const Lead = require("../models/Lead");
  return runUnscoped(async () => {
    const since = new Date(now.getTime() - STEP_LOOKBACK_MS);
    const [jobs, lost] = await Promise.all([
      Job.find({
        "insurer.insurer_id": { $type: "objectId" },
        $or: [
          { en_route_at: { $gte: since } },
          { arrived_at: { $gte: since } },
          { completed_at: { $gte: since } },
          { cancelled_at: { $gte: since } },
        ],
      })
        .select(CASE_SELECT)
        .limit(1000)
        .lean(),
      Lead.find({ "insurer.insurer_id": { $type: "objectId" }, status: "lost", lost_at: { $gte: since } })
        .select(CASE_SELECT)
        .limit(1000)
        .lean(),
    ]);
    const steps = [];
    const after = (d) => d && new Date(d) >= since;
    for (const doc of jobs) {
      const c = caseOf(doc);
      if (!c) continue;
      if (after(doc.en_route_at) && !doc.arrived_at) steps.push({ doc, c, event: "on_the_way" });
      if (after(doc.arrived_at)) steps.push({ doc, c, event: "arrived" });
      if (doc.job_status === "completed" && after(doc.completed_at)) steps.push({ doc, c, event: "finished" });
      if (doc.job_status === "cancelled" && after(doc.cancelled_at)) {
        steps.push({ doc, c, event: "cancelled", extra: { by: doc.cancelled_by } });
      }
    }
    for (const doc of lost) {
      const c = caseOf(doc);
      if (c) steps.push({ doc, c, event: "cancelled", extra: { by: "office" } });
    }
    const done = await existingKeys(steps.map((s) => caseKey(s.c, s.event)));
    let written = 0;
    for (const s of steps) {
      if (done.has(caseKey(s.c, s.event))) continue;
      if (await notifyInsurerCase(s.doc, s.event, s.extra || {})) written += 1;
    }
    return written;
  });
}

/** Qatar's calendar day and hour at `now`. */
function qatarClock(now = new Date()) {
  const q = new Date(now.getTime() + QATAR_OFFSET_MS);
  return { day: q.toISOString().slice(0, 10), hour: q.getUTCHours() };
}

/** A cover date is a calendar day kept at midnight UTC: today's, as Qatar counts days. */
function todayAsCoverDay(now) {
  return new Date(`${qatarClock(now).day}T00:00:00.000Z`);
}

async function coverEnding(insurer, now, day) {
  const CoveredVehicle = require("../models/CoveredVehicle");
  const from = todayAsCoverDay(now);
  const to = new Date(from.getTime() + 31 * DAY - 1);
  const filter = { insurer_id: insurer._id, status: "active", coverEnd: { $gte: from, $lte: to } };
  const total = await CoveredVehicle.countDocuments(filter);
  if (!total) return null;
  const first = await CoveredVehicle.find(filter).sort({ coverEnd: 1 }).limit(5).select("plate coverEnd").lean();
  const list = first.map((v) => `${v.plate} (${shortDay(v.coverEnd)})`).join(", ");
  const more = total - first.length;
  return writeAlert(insurer, {
    event: "cover_ending",
    key: `${insurer._id}:cover_ending:${day}`,
    title: `${plural(total, "car's cover ends", "cars' cover ends")} within 30 days`,
    body: `${list}${more > 0 ? ` and ${more} more` : ""}. Renew them on your covered cars list.`,
    link: "/cars",
  });
}

/** Reminded at 30, 7 and 1 days before the end: no more than three times. */
async function contractEnding(insurer, now) {
  if (!insurer.contractEnd) return null;
  const endDay = new Date(insurer.contractEnd).toISOString().slice(0, 10);
  const left = Math.round((new Date(`${endDay}T00:00:00.000Z`).getTime() - todayAsCoverDay(now).getTime()) / DAY);
  if (left < 0 || left > 30) return null;
  const stage = left <= 1 ? 1 : left <= 7 ? 7 : 30;
  return writeAlert(insurer, {
    event: "contract_ending",
    key: `${insurer._id}:contract_ending:${endDay}:${stage}`,
    title: `Your contract with Sanad ends on ${longDay(insurer.contractEnd)}`,
    body:
      left === 0
        ? "It ends today. Call Sanad to renew it, so your cars stay covered."
        : `${plural(left, "day", "days")} left. Call Sanad to renew it, so your cars stay covered.`,
    link: "/",
  });
}

/** The 08:00 run: cars whose cover ends soon, and contracts that end soon. Safe to run twice. */
async function runMorning({ now = new Date() } = {}) {
  const { day } = qatarClock(now);
  return runUnscoped(async () => {
    const insurers = await Insurer.find({ isActive: { $ne: false } })
      .select("name countryCode isActive contractEnd alertDefaults")
      .lean();
    let written = 0;
    for (const insurer of insurers) {
      try {
        if (await coverEnding(insurer, now, day)) written += 1;
        if (await contractEnding(insurer, now)) written += 1;
      } catch (err) {
        console.error("[insurer-alerts] morning run failed for an insurer:", err.message);
        captureException(err, { insurerAlerts: "morning" });
      }
    }
    return written;
  });
}

/**
 * Every minute: running late and missed steps; once a day after 08:00 Qatar
 * time: the morning run. Off in tests (and with INSURER_ALERTS_DISABLED=true)
 * unless started with { force: true }. Two servers may both run it: the
 * alert keys keep every alert single.
 */
function startInsurerAlertTimers({ force = false, intervalMs = 60 * 1000 } = {}) {
  if (!force && (process.env.NODE_ENV === "test" || process.env.INSURER_ALERTS_DISABLED === "true")) return null;
  const handle = { interval: null, first: null, running: false, lastMorningDay: null };
  const tick = async () => {
    if (handle.running) return;
    handle.running = true;
    try {
      const now = new Date();
      await scanRunningLate({ now });
      await scanMissedSteps({ now });
      // The driver's tracking-link texts (services/insurerTrackLinks.js); never throws.
      await require("./insurerTrackLinks").scanTrackTexts({ now });
      const q = qatarClock(now);
      if (q.hour >= MORNING_HOUR && handle.lastMorningDay !== q.day) {
        await runMorning({ now });
        handle.lastMorningDay = q.day;
      }
    } catch (err) {
      console.error("[insurer-alerts] timer failed:", err.message);
      captureException(err, { insurerAlerts: "tick" });
    } finally {
      handle.running = false;
    }
  };
  handle.interval = setInterval(tick, intervalMs);
  handle.interval.unref?.();
  handle.first = setTimeout(tick, 5000);
  handle.first.unref?.();
  return handle;
}

function stopInsurerAlertTimers(handle) {
  if (!handle) return;
  clearInterval(handle.interval);
  clearTimeout(handle.first);
}

// ---------------------------------------------------------------------------
// The portal's reads and writes (controllers/insurerAlertsController.js)
// ---------------------------------------------------------------------------

function alertRow(a, userId) {
  return {
    id: String(a._id),
    event: a.event,
    title: a.title,
    body: a.body,
    link: a.link,
    caseNumber: a.caseNumber,
    case_id: a.job_id ? String(a.job_id) : null,
    createdAt: a.createdAt,
    read: (a.readBy || []).some((id) => sameId(id, userId)),
  };
}

async function listAlerts(user, insurer, { page = 1, limit = 20, unreadOnly = false } = {}) {
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 20));
  const safePage = Math.max(1, Math.min(500, Number(page) || 1));
  const base = { insurer_id: insurer._id, event: { $in: portalEventsOf(user, insurer) } };
  const unreadFilter = { ...base, readBy: { $ne: user._id } };
  const filter = unreadOnly ? unreadFilter : base;
  const [rows, total, unread] = await Promise.all([
    InsurerAlert.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((safePage - 1) * safeLimit)
      .limit(safeLimit)
      .select("event title body link caseNumber job_id createdAt readBy")
      .lean(),
    InsurerAlert.countDocuments(filter),
    InsurerAlert.countDocuments(unreadFilter),
  ]);
  return {
    alerts: rows.map((a) => alertRow(a, user._id)),
    unread,
    total,
    page: safePage,
    pages: Math.max(1, Math.ceil(total / safeLimit)),
  };
}

async function markRead(user, insurer, { ids, all } = {}) {
  const filter = { insurer_id: insurer._id, readBy: { $ne: user._id } };
  if (!all) {
    const list = (Array.isArray(ids) ? ids : []).map(String).filter((id) => /^[0-9a-f]{24}$/i.test(id)).slice(0, 500);
    if (!list.length) return 0;
    filter._id = { $in: list };
  }
  const res = await InsurerAlert.updateMany(filter, { $addToSet: { readBy: user._id } });
  return res.modifiedCount || 0;
}

/** The events a kind of account hears ("Car coming in" is a dealership's). */
function eventList(kind) {
  return EVENTS.filter((e) => !EVENT_INFO[e].onlyFor || EVENT_INFO[e].onlyFor === (kind === "dealer" ? "dealer" : "insurer")).map(
    (event) => ({ event, ...EVENT_INFO[event] })
  );
}

module.exports = {
  EVENTS,
  CASE_EVENTS,
  CHANNELS,
  EVENT_INFO,
  DEFAULT_PREFS,
  cleanPrefs,
  accountDefaults,
  effectivePrefs,
  portalEventsOf,
  portalUrl,
  notifyInsurerCase,
  notifyCaseOpened,
  useSmsSender,
  smsSenderNow,
  deliverAlertEmail,
  deliverAlertText,
  scanRunningLate,
  scanMissedSteps,
  runMorning,
  qatarClock,
  startInsurerAlertTimers,
  stopInsurerAlertTimers,
  listAlerts,
  markRead,
  eventList,
  textOf,
  emailOf,
};
