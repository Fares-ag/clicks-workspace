/**
 * Insurer cover.
 *
 * An insurer (models/Insurer.js) gives us a list of covered
 * cars (models/CoveredVehicle.js) and a contract: which job types it pays
 * for and how many visits a car may have in its cover period. A job made for
 * a covered car's plate is the insurer's case: it is stamped with the cover
 * here, the insurer sees it on its portal, and it is counted against the
 * car's limit.
 *
 * The rules, in one place:
 *   - A car is matched by its plate alone, letters and digits only.
 *   - Cover applies between coverStart and the end of coverEnd's day, while
 *     the row is "active", the insurer's account is active and its contract
 *     dates (when set) include the day.
 *   - A visit is covered when its job type is in the contract and the car
 *     has visits left. A tow also needs tows left when the contract limits
 *     them separately.
 *   - A visit counts from the moment its job exists, unless the job is
 *     cancelled.
 *   - A car may be on one of the insurer's plans (models/CoverPlan.js): the
 *     plan's services and limits then stand in for the insurer's own, for
 *     the whole cover period (a dealership's plans count per year).
 *   - A waiting period (the plan's, else the insurer's waitingDays) leaves
 *     the first days of a car's cover uncovered.
 */
const mongoose = require("mongoose");

const TOW_JOB_TYPES = ["Towing"];

/** What a new insurer covers until someone chooses otherwise. */
const DEFAULT_COVERED_SERVICES = [
  "Towing",
  "Jump Start",
  "Flat Tire",
  "Tire Change",
  "Lock Out",
  "Fuel Delivery",
  "Battery Replacement",
  "No Start",
  "Overheating",
];

const REASONS = {
  cancelled: "This car was taken off cover",
  not_started: "Cover has not started yet",
  expired: "Cover has ended",
  insurer_inactive: "The insurer's account is not active",
  contract_not_started: "The insurer's contract has not started yet",
  contract_ended: "The insurer's contract has ended",
  service_not_covered: "This service is not part of the cover",
  limit_used: "Every covered visit has been used",
  tow_limit_used: "Every covered tow has been used",
  set_aside: "Sanad's dispatch made this a paid visit",
  waiting_period: "Cover started too recently: the waiting period has not passed",
};

const ARABIC_DIGITS = "٠١٢٣٤٥٦٧٨٩";
const PERSIAN_DIGITS = "۰۱۲۳۴۵۶۷۸۹";

/** A plate reduced to its letters and digits, so "12 345" matches "12345". */
function normalizePlate(raw) {
  let text = String(raw == null ? "" : raw);
  text = text.replace(/[٠-٩]/g, (d) => String(ARABIC_DIGITS.indexOf(d)));
  text = text.replace(/[۰-۹]/g, (d) => String(PERSIAN_DIGITS.indexOf(d)));
  return text
    .normalize("NFKC")
    .toUpperCase()
    .replace(/[^\p{L}\p{N}]/gu, "");
}

function endOfDay(date) {
  const d = new Date(date);
  return new Date(d.getTime() + 24 * 60 * 60 * 1000 - 1);
}

function isTow(jobType) {
  return TOW_JOB_TYPES.includes(String(jobType || ""));
}

function models() {
  return {
    Insurer: require("../models/Insurer"),
    CoveredVehicle: require("../models/CoveredVehicle"),
    Job: require("../models/Job"),
  };
}

/** Why the car has no cover on that day, or "" when it has. */
function coverProblem(vehicle, insurer, at) {
  if (!insurer || insurer.isActive === false) return "insurer_inactive";
  if (vehicle.status !== "active") return "cancelled";
  if (at < new Date(vehicle.coverStart)) return "not_started";
  if (at > endOfDay(vehicle.coverEnd)) return "expired";
  const terms = insurer;
  if (terms.contractStart && at < new Date(terms.contractStart)) return "contract_not_started";
  if (terms.contractEnd && at > endOfDay(terms.contractEnd)) return "contract_ended";
  return "";
}

