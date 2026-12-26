/**
 * The QR sticker on a covered car (23 Dec 2026).
 *
 * A dealership or insurer prints a sticker for each car on its list. The
 * driver scans it and asks for help from the phone's browser: no app and no
 * sign-in. The car is already known, so the page asks only where it is, what
 * is wrong and a phone number.
 *
 * Anyone who can see the sticker can scan it, so:
 *   - the page never shows the owner's name or phone, the cover dates or how
 *     many visits are left;
 *   - it sends nobody by itself: the request is a lead, and dispatch rings
 *     the phone before giving it to a technician;
 *   - a car has one open request at a time, and at most MAX_PER_DAY a day.
 *
 * The code is random (128 bits) and stays the same for the life of the
 * sticker. Replacing it ends the old one. The address is printed on paper:
 * STICKER_BASE_URL must go on working for years.
 */
const crypto = require("crypto");
const CoveredVehicle = require("../models/CoveredVehicle");
const HelpRequest = require("../models/HelpRequest");
const Insurer = require("../models/Insurer");
const Job = require("../models/Job");
const Lead = require("../models/Lead");
const { runUnscoped } = require("../utils/countryContext");
const cases = require("./insurerCases");
const cover = require("./insurerCover");

const CODE_SHAPE = /^[A-Za-z0-9_-]{22}$/;
const MAX_PER_DAY = 5;
const DAY_MS = 24 * 60 * 60 * 1000;
const newCode = () => crypto.randomBytes(16).toString("base64url");
const hashOf = (text) => crypto.createHash("sha256").update(String(text)).digest("hex");

/** What the driver may say is wrong, and the job type it becomes ("" : dispatch chooses). */
const PROBLEMS = {
  battery: { jobType: "Battery Replacement", text: "Battery" },
  tyre: { jobType: "Flat Tire", text: "Flat tyre" },
  locked: { jobType: "Lock Out", text: "Locked out" },
  fuel: { jobType: "Fuel Delivery", text: "Out of fuel" },
  accident: { jobType: "Accident", text: "Accident" },
  tow: { jobType: "Towing", text: "Needs a tow" },
  other: { jobType: "", text: "Something else" },
};

let indexesReady = null;
function ensureIndexes() {
  if (!indexesReady) {
    // Only the sticker's own index: the car list's other indexes are sync-indexes' work.
    indexesReady = Promise.all([
      CoveredVehicle.collection.createIndex(
        { "sticker.code": 1 },
        { unique: true, partialFilterExpression: { "sticker.code": { $gt: "" } } }
      ),
      HelpRequest.createIndexes(),
    ]).catch((err) => {
      indexesReady = null;
      throw err;
    });
  }
  return indexesReady;
}

function stickerUrl(code) {
  const base = process.env.STICKER_BASE_URL || process.env.INSURANCE_PORTAL_URL || "https://insurance.clicks.qa";
  return `${String(base).replace(/\/+$/, "")}/h/${code}`;
}

/** Each car's code, made for those that have none. Answers a Map of car id to code. */
async function codesFor(insurerId, vehicleIds) {
  await ensureIndexes();
  const now = new Date();
  const filter = { _id: { $in: vehicleIds }, insurer_id: insurerId };
  const rows = await CoveredVehicle.find(filter).select("_id sticker").lean();
  const missing = rows.filter((r) => !r.sticker?.code);
  if (missing.length) {
    await CoveredVehicle.bulkWrite(
      missing.map((r) => ({
        updateOne: {
          // Only if nobody made one a moment ago.
          filter: { _id: r._id, insurer_id: insurerId, "sticker.code": { $in: [null, ""] } },
          update: { $set: { sticker: { code: newCode(), made_at: now, busy_until: null } } },
          timestamps: false,
        },
      })),
      { ordered: false }
    );
  }
  const fresh = missing.length ? await CoveredVehicle.find(filter).select("_id sticker").lean() : rows;
  return new Map(fresh.filter((r) => r.sticker?.code).map((r) => [String(r._id), r.sticker.code]));
}

/** A new code for one car: its printed stickers stop working. */
async function replaceCode(insurerId, vehicleId) {
  await ensureIndexes();
  const code = newCode();
  await CoveredVehicle.updateOne(
    { _id: vehicleId, insurer_id: insurerId },
    { $set: { sticker: { code, made_at: new Date(), busy_until: null } } },
    { timestamps: false }
  );
  return code;
}

/** The car, its account and its cover today for a scanned code; null when the code is not one. */
async function openSticker(code) {
  if (!CODE_SHAPE.test(String(code || ""))) return null;
  return runUnscoped(async () => {
    const vehicle = await CoveredVehicle.findOne({ "sticker.code": String(code) }).lean();
    if (!vehicle) return null;
    const insurer = await Insurer.findById(vehicle.insurer_id);
    if (!insurer) return null;
    const found = await cover.checkVehicleId(vehicle._id, { insurerId: insurer._id });
    return { vehicle, insurer, found };
  });
}

