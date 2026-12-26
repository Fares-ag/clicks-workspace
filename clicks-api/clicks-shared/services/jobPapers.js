/**
 * The papers of a completed job: what both APIs share. The technician app
 * sends them (clicks-customer-tech-api), finance checks them
 * (clicks-admin-api). See docs/specs/job-papers.md.
 *
 * Everything here runs inside the caller's market, so the market-scoped
 * models only ever see that market's rows.
 */
const crypto = require("crypto");
const mongoose = require("mongoose");
const Job = require("../models/Job");
const Technician = require("../models/Technician");
const RepairProcedure = require("../models/RepairProcedure");
const JobPapers = require("../models/JobPapers");
const JobPapersSetting = require("../models/JobPapersSetting");
const PaperPhoto = require("../models/PaperPhoto");
const VanReceipt = require("../models/VanReceipt");
const VanBatteryLot = require("../models/VanBatteryLot");
const VanBatteryCount = require("../models/VanBatteryCount");
const VanBatteryMissing = require("../models/VanBatteryMissing");
const PaperMoneyLine = require("../models/PaperMoneyLine");
const SkippedJobNumber = require("../models/SkippedJobNumber");
const { computeJobPricing } = require("../utils/jobPricing");
const { roundMoney } = require("../utils/technicianSettlement");
const photoStorage = require("./photoStorage");
const { captureHandledError } = require("../middleware/sentry");
const { cleanJobReference, findJobReferenceRepeat, JOB_REFERENCE_MAX } = require("./jobReference");
const { startOfBusinessDay } = require("../utils/businessClock");
const { currentCountryCode, currentCurrency, currentTimezone } = require("../utils/countryContext");

const { PAPER_KEYS, RECEIPT_KINDS, PAID_WITH } = JobPapers;

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const CLIENT_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;
const MAX_RECEIPTS = 12;
const MAX_AMOUNT = 100000;
/** Technicians paid nothing by the customer: no papers. */
const NOT_PAID_METHODS = ["membership", "waived"];
/** Not in yet, so the settlement cannot be closed on them. */
const NOT_IN = ["", "open", "sent_back"];

const BATTERY_RE = /batter|بطاري/i;
const FUEL_RE = /fuel deliver|\bfuel\b(?! ?(bump|pump))|petrol|diesel|وقود|بنزين|ديزل/i;

/** An answer the app or the portal shows as it is. */
class PapersRefusal extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}
const refuse = (status, code, message, extra) => new PapersRefusal(status, code, message, extra);

// -------------------------------------------------------------- set-up --

const MODELS = [
  JobPapers,
  JobPapersSetting,
  PaperPhoto,
  VanReceipt,
  VanBatteryLot,
  VanBatteryCount,
  VanBatteryMissing,
  PaperMoneyLine,
  SkippedJobNumber,
];

// Production runs with autoIndex off: these new, small collections build
// their indexes on first use, as money requests and settlements do.
let indexesReady = null;
function ensurePapersIndexes() {
  if (!indexesReady) {
    indexesReady = Promise.all(MODELS.map((model) => model.createIndexes())).catch((err) => {
      indexesReady = null;
      throw err;
    });
  }
  return indexesReady;
}

/** The countries that may switch job papers on. Qatar only at first (owner, Dec 2026). */
function allowedCountries() {
  return String(process.env.JOB_PAPERS_COUNTRIES || "QA")
    .split(",")
    .map((code) => code.trim().toUpperCase())
    .filter(Boolean);
}
const papersAllowedHere = () => allowedCountries().includes(currentCountryCode() || "QA");

const timezone = () => currentTimezone("Asia/Qatar");

/** The calendar day an instant falls on in the market, YYYY-MM-DD. */
function dayOf(at = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone(),
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(at));
}

function isDay(value) {
  if (typeof value !== "string" || !DAY_RE.test(value)) return false;
  const at = new Date(`${value}T12:00:00Z`);
  return !Number.isNaN(at.getTime()) && at.toISOString().slice(0, 10) === value;
}