/** Visits and tows the car has used in its cover period. */
async function usageOf(vehicle, { excludeJobId, window } = {}) {
  const { Job } = models();
  const match = {
    "insurer.covered_vehicle_id": vehicle._id,
    "insurer.covered": true,
    job_status: { $ne: "cancelled" },
    // A dealership's plan counts its limits per year of cover (services/dealerCover.js planWindow).
    createdAt: window
      ? { $gte: window.from, $lte: window.to }
      : { $gte: new Date(vehicle.coverStart), $lte: endOfDay(vehicle.coverEnd) },
  };
  if (excludeJobId) match._id = { $ne: excludeJobId };
  const [visits, tows] = await Promise.all([
    Job.countDocuments(match),
    Job.countDocuments({ ...match, jobType: { $in: TOW_JOB_TYPES } }),
  ]);
  return { visits, tows };
}

function leftOf(limit, used) {
  if (limit == null) return null;
  return Math.max(0, Number(limit) - used);
}

/**
 * Everything a screen needs to say about a car's cover.
 * `jobType`, when given, adds the answer for that one visit.
 */
async function describeCover(vehicle, insurer, { jobType, at = new Date(), excludeJobId } = {}) {
  const terms = insurer || {};
  // A dealership's car on a cover plan has the plan's services and yearly limits (services/dealerCover.js).
  const dealer = require("./dealerCover");
  // An insurer's car may be on one of its plans too; only a dealership counts a plan's limits per year.
  const plan = await dealer.planOf(vehicle);
  const limits = plan ? dealer.planTerms(plan) : terms;
  const problem = coverProblem(vehicle, insurer, at);
  const perYear = plan && dealer.isDealer(insurer);
  const used = await usageOf(vehicle, { excludeJobId, window: perYear ? dealer.planWindow(vehicle, at) : null });
  const visitsLeft = leftOf(limits.visitLimit, used.visits);
  const towsLeft = leftOf(limits.towLimit, used.tows);
  const services = Array.isArray(limits.coveredServices) ? limits.coveredServices : [];
  const waiting = waitingOf(vehicle, plan, insurer, at);

  let reason = problem;
  if (!reason && waiting && !waiting.passed) reason = "waiting_period";
  if (!reason && visitsLeft === 0) reason = "limit_used";
  let visitReason = reason;
  if (!visitReason && jobType) {
    if (!services.includes(jobType)) visitReason = "service_not_covered";
    else if (isTow(jobType) && towsLeft === 0) visitReason = "tow_limit_used";
  }

  return {
    found: true,
    active: !problem,
    covered: jobType ? !visitReason : !reason,
    reason: jobType ? visitReason : reason,
    reason_text: REASONS[jobType ? visitReason : reason] || "",
    insurer: {
      id: String(insurer._id),
      name: insurer.name,
      hotline: terms.hotline || "",
      ...(dealer.isDealer(insurer) ? { kind: "dealer" } : {}),
    },
    ...(plan ? { plan: dealer.shownPlan(plan, { withPrice: false }) } : {}),
    vehicle: {
      id: String(vehicle._id),
      plate: vehicle.plate,
      policyNumber: vehicle.policyNumber || "",
      holderName: vehicle.holderName || "",
      holderPhone: vehicle.holderPhone || "",
      vehicleMake: vehicle.vehicleMake || "",
      vehicleModel: vehicle.vehicleModel || "",
      vehicleYear: vehicle.vehicleYear || null,
      vinNumber: vehicle.vinNumber || "",
      coverStart: vehicle.coverStart,
      coverEnd: vehicle.coverEnd,
      status: vehicle.status,
    },
    services,
    ...(waiting ? { waiting } : {}),
    usage: {
      visits: used.visits,
      tows: used.tows,
      visitLimit: limits.visitLimit == null ? null : Number(limits.visitLimit),
      towLimit: limits.towLimit == null ? null : Number(limits.towLimit),
      visitsLeft,
      towsLeft,
    },
  };
}

/**
 * The car's waiting period: its plan's days, else the insurer's. Null when
 * there is none. `passed` is false during the first `days` days of cover.
 */
function waitingOf(vehicle, plan, insurer, at = new Date()) {
  const own = plan && plan.waitingDays != null ? Number(plan.waitingDays) : null;
  const days = own != null ? own : Number(insurer && insurer.waitingDays) || 0;
  if (!(days > 0) || !vehicle || !vehicle.coverStart) return null;
  const ends = new Date(new Date(vehicle.coverStart).getTime() + days * 24 * 60 * 60 * 1000);
  return { days, ends_at: ends, passed: at >= ends };
}