/** Whether help is already on its way to this car, however it was asked for. */
async function hasOpenHelp({ vehicle, insurer }) {
  return runUnscoped(async () => {
    const mine = { "insurer.insurer_id": insurer._id, "insurer.covered_vehicle_id": vehicle._id };
    if (await Job.exists({ ...mine, job_status: { $in: cases.OPEN_JOB_STATUSES } })) return true;
    if (await Lead.exists({ ...mine, status: { $in: cases.OPEN_LEAD_STATUSES } })) return true;
    // A car out of cover is an ordinary request, known only by its sticker.
    const last = await HelpRequest.findOne({ vehicle_id: vehicle._id }).sort({ created_at: -1 }).lean();
    if (!last) return false;
    const lead = await Lead.findById(last.lead_id).select("status job_id").lean();
    if (!lead) return false;
    if (lead.job_id) return Boolean(await Job.exists({ _id: lead.job_id, job_status: { $in: cases.OPEN_JOB_STATUSES } }));
    return cases.OPEN_LEAD_STATUSES.includes(lead.status);
  });
}

function logoOf(insurer) {
  const logo = insurer.reportLogo;
  return typeof logo === "string" && /^data:image\/(png|jpe?g|webp);base64,/i.test(logo) ? logo : null;
}

/** What anyone who scans the sticker sees. Nothing of the owner, the dates or the visits. */
function publicView({ vehicle, insurer, found }, { busy, supportPhone }) {
  return {
    account: { name: insurer.name || "", logo: logoOf(insurer) },
    // The account's own number, else Sanad's desk.
    phone: (found.active && insurer.hotline) || supportPhone || "",
    car: {
      plate: vehicle.plate || "",
      name: [vehicle.vehicleMake, vehicle.vehicleModel].filter(Boolean).join(" "),
    },
    // "on": covered; "check": on the list, but this visit may have a price; "off": not on cover.
    cover: !found.active ? "off" : found.covered ? "on" : "check",
    busy: Boolean(busy),
    // For the map and the ambulance number.
    country: insurer.countryCode || "QA",
    problems: Object.keys(PROBLEMS),
  };
}

/** How many requests this sticker sent in the last day. */
async function countToday(vehicleId, now = new Date()) {
  return HelpRequest.countDocuments({ vehicle_id: vehicleId, created_at: { $gt: new Date(now.getTime() - DAY_MS) } });
}

/** Hold the sticker while one request is made, so two presses make one lead. */
async function hold(vehicleId, now = new Date()) {
  const until = new Date(now.getTime() + 30 * 1000);
  const done = await runUnscoped(() =>
    CoveredVehicle.updateOne(
      { _id: vehicleId, $or: [{ "sticker.busy_until": null }, { "sticker.busy_until": { $lt: now } }] },
      { $set: { "sticker.busy_until": until } },
      { timestamps: false }
    )
  );
  return done.modifiedCount === 1;
}
const letGo = (vehicleId) =>
  runUnscoped(() => CoveredVehicle.updateOne({ _id: vehicleId }, { $set: { "sticker.busy_until": null } }, { timestamps: false })).catch(() => {});

/** Remember who sent it; the answer is the secret the phone keeps. */
async function remember({ vehicle, insurer }, lead) {
  await ensureIndexes();
  const secret = newCode();
  await HelpRequest.create({ vehicle_id: vehicle._id, insurer_id: insurer._id, lead_id: lead._id, secretHash: hashOf(secret) });
  return secret;
}

/** How one request is going, for the phone that sent it. */
async function requestState(secret, now = new Date()) {
  if (!CODE_SHAPE.test(String(secret || ""))) return null;
  return runUnscoped(async () => {
    const sent = await HelpRequest.findOne({ secretHash: hashOf(secret) }).lean();
    if (!sent) return null;
    const lead = await Lead.findById(sent.lead_id).select("status job_id").lean();
    if (!lead) return null;
    if (!lead.job_id) return { state: lead.status === "lost" ? "closed" : "received", track: null };
    const job = await Job.findById(lead.job_id).select("job_status completed_at insurer customer_id clientMobileNumber").lean();
    if (!job || job.job_status === "cancelled") return { state: "closed", track: null };
    if (job.job_status === "completed" && now - new Date(job.completed_at || now) > DAY_MS) return { state: "done", track: null };
    let track = null;
    if (job.insurer?.insurer_id) {
      // The same tracking page every driver of a covered car gets.
      const { token } = await require("./insurerTrackLinks").linkOf(job, now);
      track = `/t/${token}`;
    }
    const state =
      job.job_status === "completed" ? "done" : ["en_route", "arrived", "in_progress"].includes(job.job_status) ? "on_the_way" : "received";
    return { state, track };
  });
}

module.exports = {
  MAX_PER_DAY,
  PROBLEMS,
  codesFor,
  countToday,
  hasOpenHelp,
  hold,
  letGo,
  openSticker,
  publicView,
  remember,
  replaceCode,
  requestState,
  stickerUrl,
};