/** The instant a market day starts. */
const startOf = (day) => startOfBusinessDay(timezone(), new Date(`${day}T12:00:00Z`));

/** The market's set-up: { enabled, start_day, start_at }. Off when nobody started it. */
async function getSetting() {
  const off = { enabled: false, start_day: "", start_at: null };
  if (!papersAllowedHere()) return off;
  const row = await JobPapersSetting.findOne({}).lean();
  if (!row?.enabled || !isDay(row.start_day)) return { ...off, start_day: row?.start_day || "" };
  return { enabled: true, start_day: row.start_day, start_at: startOf(row.start_day) };
}

// ------------------------------------------------------ which jobs, what --

/**
 * Drivers of a tow partner work for the partner, not for us: they carry no
 * job card book.
 */
async function partnerDriverIds() {
  return Technician.find({ partner_vendor_id: { $ne: null } }).distinct("_id");
}

/** The completed jobs whose papers are asked for, as a query. */
function needsPapersQuery(setting, extra = {}) {
  return {
    job_status: "completed",
    completed_at: { $gte: setting.start_at },
    payment_method: { $nin: NOT_PAID_METHODS },
    "insurer.covered": { $ne: true },
    ...extra,
  };
}

/** The same question about one job already read. */
function needsPapers(job, setting, total) {
  if (!setting?.enabled || !job) return false;
  if (job.job_status !== "completed" || !job.completed_at || !job.assignedTechnician) return false;
  if (new Date(job.completed_at) < setting.start_at) return false;
  if (NOT_PAID_METHODS.includes(job.payment_method)) return false;
  if (job.insurer?.covered === true) return false;
  return total === undefined || total > 0;
}

async function repairsByJobFor(jobs) {
  const ids = jobs.map((job) => job._id);
  const rows = ids.length ? await RepairProcedure.find({ job_id: { $in: ids } }).sort({ created_at: 1 }).lean() : [];
  const map = new Map();
  for (const row of rows) {
    const key = String(row.job_id);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(row);
  }
  return map;
}

const totalOf = (job, repairs = []) => roundMoney(computeJobPricing(job, repairs).total);

/** "battery", "fuel" or "other": which question the app asks. */
function questionFor(job, repairs = []) {
  const words = [job.jobType, ...repairs.flatMap((r) => [r.name, r.description])].filter(Boolean).join(" | ");
  if (job.jobType === "Battery Replacement") return "battery";
  if (job.jobType === "Fuel Delivery") return "fuel";
  if (BATTERY_RE.test(words) && !/jump/i.test(String(job.jobType || ""))) return "battery";
  if (FUEL_RE.test(words)) return "fuel";
  return "other";
}

/** Paid on the card machine: a slip was printed. Paid online: there is none. */
const needsCardSlip = (job) => job.payment_method === "card" && !job.paid_attempt_id;

/** Where the job came from, in the technician's words. */
function originOf(job) {
  if (job.sos_request_id || job.service_request_id) return "online";
  if (job.created_by_technician) return "own";
  return "office";
}

function jobLabel(job) {
  const reference = String(job?.job_reference || "").trim();
  return reference || `#${String(job?._id || "").slice(-6)}`;
}

const JOB_FIELDS =
  "job_reference jobType issue job_status completed_at payment_method payment_status paid_attempt_id price distance_km " +
  "membership insurer.covered assignedTechnician sos_request_id service_request_id created_by_technician " +
  "papers_status finance_status customerSignatureUrl customerSignedAt clientName licensePlate countryCode";

/** The job as the app and the portal show it next to its papers. */
function jobView(job, repairs = []) {
  return {
    id: String(job._id),
    reference: jobLabel(job),
    has_reference: Boolean(String(job.job_reference || "").trim()),
    service: job.jobType || job.issue || "",
    origin: originOf(job),
    completed_at: job.completed_at,
    total: totalOf(job, repairs),
    currency: currentCurrency("QAR"),
    payment_method: job.payment_method || "",
    needs_card_slip: needsCardSlip(job),
    ask_fawran_shot: job.payment_method === "fawran",
    question: questionFor(job, repairs),
    state: job.papers_status || "none",
  };
}