/** Rows paired with their insurers; rows of a removed insurer are dropped. */
async function pairWithInsurers(rows) {
  if (!rows.length) return [];
  const { Insurer } = models();
  const insurers = await Insurer.find({ _id: { $in: rows.map((r) => r.insurer_id) } }).lean();
  const byId = new Map(insurers.map((i) => [String(i._id), i]));
  return rows
    .map((vehicle) => ({ vehicle, insurer: byId.get(String(vehicle.insurer_id)) }))
    .filter((p) => p.insurer);
}

/** The best row for a plate: one in cover today first, then the newest. */
async function findVehicleByPlate(plate, { at = new Date(), insurerId } = {}) {
  const key = normalizePlate(plate);
  if (key.length < 2) return null;
  const { CoveredVehicle } = models();
  const query = { plateKey: key };
  if (insurerId) query.insurer_id = insurerId;
  const rows = await CoveredVehicle.find(query).sort({ coverEnd: -1 }).limit(10).lean();
  const pairs = await pairWithInsurers(rows);
  if (!pairs.length) return null;
  return pairs.find((p) => !coverProblem(p.vehicle, p.insurer, at)) || pairs[0];
}

/** Cover for a plate, or `{ found: false }`. */
async function checkPlate(plate, { jobType, at = new Date(), insurerId } = {}) {
  const pair = await findVehicleByPlate(plate, { at, insurerId });
  if (!pair) return { found: false, covered: false };
  return describeCover(pair.vehicle, pair.insurer, { jobType, at });
}

async function checkVehicleId(vehicleId, { jobType, at = new Date(), insurerId, excludeJobId } = {}) {
  if (!mongoose.isValidObjectId(vehicleId)) return { found: false, covered: false };
  const { CoveredVehicle, Insurer } = models();
  const query = { _id: vehicleId };
  if (insurerId) query.insurer_id = insurerId;
  const vehicle = await CoveredVehicle.findOne(query).lean();
  if (!vehicle) return { found: false, covered: false };
  const insurer = await Insurer.findById(vehicle.insurer_id).lean();
  if (!insurer) return { found: false, covered: false };
  return describeCover(vehicle, insurer, { jobType, at, excludeJobId });
}

/**
 * An insurer's own search for one of its cars: by plate first, then by
 * policy number, then by the policyholder's phone (its last 8 digits).
 */
async function findForInsurer(insurer, term, { jobType, at = new Date() } = {}) {
  // A dealership also finds a car by its VIN, and lists the cars when several match.
  if (insurer && insurer.kind === "dealer") return require("./dealerCover").findForDealer(insurer, term, { jobType, at });
  const raw = String(term || "").trim();
  if (raw.length < 2) return { found: false, covered: false };
  const { CoveredVehicle } = models();
  const byPlate = await findVehicleByPlate(raw, { at, insurerId: insurer._id });
  if (byPlate) return describeCover(byPlate.vehicle, byPlate.insurer, { jobType, at });
  const escaped = raw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  let vehicle = await CoveredVehicle.findOne({
    insurer_id: insurer._id,
    policyNumber: new RegExp(`^${escaped}$`, "i"),
  })
    .sort({ coverEnd: -1 })
    .lean();
  const digits = raw.replace(/\D/g, "");
  if (!vehicle && digits.length >= 7) {
    vehicle = await CoveredVehicle.findOne({
      insurer_id: insurer._id,
      // "50000142" finds a phone kept as "+974 5000 0142".
      holderPhone: new RegExp(`${digits.slice(-8).split("").join("\\D*")}\\D*$`),
    })
      .sort({ coverEnd: -1 })
      .lean();
  }
  if (!vehicle) return { found: false, covered: false };
  return describeCover(vehicle, insurer, { jobType, at });
}

/**
 * The next case number of an insurer: "SAN-00012". Counted per insurer, so
 * its staff and our dispatch quote the same short number.
 */
