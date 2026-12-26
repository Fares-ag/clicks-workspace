/**
 * The driver's tracking link (22 Dec 2026).
 *
 * The driver of an insurer's covered car gets a text when the van sets off
 * ("see where the van is") and one when it arrives ("tell us how it went"),
 * both with the same link to /t/<token> on the insurance website. The page
 * shows the van coming, the arrival time and the steps, and after the job
 * a rating form for 7 days. The insurer's staff can also get the link from
 * the case page to send it themselves (that makes a new link; the old one
 * ends).
 *
 * The texts go out only for an insurer with trackTextsEnabled, for cases
 * that changed in the last 3 hours (switching it on never texts old
 * cases), and never with the server's INSURER_TRACK_TEXTS=off. Each text is
 * sent once: its *TextAt field is set atomically before it is queued. They
 * are queued in the outbox and the tech API sends them with its SMS
 * provider, like the insurer alert texts.
 *
 * What the driver never sees: the technician's name, phone or photo, any
 * price, or Sanad's costs. The van's position is shown only while the case
 * is on the way and only when it is at most 5 minutes old (the insurer
 * portal's own rule, services/insurerCases.js); it stops when the
 * technician arrives.
 *
 * The token: 16 bytes, base64url (22 characters). It is never stored; the
 * link keeps its sha256 (to find it) and a random salt the server turns
 * into the token with its own key (TRACK_LINK_SECRET, else derived from
 * JWT_SECRET), so the arrival text can carry the same link as the first.
 */
const crypto = require("crypto");
const InsurerTrackLink = require("../models/InsurerTrackLink");
const Insurer = require("../models/Insurer");
const OutboxEvent = require("../models/OutboxEvent");
const cases = require("./insurerCases");
const { captureHandledError } = require("../middleware/sentry");
const { runUnscoped } = require("../utils/countryContext");

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** Only cases that changed this recently are texted. */
const RECENT_MS = 3 * HOUR;
/** A finished case's link: the page and the rating stay this long. */
const DONE_KEEP_MS = 7 * DAY;
/** The latest an open case's link lives (made again by a new link). */
const OPEN_KEEP_MS = 3 * DAY;

const TAGS = ["quick", "polite", "clear", "careful"];
const TAG_WORDS = { quick: "Came quickly", polite: "Polite", clear: "Explained clearly", careful: "Took care of the car" };
const ENDED = "This link has ended.";

const TOKEN_SHAPE = /^[A-Za-z0-9_-]{22}$/;
const JOB_SELECT = `${cases.JOB_FIELDS} customer_id updatedAt`;
const TECH_POSITION = "currentLocation lastLocationAt";

// ---------------------------------------------------------------------------
// Tokens and addresses
// ---------------------------------------------------------------------------

function linkKey() {
  if (process.env.TRACK_LINK_SECRET) return process.env.TRACK_LINK_SECRET;
  if (!process.env.JWT_SECRET) return null;
  return crypto.createHmac("sha256", process.env.JWT_SECRET).update("sanad:insurer-track-link").digest();
}

const newSalt = () => crypto.randomBytes(16).toString("base64url");
const hashOf = (token) => crypto.createHash("sha256").update(String(token)).digest("hex");

function tokenOf(salt) {
  const key = linkKey();
  if (!key) throw new Error("No key for tracking links (TRACK_LINK_SECRET or JWT_SECRET)");
  return crypto.createHmac("sha256", key).update(`track:${salt}`).digest().subarray(0, 16).toString("base64url");
}

/** Where a link points: TRACK_LINK_BASE, else <INSURANCE_PORTAL_URL>/t/. */
function linkBase() {
  const set = String(process.env.TRACK_LINK_BASE || "").trim();
  if (set) return set.endsWith("/") ? set : `${set}/`;
  const portal = String(process.env.INSURANCE_PORTAL_URL || "https://insurance.clicks.qa").replace(/\/+$/, "");
  return `${portal}/t/`;
}