// -------------------------------------------------------------- photos --

/** Phones shrink photos before sending; this stops one that did not. */
const MAX_PHOTO_BYTES = Number(process.env.PAPER_PHOTO_MAX_BYTES || 700 * 1024);

/** Only real pictures: the first bytes say what the file is. */
function imageMime(buffer) {
  if (!buffer || buffer.length < 12) return "";
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return "image/jpeg";
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (buffer.subarray(0, 4).toString("latin1") === "RIFF" && buffer.subarray(8, 12).toString("latin1") === "WEBP") return "image/webp";
  return "";
}

/**
 * Puts the bytes in the photo storage and returns their key. "" means they
 * belong in the database: no storage is set up, or it could not be reached,
 * and a technician's photo is never refused for that.
 */
async function storePhotoBytes({ technicianId, clientId, mime, sha256, buffer }) {
  if (!photoStorage.isConfigured()) return "";
  // The hash is in the name, so a different file never replaces one already there.
  const key = `job-papers/${currentCountryCode() || "QA"}/${technicianId}/${clientId}-${sha256.slice(0, 16)}.${mime.split("/")[1]}`;
  try {
    await photoStorage.put(key, buffer, mime);
    return key;
  } catch (err) {
    console.error("[jobPapers] Photo storage could not be reached; keeping the photo in the database:", err.message);
    captureHandledError(err);
    return "";
  }
}

/** Keeps a photo. The same client_id twice is the same photo. */
async function savePhoto({ technicianId, clientId, kind, jobId = null, buffer }) {
  if (!CLIENT_ID_RE.test(String(clientId || ""))) throw refuse(400, "BAD_ID", "The photo has no id. Take it again.");
  if (!PaperPhoto.PAPER_PHOTO_KINDS.includes(kind)) throw refuse(400, "BAD_KIND", "Say which paper this is.");
  const existing = await PaperPhoto.findOne({ technician_id: technicianId, client_id: clientId }).lean();
  if (existing) return existing;
  const mime = imageMime(buffer);
  if (!mime) throw refuse(400, "NOT_A_PHOTO", "That file is not a photo. Take it again.");
  if (buffer.length > MAX_PHOTO_BYTES) throw refuse(413, "PHOTO_TOO_LARGE", "The photo is too large. Take it again.");
  const sha256 = crypto.createHash("sha256").update(buffer).digest("hex");
  const storageKey = await storePhotoBytes({ technicianId, clientId, mime, sha256, buffer });
  try {
    const made = await PaperPhoto.create({
      client_id: clientId,
      technician_id: technicianId,
      job_id: jobId,
      kind,
      mime,
      size: buffer.length,
      sha256,
      ...(storageKey ? { storage_key: storageKey } : { data: buffer }),
    });
    return made.toObject();
  } catch (err) {
    if (err?.code === 11000) return PaperPhoto.findOne({ technician_id: technicianId, client_id: clientId }).lean();
    throw err;
  }
}

async function photoBytes(photo) {
  if (!photo.storage_key) return Buffer.isBuffer(photo.data) ? photo.data : Buffer.from(photo.data.buffer);
  try {
    return await photoStorage.get(photo.storage_key);
  } catch (err) {
    console.error("[jobPapers] A photo could not be opened from the photo storage:", err.message);
    throw refuse(503, "PHOTO_UNAVAILABLE", "The photo cannot be opened right now. Try again in a moment.");
  }
}

/** Sends a photo's bytes. `filter` says who may see which one. */
async function sendPhoto(res, filter) {
  const photo = await PaperPhoto.findOne(filter).select("+data mime storage_key").lean();
  if (!photo) throw refuse(404, "NOT_FOUND", "Photo not found.");
  const bytes = await photoBytes(photo);
  res.set("Content-Type", photo.mime);
  res.set("X-Content-Type-Options", "nosniff");
  res.set("Cache-Control", "private, max-age=86400");
  res.send(bytes);
}