async function nextCaseNumber(insurerId) {
  const { Insurer } = models();
  const row = await Insurer.findByIdAndUpdate(
    insurerId,
    { $inc: { caseSeq: 1 } },
    { new: true, select: "caseSeq" }
  ).lean();
  const n = Number(row?.caseSeq) || 1;
  return `SAN-${String(n).padStart(5, "0")}`;
}

/** The line the technician and dispatch read on a covered job. */
function coverNote(cover) {
  return `${cover.insurer.name} covers this visit. Charge the customer only for parts.`;
}

/**
 * The cover for a job about to be made (services/createJobRecord.js).
 *
 * `body.insurer_cover === "none"` turns it off for this job (dispatch chose
 * to charge the customer): the job is an ordinary one, unless the insurer
 * itself opened the case, which then stays its case, marked as not covered.
 * A partner business's job keeps to its own terms and takes no cover.
 * Returns null when there is nothing to stamp.
 *
 * @returns {Promise<null | { cover: object, fields: { insurer: object } }>}
 */
async function coverForNewJob(body, { at = new Date() } = {}) {
  if (!body || body.business_id) return null;

  const asked = body.insurer && typeof body.insurer === "object" ? body.insurer : {};
  const setAside = body.insurer_cover === "none";
  if (setAside && !asked.insurer_id) return null;
  let plate = String(body.licensePlate || "").trim();
  if (!plate && body.customer_vehicle_id && mongoose.isValidObjectId(body.customer_vehicle_id)) {
    const car = await require("../models/CustomerVehicle")
      .findById(body.customer_vehicle_id)
      .select("plate_number")
      .lean();
    plate = String(car?.plate_number || "").trim();
  }

  let cover = null;
  if (asked.covered_vehicle_id) {
    cover = await checkVehicleId(asked.covered_vehicle_id, { jobType: body.jobType, at });
  }
  if ((!cover || !cover.found) && plate) {
    cover = await checkPlate(plate, { jobType: body.jobType, at });
  }
  // A dealership's new car with no plate yet: found by its VIN (services/dealerCover.js).
  if ((!cover || !cover.found) && body.vinNumber) {
    cover = await require("./dealerCover").checkVinForNewJob(body.vinNumber, { jobType: body.jobType, at });
  }
  if (!cover || !cover.found) return null;

  // A car that is on a list but out of cover today is an ordinary job,
  // unless the insurer itself opened the case: then it stays the insurer's
  // case, marked as not covered.
  const openedByInsurer = String(asked.insurer_id || "") === cover.insurer.id;
  if (!openedByInsurer && (setAside || !cover.active)) return null;
  if (setAside) {
    cover.covered = false;
    cover.reason = "set_aside";
    cover.reason_text = REASONS.set_aside;
  }
  const caseNumber = String(asked.caseNumber || "").trim() || (await nextCaseNumber(cover.insurer.id));

  const result = {
    cover,
    fields: {
      insurer: {
        insurer_id: cover.insurer.id,
        insurerName: cover.insurer.name,
        caseNumber,
        covered_vehicle_id: cover.vehicle.id,
        plate: String(cover.vehicle.plate || "").slice(0, 40),
        covered: cover.covered,
        reason: cover.covered ? "" : cover.reason,
        policyNumber: String(asked.policyNumber || cover.vehicle.policyNumber || "").slice(0, 80),
        claimNumber: String(asked.claimNumber || body.claimNumber || "").trim().slice(0, 80),
        checked_at: at,
        opened_by: asked.opened_by || null,
        requested_at: asked.requested_at || at,
      },
    },
  };
  // A dealership's car: its plate saved if it had none, and a tow's service centre.
  if (cover.insurer.kind === "dealer") {
    await require("./dealerCover").addToNewJob(result.fields.insurer, { body, cover, plate, asked });
  } else {
    // An insurer's tow: the garage its tow rules give (services/towRules.js).
    await require("./towRules").addToNewInsurerJob(result.fields.insurer, { body, cover, asked, at });
  }
  return result;
}

/**
 * A tow partner's driver completed a job: record what the partner is owed
 * as a purchase from that vendor, once. Never throws.
 */