function urlOf(token, lang) {
  return `${linkBase()}${token}${lang === "ar" ? "?lang=ar" : ""}`;
}

const textsOff = () => String(process.env.INSURER_TRACK_TEXTS || "").trim().toLowerCase() === "off";

/** A phone that can take a text, or "". */
function phoneOf(raw) {
  const text = String(raw || "").trim();
  return text.replace(/\D/g, "").length >= 7 ? text : "";
}

/** Arabic if the driver's app is set to Arabic, else English. */
async function langOf(job) {
  if (!job.customer_id) return "en";
  try {
    const Customer = require("../models/Customer");
    const customer = await Customer.findById(job.customer_id).select("app_language").lean();
    return customer && customer.app_language === "ar" ? "ar" : "en";
  } catch {
    return "en";
  }
}

const ARABIC_DIGITS = "٠١٢٣٤٥٦٧٨٩";
const arabicDigits = (text) => String(text).replace(/\d/g, (d) => ARABIC_DIGITS[Number(d)]);

/** The two texts, kept short (an Arabic text costs more parts). */
function textOf(kind, { insurerName, plate, url, lang }) {
  const name = String(insurerName || "").trim() || (lang === "ar" ? "سند" : "Sanad RSA");
  const car = String(plate || "").trim();
  if (lang === "ar") {
    return kind === "arrived"
      ? `${name}: وصل الفني إلى سيارتك. بعد انتهاء العمل، أخبرنا كيف كانت الخدمة: ${url}`
      : `${name}: المساعدة في الطريق إلى سيارتك${car ? ` ${arabicDigits(car)}` : ""}. تابع السيارة وموعد الوصول: ${url}`;
  }
  return kind === "arrived"
    ? `${name}: the technician has arrived at your car. After the job, tell us how it went: ${url}`
    : `${name}: help is on the way for your car${car ? ` ${car}` : ""}. See where the van is and when it arrives: ${url}`;
}

// ---------------------------------------------------------------------------
// Links
// ---------------------------------------------------------------------------

let indexesReady = null;
function ensureIndexes() {
  if (!indexesReady) indexesReady = InsurerTrackLink.init().catch(() => {});
  return indexesReady;
}

/** The case's link and its token, made when there is none. */
async function linkOf(job, now = new Date()) {
  await ensureIndexes();
  const existing = await InsurerTrackLink.findOne({ job_id: job._id }).lean();
  if (existing) return { link: existing, token: tokenOf(existing.tokenSalt) };
  const salt = newSalt();
  const token = tokenOf(salt);
  try {
    const made = await InsurerTrackLink.create({
      job_id: job._id,
      insurer_id: job.insurer.insurer_id,
      tokenHash: hashOf(token),
      tokenSalt: salt,
      lang: await langOf(job),
      endsAt: new Date(now.getTime() + OPEN_KEEP_MS),
    });
    return { link: made.toObject(), token };
  } catch (err) {
    // Another server made it a moment ago.
    if (err && err.code === 11000) {
      const other = await InsurerTrackLink.findOne({ job_id: job._id }).lean();
      if (other) return { link: other, token: tokenOf(other.tokenSalt) };
    }
    throw err;
  }
}

/** A new token for the case: the old link ends at once. */
async function rotateLink(job, now = new Date()) {
  const { link } = await linkOf(job, now);
  const salt = newSalt();
  const token = tokenOf(salt);
  const updated = await InsurerTrackLink.findOneAndUpdate(
    { _id: link._id },
    {
      $set: {
        tokenSalt: salt,
        tokenHash: hashOf(token),
        handedOutAt: now,
        endsAt: new Date(Math.max(new Date(link.endsAt).getTime(), now.getTime() + OPEN_KEEP_MS)),
      },
    },
    { new: true, lean: true }
  );
  return { link: updated, token };
}