// ----------------------------------------------------- what is still due --

const hasPaper = (paper) => Boolean(paper && (paper.photo_id || paper.missing) && !paper.sent_back);

/**
 * What still has to be done before these papers can be submitted, in the
 * order the app asks: "job_card", "invoice", "card_slip", "question",
 * "receipt", or a receipt that was sent back.
 */
function stillDue(doc, view) {
  const due = [];
  const papers = doc?.papers || {};
  if (!hasPaper(papers.job_card)) due.push("job_card");
  if (!hasPaper(papers.invoice)) due.push("invoice");
  if (view.needs_card_slip && !hasPaper(papers.card_slip)) due.push("card_slip");
  const receipts = doc?.receipts || [];
  if (view.question === "battery") {
    if (!doc?.battery_from) due.push("question");
    else if (doc.battery_from === "bought" && !receipts.length) due.push("receipt");
  } else if (!doc?.bought) due.push("question");
  else if (doc.bought === "yes" && !receipts.length) due.push("receipt");
  if (receipts.some((r) => r.sent_back)) due.push("receipt_again");
  return due;
}

function paperView(paper) {
  if (!paper) return null;
  return {
    photo: paper.client_id || null,
    photo_id: paper.photo_id ? String(paper.photo_id) : null,
    missing: Boolean(paper.missing),
    read_number: paper.read_number || "",
    sent_at: paper.sent_at || null,
    sent_back: paper.sent_back
      ? { reason: paper.sent_back.reason, note: paper.sent_back.note || "", at: paper.sent_back.at }
      : null,
  };
}

function receiptView(receipt) {
  return {
    client_id: receipt.client_id,
    kind: receipt.kind,
    photo: receipt.photo_client_id || null,
    photo_id: receipt.photo_id ? String(receipt.photo_id) : null,
    no_receipt: Boolean(receipt.no_receipt),
    total: receipt.total,
    total_source: receipt.total_source,
    paid_with: receipt.paid_with,
    shop: receipt.shop || "",
    receipt_no: receipt.receipt_no || "",
    date: receipt.date || "",
    sent_back: receipt.sent_back
      ? { reason: receipt.sent_back.reason, note: receipt.sent_back.note || "", at: receipt.sent_back.at }
      : null,
  };
}

/** A job's papers as the technician's app sees them. */
function papersView(doc, view) {
  const papers = {};
  for (const key of PAPER_KEYS) papers[key] = paperView(doc?.papers?.[key]);
  return {
    status: doc?.status || "none",
    papers,
    battery_from: doc?.battery_from || "",
    bought: doc?.bought || "",
    receipts: (doc?.receipts || []).map(receiptView),
    still_due: stillDue(doc, view),
    submitted_at: doc?.submitted_at || null,
    can_change: (doc?.status || "none") !== "accepted",
    handed_in_at_office: doc?.accepted?.how === "office",
    originals_received: Boolean(doc?.originals_received),
    revision: doc?.revision || 0,
  };
}

// ----------------------------------------------------------- submitting --

function parseAmount(raw) {
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0 || value > MAX_AMOUNT) return null;
  return roundMoney(value);
}

const text = (value, max) => (typeof value === "string" || typeof value === "number" ? String(value).trim().slice(0, max) : "");