async function recordTowPartnerCost(job) {
  try {
    if (!job || !job.assignedTechnician || job.finance_status === "audited") return null;
    const Technician = require("../models/Technician");
    const Vendor = require("../models/Vendor");
    const VendorPurchase = require("../models/VendorPurchase");
    const technician = await Technician.findById(job.assignedTechnician)
      .select("partner_vendor_id")
      .lean();
    if (!technician?.partner_vendor_id) return null;
    const vendor = await Vendor.findById(technician.partner_vendor_id).lean();
    if (!vendor || !vendor.isTowPartner || !(Number(vendor.towRate) > 0)) return null;
    const receiptRef = `TOW-${String(job._id)}`;
    const existing = await VendorPurchase.findOne({ job_id: job._id, receipt_ref: receiptRef }).lean();
    if (existing) return existing;
    const rate = Number(vendor.towRate);
    return await VendorPurchase.create({
      job_id: job._id,
      vendor_id: vendor._id,
      description: `Tow by ${vendor.name}`.slice(0, 300),
      quantity: 1,
      unit_cost: rate,
      discount: 0,
      total_cost: rate,
      receipt_ref: receiptRef,
      purchased_at: job.completed_at || new Date(),
      notes: "Recorded when the partner's driver completed the job, at the agreed rate.",
      countryCode: job.countryCode || vendor.countryCode || "QA",
    });
  } catch (err) {
    console.error("[insurerCover] tow partner cost not recorded:", err.message);
    return null;
  }
}