/** When a link ends: a cancelled case at once, a finished one 7 days after the finish. */
function endOf(link, job) {
  if (!job || job.job_status === "cancelled") return new Date(0);
  if (job.job_status === "completed") {
    const done = job.completed_at ? new Date(job.completed_at) : new Date(link.updatedAt || link.createdAt);
    return new Date(done.getTime() + DONE_KEEP_MS);
  }
  return new Date(link.endsAt);
}

// ---------------------------------------------------------------------------
// The texts (every minute, from the insurer alerts' timer)
// ---------------------------------------------------------------------------

async function queueText(kind, { link, token, job, insurer, phone }) {
  const { enqueueOutboxEvent, OUTBOX_TYPES } = require("./outboxWorker");
  const message = textOf(kind, {
    insurerName: insurer.name,
    plate: (job.insurer && job.insurer.plate) || job.licensePlate,
    url: urlOf(token, link.lang),
    lang: link.lang,
  });
  return enqueueOutboxEvent(OUTBOX_TYPES.INSURER_TRACK_SMS, {
    link_id: String(link._id),
    job_id: String(job._id),
    kind,
    to: phone,
    message,
    token_hash: link.tokenHash,
  });
}

/** Set a text's time if it was not set: true when this call set it (and so sends it). */
async function claimText(linkId, field, now) {
  const res = await InsurerTrackLink.updateOne({ _id: linkId, [field]: null }, { $set: { [field]: now } });
  return res.modifiedCount === 1;
}

/**
 * Cases of insurers that text their drivers: a link and the "on the way"
 * text when the van sets off, the "arrived" text when it arrives. Never
 * throws; answers how many texts were queued.
 */
async function scanTrackTexts({ now = new Date() } = {}) {
  const out = { setOff: 0, arrived: 0 };
  if (textsOff()) return out;
  try {
    return await runUnscoped(async () => {
      const insurers = await Insurer.find({ trackTextsEnabled: true, isActive: { $ne: false } })
        .select("name hotline countryCode")
        .lean();
      if (!insurers.length) return out;
      const byId = new Map(insurers.map((i) => [String(i._id), i]));
      const Job = require("../models/Job");
      const since = new Date(now.getTime() - RECENT_MS);
      const jobs = await Job.find({
        "insurer.insurer_id": { $in: insurers.map((i) => i._id) },
        updatedAt: { $gte: since },
        job_status: { $in: ["en_route", "arrived", "in_progress", "completed"] },
        $or: [{ en_route_at: { $gte: since } }, { arrived_at: { $gte: since } }],
      })
        .select("insurer licensePlate job_status en_route_at arrived_at clientMobileNumber customer_id")
        .limit(500)
        .lean();
      for (const job of jobs) {
        try {
          const insurer = byId.get(String(job.insurer.insurer_id));
          const phone = phoneOf(job.clientMobileNumber);
          if (!insurer || !phone) continue;
          const after = (d) => d && new Date(d) >= since;
          const setOff = job.job_status === "en_route" && !job.arrived_at && after(job.en_route_at);
          const arrived = after(job.arrived_at) && ["arrived", "in_progress", "completed"].includes(job.job_status);
          if (!setOff && !arrived) continue;
          const { link, token } = await linkOf(job, now);
          if (setOff && !link.setOffTextAt && (await claimText(link._id, "setOffTextAt", now))) {
            await queueText("set_off", { link, token, job, insurer, phone });
            out.setOff += 1;
          }
          if (arrived && !link.arrivedTextAt && (await claimText(link._id, "arrivedTextAt", now))) {
            await queueText("arrived", { link, token, job, insurer, phone });
            out.arrived += 1;
          }
        } catch (err) {
          console.error("[insurer-track] a case's text was not queued:", err && err.message);
          captureHandledError(err);
        }
      }
      return out;
    });
  } catch (err) {
    console.error("[insurer-track] scan failed:", err && err.message);
    captureHandledError(err);
    return out;
  }
}