/** Checks one receipt the app sent. Its photo is resolved by the caller. */
function parseReceipt(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const clientId = text(src.client_id, 64);
  if (!CLIENT_ID_RE.test(clientId)) throw refuse(400, "BAD_ID", "A receipt has no id.");
  if (!RECEIPT_KINDS.includes(src.kind)) throw refuse(400, "BAD_KIND", "Choose what you bought.");
  const total = parseAmount(src.total);
  if (total === null) throw refuse(400, "BAD_TOTAL", "Enter the total on the receipt.");
  const noReceipt = src.no_receipt === true;
  const photo = text(src.photo, 64);
  if (!noReceipt && !photo) throw refuse(400, "PHOTO_NEEDED", "Take a photo of the receipt.");
  return {
    client_id: clientId,
    kind: src.kind,
    photo_client_id: noReceipt ? "" : photo,
    no_receipt: noReceipt,
    total,
    total_source: src.total_source === "read" ? "read" : "typed",
    paid_with: PAID_WITH.includes(src.paid_with) ? src.paid_with : "customer_cash",
    shop: text(src.shop, 120),
    receipt_no: text(src.receipt_no, 60),
    date: isDay(src.date) ? src.date : "",
  };
}

/**
 * The technician's save: the whole state of one job's papers, as the phone
 * has it. Sending the same state again changes nothing, so a phone that lost
 * the answer can simply send it again.
 *
 *   papers        { job_card: { photo, missing, read_number }, ... }; a paper
 *                 left out stays as it is
 *   battery_from  "van" | "bought" (battery jobs)
 *   bought        "yes" | "no" (other jobs)
 *   receipts      the whole list
 *   job_id        "right card, I typed it wrong": the red number on the card
 *   submit        true when the technician tapped Submit
 */