function parseDate(value) {
  if (value == null || value === "") return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  const text = String(value).trim();
  // 31/12/2026 or 31-12-2026: day first, as written in Qatar.
  const dmy = text.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (dmy) {
    const [, d, m, y] = dmy.map(Number);
    const date = new Date(Date.UTC(y, m - 1, d));
    if (date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
    return date;
  }
  const ymd = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (ymd) {
    const [, y, m, d] = ymd.map(Number);
    const date = new Date(Date.UTC(y, m - 1, d));
    if (date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
    return date;
  }
  return null;
}

const text = (v, max) => String(v == null ? "" : v).trim().slice(0, max);

/** One uploaded row made ready to save, or the reason it cannot be. `plans`: the account's plans by lower-case name. */
function cleanVehicleRow(row, insurer, plans = null) {
  const terms = insurer || {};
  let plate = text(row.plate ?? row.plateNumber ?? row.licensePlate, 40);
  let plateKey = normalizePlate(plate);
  const vin = require("./dealerCover").vinFields(row.vinNumber ?? row.vin);
  // A dealership's car may have no plate yet: its VIN stands in (services/dealerCover.js).
  if (plateKey.length < 2 && terms.kind === "dealer" && vin.vinKey.length >= 11) {
    plate = "";
    plateKey = require("./dealerCover").plateKeyFor("", vin.vinKey);
  }
  if (plateKey.length < 2) return { error: terms.kind === "dealer" ? "The plate or the VIN is missing" : "The plate is missing" };
  const coverStart = parseDate(row.coverStart ?? row.startDate) || parseDate(terms.contractStart);
  const coverEnd = parseDate(row.coverEnd ?? row.endDate) || parseDate(terms.contractEnd);
  if (!coverStart || !coverEnd) return { error: "The cover dates are missing or not dates" };
  if (coverEnd < coverStart) return { error: "Cover ends before it starts" };
  const yearNum = Number(row.vehicleYear ?? row.year);
  // A plan named in the upload ("Gold"): the car is checked against it. No plan column: the car keeps its own.
  const planName = text(row.plan ?? row.planName, 120);
  let planField = {};
  if (planName && plans) {
    const plan = plans.get(planName.toLowerCase());
    if (!plan) return { error: `No plan is named "${planName}"` };
    planField = { plan_id: plan._id };
  }
  return {
    value: {
      ...planField,
      plate,
      plateKey,
      policyNumber: text(row.policyNumber ?? row.policy, 80),
      holderName: text(row.holderName ?? row.name ?? row.clientName, 200),
      holderPhone: text(row.holderPhone ?? row.phone ?? row.phoneNumber, 40),
      vehicleMake: text(row.vehicleMake ?? row.make, 80),
      vehicleModel: text(row.vehicleModel ?? row.model, 80),
      vehicleYear: Number.isInteger(yearNum) && yearNum > 1950 && yearNum < 2100 ? yearNum : null,
      vinNumber: text(row.vinNumber ?? row.vin, 40),
      vinKey: vin.vinKey,
      vinTail: vin.vinTail,
      coverStart,
      coverEnd,
    },
  };
}

const MAX_IMPORT_ROWS = 5000;

/**
 * Add or update an insurer's covered cars. A plate already on the list is
 * updated (and put back on cover if it had been cancelled).
 */
async function importVehicles(insurer, rows, { addedBy = "", via = "", fileName = "" } = {}) {
  const { CoveredVehicle } = models();
  const list = Array.isArray(rows) ? rows : [];
  if (list.length > MAX_IMPORT_ROWS) {
    const err = new Error(`Send at most ${MAX_IMPORT_ROWS} cars at a time`);
    err.status = 400;
    throw err;
  }
  const CoverPlan = require("../models/CoverPlan");
  const planRows = await CoverPlan.find({ insurer_id: insurer._id, isActive: true }).select("name").lean();
  const plans = new Map(planRows.map((p) => [String(p.name).trim().toLowerCase(), p]));
  const rejected = [];
  const byKey = new Map();
  list.forEach((row, index) => {
    const cleaned = cleanVehicleRow(row || {}, insurer, plans);
    if (cleaned.error) {
      rejected.push({ row: index + 1, plate: text(row?.plate, 40), reason: cleaned.error });
      return;
    }
    // The same plate twice in one upload: the later row wins.
    byKey.set(cleaned.value.plateKey, cleaned.value);
  });
  const values = [...byKey.values()];
  if (!values.length) {
    await recordUpload(insurer, { via, addedBy, fileName, rows: list.length, added: 0, updated: 0, rejected });
    return { added: 0, updated: 0, rejected };
  }

  const existing = await CoveredVehicle.find({
    insurer_id: insurer._id,
    plateKey: { $in: values.map((v) => v.plateKey) },
  })
    .select("plateKey")
    .lean();
  const known = new Set(existing.map((e) => e.plateKey));
  const countryCode = insurer.countryCode || "QA";
  await CoveredVehicle.bulkWrite(
    values.map((value) => ({
      updateOne: {
        filter: { insurer_id: insurer._id, plateKey: value.plateKey },
        update: {
          $set: { ...value, status: "active", cancelled_at: null },
          $setOnInsert: { countryCode, added_by: addedBy },
        },
        upsert: true,
      },
    })),
    { ordered: false }
  );
  const updated = values.filter((v) => known.has(v.plateKey)).length;
  const added = values.length - updated;
  await recordUpload(insurer, { via, addedBy, fileName, rows: list.length, added, updated, rejected });
  return { added, updated, rejected };
}

/** The upload's line on the Covered cars page; only for a whole list ("via" given). Never throws. */
async function recordUpload(insurer, { via, addedBy, fileName, rows, added, updated, rejected }) {
  if (!via) return null;
  try {
    const CoverUpload = require("../models/CoverUpload");
    return await CoverUpload.create({
      insurer_id: insurer._id,
      countryCode: insurer.countryCode || "QA",
      via,
      by_name: text(addedBy, 120),
      fileName: text(fileName, 200),
      rows,
      added,
      updated,
      rejected: rejected.length,
      rejectedRows: rejected.slice(0, 50).map((r) => ({ row: r.row, plate: text(r.plate, 40), reason: text(r.reason, 200) })),
    });
  } catch (err) {
    console.error("[insurerCover] upload not recorded:", err.message);
    return null;
  }
}

module.exports = {
  DEFAULT_COVERED_SERVICES,
  MAX_IMPORT_ROWS,
  REASONS,
  TOW_JOB_TYPES,
  checkPlate,
  checkVehicleId,
  cleanVehicleRow,
  coverForNewJob,
  coverNote,
  coverProblem,
  describeCover,
  endOfDay,
  findForInsurer,
  importVehicles,
  isTow,
  nextCaseNumber,
  normalizePlate,
  parseDate,
  recordTowPartnerCost,
  usageOf,
  waitingOf,
};