async function noteOutcome(event, outcome, message) {
  if (!event || !event._id) return;
  const set = { outcome };
  // The link is not kept in the outbox once the text is done with.
  if (message) set["payload.message"] = String(message).replace(/\/[A-Za-z0-9_-]{22}(?=$|[?#\s])/g, "/[link]");
  await OutboxEvent.updateOne({ _id: event._id }, { $set: set }).catch(() => {});
}

/** Outbox "insurer.track.sms". Sent by the tech API, which holds the SMS provider. */
async function deliverTrackText(payload, event) {
  const send = require("./insurerAlerts").smsSenderNow();
  if (!send) throw new Error("No text sender on this server; the tech API sends tracking texts");
  const message = String((payload && payload.message) || "");
  if (textsOff()) return noteOutcome(event, "TEXTS_OFF", message);
  const link = await InsurerTrackLink.findById(payload && payload.link_id).lean();
  if (!link) return noteOutcome(event, "NO_LINK", message);
  if (link.tokenHash !== payload.token_hash) return noteOutcome(event, "LINK_CHANGED", message);
  const Job = require("../models/Job");
  const job = await runUnscoped(() => Job.findById(link.job_id).select("job_status completed_at").lean());
  if (!job || endOf(link, job) <= new Date()) return noteOutcome(event, "LINK_ENDED", message);
  if (!phoneOf(payload.to) || !message) return noteOutcome(event, "NO_PHONE", message);
  await send(payload.to, message);
  return noteOutcome(event, "SENT", message);
}

// ---------------------------------------------------------------------------
// The page (public, no sign-in)
// ---------------------------------------------------------------------------

/** The link and its case for a token, or null (unknown, ended, cancelled: all the same). */
async function openLink(token, now = new Date()) {
  if (!TOKEN_SHAPE.test(String(token || ""))) return null;
  return runUnscoped(async () => {
    const link = await InsurerTrackLink.findOne({ tokenHash: hashOf(token) }).lean();
    if (!link) return null;
    const Job = require("../models/Job");
    const job = await Job.findById(link.job_id).select(JOB_SELECT).populate("assignedTechnician", TECH_POSITION).lean();
    if (!job || endOf(link, job) <= now) return null;
    const insurer = await Insurer.findById(link.insurer_id).select("name hotline reportLogo isActive kind").lean();
    if (!insurer) return null;
    return { link, job, insurer };
  });
}

const STATE_OF = {
  pending: "received",
  assigned: "received",
  accepted: "received",
  on_hold: "received",
  en_route: "on_the_way",
  arrived: "arrived",
  in_progress: "arrived",
  completed: "done",
};

function logoOf(insurer) {
  const logo = insurer && insurer.reportLogo;
  return typeof logo === "string" && /^data:image\/(png|jpe?g|webp|svg\+xml|gif);base64,/i.test(logo) ? logo : null;
}

function serviceOf(jobType) {
  const { JOB_TYPE_LABELS, LEGACY_JOB_TYPE_LABELS } = require("../constants/jobTypes");
  const key = String(jobType || "");
  return { key, label: (JOB_TYPE_LABELS && JOB_TYPE_LABELS[key]) || (LEGACY_JOB_TYPE_LABELS && LEGACY_JOB_TYPE_LABELS[key]) || key };
}

/**
 * What the driver's page shows. Built from the portal's own case shape
 * (position and arrival time rules included), then cut down: nothing of the
 * technician but the van's place, no prices, no driver's details.
 */
function publicView({ link, job, insurer }, now = new Date()) {
  const c = cases.caseFromJob(job, { now });
  const state = STATE_OF[job.job_status] || "received";
  const onTheWay = state === "on_the_way";
  const at = (d) => (d ? new Date(d) : null);
  return {
    state,
    lang: link.lang === "ar" ? "ar" : "en",
    now,
    insurer: { name: insurer.name || "", logo: logoOf(insurer), hotline: insurer.hotline || "" },
    service: serviceOf(job.jobType),
    plate: c.plate,
    steps: [
      { key: "received", at: at(c.requested_at) },
      { key: "assigned", at: at(c.assigned_at || c.accepted_at) },
      { key: "on_the_way", at: at(c.en_route_at) },
      { key: "arrived", at: at(c.arrived_at) },
      { key: "done", at: at(c.completed_at) },
    ],
    eta:
      onTheWay && Number.isFinite(c.eta_minutes)
        ? { minutes: c.eta_minutes, at: new Date(now.getTime() + c.eta_minutes * MINUTE) }
        : null,
    van: onTheWay && c.technician ? { lat: c.technician.lat, lng: c.technician.lng, at: c.technician.seen_at } : null,
    car: c.point ? { lat: c.point.lat, lng: c.point.lng } : null,
    rating: { given: !!(link.rating && link.rating.at), scale: "0-10" },
  };
}

/**
 * A dealership's tow: the service centre the car goes to and, until the job
 * is done, the others the driver may choose instead (nearest the car first,
 * those serving its brand). Null for any other case.
 */
async function branchChoiceOf({ job, insurer }) {
  if (!insurer || insurer.kind !== "dealer") return null;
  const tow = job.insurer && job.insurer.towDestination;
  if (!tow || !tow.branch_id || job.job_status === "cancelled") return null;
  const canChoose = !tow.received_at && !["completed", "arrived", "in_progress"].includes(job.job_status);
  const current = { id: String(tow.branch_id), name: tow.name || "", address: tow.address || "" };
  if (!canChoose) return { current, can_choose: false, places: [] };
  const c = job.locationCoordinates && job.locationCoordinates.coordinates;
  const point = Array.isArray(c) && c.length >= 2 ? { lat: Number(c[1]), lng: Number(c[0]) } : null;
  const list = await runUnscoped(() =>
    require("./dealerCover").serviceCentresFor(job.insurer.insurer_id, job.vehicleMake || "", point)
  );
  return {
    current,
    can_choose: list.length > 1,
    places: list.map((p) => ({ id: p.id, name: p.name, address: p.address, hours: p.hours, distance_km: p.distance_km ?? null })),
  };
}

/** The driver picks another of the dealership's service centres, before the technician reaches the car. */
async function chooseBranch(token, body, now = new Date()) {
  const opened = await openLink(token, now);
  if (!opened) throw new TrackRefusal(404, "ENDED", ENDED);
  const choice = await branchChoiceOf(opened);
  if (!choice) throw new TrackRefusal(409, "NO_CHOICE", "This case has no service centre to choose.");
  if (!choice.can_choose) throw new TrackRefusal(409, "TOO_LATE", "The technician is already with the car. Call us to change where it goes.");
  const id = String((body && body.branch_id) || "");
  if (!choice.places.some((p) => p.id === id)) throw new TrackRefusal(400, "BAD_PLACE", "Choose one of the service centres on the list.");
  if (id === choice.current.id) return { destination: choice.current };
  const towRules = require("./towRules");
  try {
    const moved = await runUnscoped(() => towRules.changeDestination(opened.job._id, { branchId: id, by: "driver", now }));
    return { destination: { id: String(moved.destination.branch_id), name: moved.destination.name } };
  } catch (err) {
    if (err instanceof towRules.TowRuleError) throw new TrackRefusal(err.status, err.code, err.message);
    throw err;
  }
}

class TrackRefusal extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/**
 * The driver's rating: once, only when the job is done, within 7 days (the
 * link's life). "How likely are you to recommend": a score from 0 to 10.
 * A page opened before the change may still send 1 to 5 stars. A score of
 * 0 to 6 tells Sanad's own office at once, never the insurer (services/driverScores.js).
 */
async function rateLink(token, body, now = new Date()) {
  const opened = await openLink(token, now);
  if (!opened) throw new TrackRefusal(404, "ENDED", ENDED);
  const { link, job } = opened;
  if (job.job_status !== "completed") throw new TrackRefusal(409, "NOT_DONE", "You can rate the help once the job is done.");
  if (link.rating && link.rating.at) throw new TrackRefusal(409, "ALREADY_RATED", "Thank you. This job has been rated.");
  const b = body || {};
  let score = null;
  let stars;
  if (b.score !== undefined && b.score !== null) {
    score = Number(b.score);
    if (!Number.isInteger(score) || score < 0 || score > 10) throw new TrackRefusal(400, "BAD_SCORE", "Choose a number from 0 to 10.");
    // The job keeps 1 to 5 stars, like every other rating.
    stars = Math.min(5, Math.max(1, Math.round(score / 2)));
  } else {
    stars = Number(b.stars);
    if (!Number.isInteger(stars) || stars < 1 || stars > 5) throw new TrackRefusal(400, "BAD_SCORE", "Choose a number from 0 to 10.");
  }
  if (b.tags !== undefined && !Array.isArray(b.tags)) throw new TrackRefusal(400, "BAD_TAGS", "Choose from the list.");
  const tags = [...new Set((b.tags || []).map(String))];
  if (tags.some((tag) => !TAGS.includes(tag))) throw new TrackRefusal(400, "BAD_TAGS", "Choose from the list.");
  if (b.comment !== undefined && b.comment !== null && typeof b.comment !== "string") {
    throw new TrackRefusal(400, "BAD_COMMENT", "Write your comment as text.");
  }
  const comment = String(b.comment || "").trim();
  if (comment.length > 500) throw new TrackRefusal(400, "BAD_COMMENT", "Keep the comment under 500 characters.");

  const rating = { ...(score != null ? { score } : {}), stars, tags, comment, at: now };
  const saved = await InsurerTrackLink.updateOne({ _id: link._id, "rating.at": null }, { $set: { rating } });
  if (saved.modifiedCount !== 1) throw new TrackRefusal(409, "ALREADY_RATED", "Thank you. This job has been rated.");

  // The job's own rating, only when it has none: the customer app's rule
  // (rate once, edit for 24 hours from rated_at) carries on unchanged.
  const Job = require("../models/Job");
  const copied = await runUnscoped(() =>
    Job.updateOne(
      { _id: job._id, $or: [{ rating: null }, { rating: { $exists: false } }] },
      { $set: { rating: stars, rating_description: comment, rated_at: now } }
    )
  );
  await require("./driverScores").tellOfficeIfUnhappy(job, { score, comment });
  return { rating, copied_to_job: copied.modifiedCount === 1 };
}

// ---------------------------------------------------------------------------
// The insurer portal
// ---------------------------------------------------------------------------

/** For the case page: when the driver was texted the link (never the token, never the driver's score). */
async function trackInfoOf(jobId) {
  const link = await InsurerTrackLink.findOne({ job_id: jobId }).select("setOffTextAt arrivedTextAt handedOutAt").lean();
  return {
    sentAt: (link && (link.setOffTextAt || link.arrivedTextAt)) || null,
    handedOutAt: (link && link.handedOutAt) || null,
  };
}

/** A fresh link for the staff to send the driver themselves; the old one ends. */
async function handOutLink(job, now = new Date()) {
  if (!job || job.job_status === "cancelled") throw new TrackRefusal(409, "CANCELLED", "This case was cancelled, so it has no tracking link.");
  if (job.job_status === "completed" && job.completed_at && now - new Date(job.completed_at) > DONE_KEEP_MS) {
    throw new TrackRefusal(409, "ENDED", "This case finished more than 7 days ago, so its tracking link has ended.");
  }
  const { link, token } = await rotateLink(job, now);
  return { link: urlOf(token, link.lang), lang: link.lang };
}

module.exports = {
  TAGS,
  TAG_WORDS,
  ENDED,
  TrackRefusal,
  hashOf,
  tokenOf,
  linkBase,
  urlOf,
  textOf,
  textsOff,
  linkOf,
  rotateLink,
  endOf,
  scanTrackTexts,
  deliverTrackText,
  openLink,
  publicView,
  branchChoiceOf,
  chooseBranch,
  rateLink,
  trackInfoOf,
  handOutLink,
};