async function saveByTechnician({ job, technicianId, body, setting }) {
  const src = body && typeof body === "object" ? body : {};
  const repairs = (await repairsByJobFor([job])).get(String(job._id)) || [];
  const total = totalOf(job, repairs);
  if (!needsPapers(job, setting, total)) {
    throw refuse(409, "NOT_NEEDED", "This job does not need papers.");
  }
  const view = jobView(job, repairs);

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const current = await JobPapers.findOne({ job_id: job._id }).lean();
    if (current?.status === "accepted") {
      throw refuse(409, "CHECKED", "Finance has already checked this job.");
    }
    const now = new Date();
    const next = {
      papers: { ...(current?.papers || {}) },
      battery_from: current?.battery_from || "",
      bought: current?.bought || "",
      receipts: current?.receipts || [],
    };

    // Photos are named by the id the phone gave them; all must be here.
    const wantedPapers = src.papers && typeof src.papers === "object" ? src.papers : {};
    const parsedReceipts = Array.isArray(src.receipts) ? src.receipts.map(parseReceipt) : null;
    if (parsedReceipts && parsedReceipts.length > MAX_RECEIPTS) {
      throw refuse(400, "TOO_MANY", `A job can have at most ${MAX_RECEIPTS} receipts.`);
    }
    const names = [
      ...PAPER_KEYS.map((key) => text(wantedPapers[key]?.photo, 64)),
      ...(parsedReceipts || []).map((r) => r.photo_client_id),
    ].filter(Boolean);
    const photos = names.length
      ? await PaperPhoto.find({ technician_id: technicianId, client_id: { $in: names } }).select("client_id").lean()
      : [];
    const photoIdOf = new Map(photos.map((p) => [p.client_id, p._id]));
    const notHere = names.filter((name) => !photoIdOf.has(name));
    if (notHere.length) {
      throw refuse(409, "PHOTO_NOT_HERE", "A photo has not arrived yet. Send it again.", { photos: notHere });
    }

    for (const key of PAPER_KEYS) {
      if (!(key in wantedPapers)) continue;
      const wanted = wantedPapers[key];
      const before = current?.papers?.[key] || null;
      if (wanted === null) {
        next.papers[key] = null;
        continue;
      }
      const photo = text(wanted?.photo, 64);
      const missing = !photo && wanted?.missing === true;
      if (!photo && !missing) continue;
      const same = before && (photo ? before.client_id === photo : before.missing);
      next.papers[key] = {
        photo_id: photo ? photoIdOf.get(photo) : null,
        client_id: photo,
        missing,
        read_number: text(wanted.read_number, 40) || (same ? before.read_number : ""),
        sent_at: same ? before.sent_at : now,
        // A sent-back photo stays sent back until another one comes.
        sent_back: same ? before.sent_back || null : null,
      };
    }

    if (["", "van", "bought"].includes(src.battery_from)) next.battery_from = src.battery_from;
    if (["", "yes", "no"].includes(src.bought)) next.bought = src.bought;
    if (parsedReceipts) {
      const before = new Map((current?.receipts || []).map((r) => [r.client_id, r]));
      const seen = new Set();
      next.receipts = parsedReceipts
        .filter((r) => !seen.has(r.client_id) && seen.add(r.client_id))
        .map((r) => {
          const old = before.get(r.client_id);
          const unchanged = old && old.photo_client_id === r.photo_client_id && old.no_receipt === r.no_receipt && old.total === r.total;
          return {
            ...(old?._id ? { _id: old._id } : {}),
            ...r,
            photo_id: r.photo_client_id ? photoIdOf.get(r.photo_client_id) : null,
            sent_back: unchanged ? old.sent_back || null : null,
            counted: null,
          };
        });
    }
    if (view.question === "battery" ? next.battery_from === "van" : next.bought === "no") next.receipts = [];

    const history = [];
    let reference = "";
    if (src.job_id !== undefined && src.job_id !== null && src.job_id !== "") {
      reference = cleanJobReference(src.job_id).slice(0, JOB_REFERENCE_MAX);
      if (reference && reference !== String(job.job_reference || "").trim()) {
        if (job.finance_status === "audited") throw refuse(409, "CHECKED", "Finance has already checked this job.");
        const repeat = await findJobReferenceRepeat({ jobId: job._id, technicianId, reference });
        if (repeat) throw refuse(409, "JOB_ID_TAKEN", `Job ID ${reference} is already on another of your jobs.`);
        history.push({
          at: now,
          action: "job_id_corrected",
          by: "technician",
          note: `${jobLabel(job)} to ${reference}: the technician typed the wrong number when completing the job`,
        });
      } else {
        reference = "";
      }
    }

    const due = stillDue(next, view);
    const submitting = src.submit === true;
    // What was already submitted has to stay complete.
    if ((submitting || current?.status === "submitted") && due.length) {
      const photoAgain = PAPER_KEYS.some((key) => next.papers[key]?.sent_back) || due.includes("receipt_again");
      throw refuse(
        400,
        photoAgain ? "TAKE_AGAIN" : "NOT_COMPLETE",
        photoAgain ? "Take the photo finance asked for first." : "Something is still missing.",
        { still_due: due }
      );
    }
    const status = submitting || current?.status === "submitted" ? "submitted" : current?.status || "open";
    if (status === "submitted" && current?.status !== "submitted") {
      history.push({ at: now, action: current?.first_submitted_at ? "submitted_again" : "submitted", by: "technician", note: "" });
    } else if (status === "submitted") {
      history.push({ at: now, action: "changed", by: "technician", note: "" });
    }

    const set = {
      ...next,
      status,
      ...(status === "submitted"
        ? { submitted_at: now, first_submitted_at: current?.first_submitted_at || now }
        : {}),
    };
    let saved;
    if (!current) {
      try {
        saved = (
          await JobPapers.create({
            job_id: job._id,
            technician_id: technicianId,
            ...(job.countryCode ? { countryCode: job.countryCode } : {}),
            ...set,
            history,
          })
        ).toObject();
      } catch (err) {
        if (err?.code === 11000) continue;
        throw err;
      }
    } else {
      saved = await JobPapers.findOneAndUpdate(
        { _id: current._id, revision: current.revision, status: { $ne: "accepted" } },
        {
          $set: set,
          $inc: { revision: 1 },
          ...(history.length ? { $push: { history: { $each: history } } } : {}),
        },
        { new: true, lean: true, runValidators: true }
      );
      if (!saved) continue;
    }
    await Job.updateOne(
      { _id: job._id },
      { $set: { papers_status: saved.status, ...(reference ? { job_reference: reference } : {}) } }
    );
    const after = { ...view, state: saved.status, ...(reference ? { reference, has_reference: true } : {}) };
    return { doc: saved, view: after };
  }
  throw refuse(409, "BUSY", "This job was just changed. Try again.");
}

// ------------------------------------------------------- the settlement --

/**
 * The papers behind one settlement: the jobs in it and the technician's
 * other jobs up to the end of its period. `not_ready` stops it closing;
 * `to_check` is in, but finance has not checked it yet.
 */
async function readinessForSettlement(settlement, { jobs = null, periodTo = null } = {}) {
  const setting = await getSetting();
  if (!setting.enabled) return { enabled: false, total: 0, not_ready: [], to_check: [], in: 0 };
  const linked = (jobs || settlement.jobs || []).map((line) => line.job_id).filter(Boolean);
  const end = periodTo || settlement.period_to;
  const endAt = new Date(startOf(end).getTime() + 36 * 60 * 60 * 1000);
  const until = startOf(dayOf(endAt));
  const TechnicianSettlement = require("../models/TechnicianSettlement");
  const [rows, elsewhere, partners] = await Promise.all([
    Job.find({
      ...needsPapersQuery(setting, { assignedTechnician: settlement.technician_id }),
      $or: [{ _id: { $in: linked } }, { completed_at: { $gte: setting.start_at, $lt: until } }],
    })
      .select(JOB_FIELDS)
      .sort({ completed_at: -1 })
      .limit(2000)
      .lean(),
    TechnicianSettlement.find({ technician_id: settlement.technician_id, _id: { $ne: settlement._id }, status: "closed" })
      .distinct("job_ids"),
    partnerDriverIds(),
  ]);
  if (partners.some((id) => String(id) === String(settlement.technician_id))) {
    return { enabled: true, total: 0, not_ready: [], to_check: [], in: 0 };
  }
  const settled = new Set(elsewhere.map(String));
  const mine = rows.filter((job) => !settled.has(String(job._id)));
  const repairs = await repairsByJobFor(mine);
  const out = { enabled: true, total: 0, not_ready: [], to_check: [], in: 0 };
  const docs = new Map(
    (await JobPapers.find({ job_id: { $in: mine.map((j) => j._id) } }).lean()).map((d) => [String(d.job_id), d])
  );
  for (const job of mine) {
    const view = jobView(job, repairs.get(String(job._id)) || []);
    if (view.total <= 0) continue;
    out.total += 1;
    const doc = docs.get(String(job._id));
    const row = { job: view, papers: papersView(doc, view) };
    if (NOT_IN.includes(job.papers_status || "")) out.not_ready.push(row);
    else {
      out.in += 1;
      if (job.papers_status === "submitted") out.to_check.push(row);
    }
  }
  return out;
}

/**
 * Why a job cannot be audited yet, or null. The papers come first (owner,
 * Dec 2026): sent and checked, handed in at the office, or accepted without.
 */
async function auditBlock(job) {
  const setting = await getSetting();
  if (!setting.enabled || !needsPapers(job, setting)) return null;
  if (job.papers_status === "accepted") return null;
  const technician = await Technician.findById(job.assignedTechnician).select("partner_vendor_id").lean();
  if (technician?.partner_vendor_id) return null;
  const repairs = (await repairsByJobFor([job])).get(String(job._id)) || [];
  if (totalOf(job, repairs) <= 0) return null;
  return job.papers_status === "submitted"
    ? { code: "PAPERS_NOT_CHECKED", message: "Check this job's papers first, in Job submissions." }
    : { code: "PAPERS_MISSING", message: "The papers of this job are not in yet. The technician sends them in the app or hands them in." };
}

// ---------------------------------------------------------- same receipt --

const receiptNo = (value) => String(value || "").toLowerCase().replace(/[^a-z0-9؀-ۿ]/g, "");

/**
 * Other places the same receipt may already be: the same photo file, or the
 * same number and total, or the same shop, day and total.
 */
async function findSameReceipts({ receipt, technicianId, excludeId }) {
  const found = [];
  const photo = receipt.photo_id ? await PaperPhoto.findById(receipt.photo_id).select("sha256").lean() : null;
  const twins = photo ? await PaperPhoto.find({ sha256: photo.sha256 }).select("_id").lean() : [];
  const twinIds = twins.map((t) => t._id);
  const total = roundMoney(receipt.total);
  const number = receiptNo(receipt.receipt_no);

  const or = [];
  if (twinIds.length) or.push({ photo_id: { $in: twinIds } });
  or.push({ total });
  const since = new Date(Date.now() - 200 * 24 * 60 * 60 * 1000);
  const [jobDocs, vanDocs] = await Promise.all([
    JobPapers.find({ createdAt: { $gte: since }, receipts: { $elemMatch: { $or: or } } }).limit(300).lean(),
    VanReceipt.find({ createdAt: { $gte: since }, $or: or }).limit(300).lean(),
  ]);
  const why = (other, sameTechnician) => {
    if (other.photo_id && twinIds.some((id) => String(id) === String(other.photo_id))) return "same_photo";
    if (number && receiptNo(other.receipt_no) === number && roundMoney(other.total) === total) return "same_number";
    if (
      sameTechnician &&
      receipt.date &&
      receipt.date === other.date &&
      receiptNo(receipt.shop) &&
      receiptNo(receipt.shop) === receiptNo(other.shop) &&
      roundMoney(other.total) === total
    )
      return "same_day_and_shop";
    return "";
  };
  const jobIds = [];
  for (const doc of jobDocs) {
    for (const other of doc.receipts || []) {
      if (String(other._id) === String(excludeId)) continue;
      const reason = why(other, String(doc.technician_id) === String(technicianId));
      if (!reason) continue;
      jobIds.push(doc.job_id);
      found.push({
        where: "job",
        job_id: String(doc.job_id),
        technician_id: String(doc.technician_id),
        reason,
        counted: Boolean(other.counted),
        receipt: receiptView(other),
        at: other.counted?.at || doc.submitted_at,
      });
    }
  }
  for (const doc of vanDocs) {
    if (String(doc._id) === String(excludeId)) continue;
    const reason = why(doc, String(doc.technician_id) === String(technicianId));
    if (!reason) continue;
    found.push({
      where: "van",
      van_receipt_id: String(doc._id),
      technician_id: String(doc.technician_id),
      reason,
      counted: doc.status === "counted",
      receipt: receiptView(doc),
      at: doc.counted_at || doc.createdAt,
    });
  }
  if (jobIds.length) {
    const jobs = await Job.find({ _id: { $in: jobIds } }).select("job_reference").lean();
    const byId = new Map(jobs.map((job) => [String(job._id), jobLabel(job)]));
    for (const row of found) if (row.job_id) row.job_reference = byId.get(row.job_id) || "";
  }
  return found;
}

function isObjectId(value) {
  return typeof value === "string" && /^[0-9a-f]{24}$/i.test(value) && mongoose.isValidObjectId(value);
}

module.exports = {
  PapersRefusal,
  refuse,
  NOT_IN,
  NOT_PAID_METHODS,
  BATTERY_RE,
  FUEL_RE,
  JOB_FIELDS,
  MAX_PHOTO_BYTES,
  CLIENT_ID_RE,
  ensurePapersIndexes,
  allowedCountries,
  papersAllowedHere,
  getSetting,
  dayOf,
  isDay,
  startOf,
  partnerDriverIds,
  needsPapersQuery,
  needsPapers,
  repairsByJobFor,
  totalOf,
  jobView,
  jobLabel,
  originOf,
  papersView,
  paperView,
  receiptView,
  stillDue,
  savePhoto,
  sendPhoto,
  parseAmount,
  parseReceipt,
  saveByTechnician,
  readinessForSettlement,
  auditBlock,
  findSameReceipts,
  isObjectId,
  text,
};
