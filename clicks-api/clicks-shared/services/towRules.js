/**
 * Where an insurer's towed car goes (22 Dec 2026).
 *
 * A car towed to a storage yard and then towed again to the garage costs a
 * second tow and days of hire car. So an insurer keeps a list of garages
 * (models/DealerBranch.js, type "garage": brand workshops, approved garages,
 * a salvage yard) and a short ordered list of tow rules (Insurer.towRules),
 * and the destination is decided when the case opens, before the truck
 * leaves:
 *
 *   - Only a tow has a destination: job types Towing and Accident.
 *   - The rules are read in order. A rule fits when the car's age, brand,
 *     plan and the job type all fit it; an empty condition fits anything.
 *     The first rule that fits AND has an active garage of its kind serving
 *     the car's brand decides: the nearest such garage.
 *   - No rule fits, or the one that fits has no garage of its kind for the
 *     brand: the nearest approved garage, if there is one.
 *   - With no place for the car, a choice among several garages of the
 *     right kind is left to dispatch (no guess, and no other kind instead);
 *     a single garage is still the choice.
 *   - Changing the place later needs a reason (the driver's own choice is its
 *     reason), is kept on the case and shown to the insurer. Not once the
 *     garage has received the car, nor on a cancelled case.
 *
 * A dealership's tows go to its own service centres (services/dealerCover.js);
 * the change of place below serves both.
 */
const mongoose = require("mongoose");

const DESTINATION_JOB_TYPES = ["Towing", "Accident"];
const KIND_WORDS = { agency: "Brand workshop", approved: "Approved garage", salvage: "Salvage yard" };

const dealer = () => require("./dealerCover");
const validId = (id) => mongoose.isValidObjectId(id);
const lower = (v) => String(v || "").trim().toLowerCase();
const text = (v, max) => String(v == null ? "" : v).trim().slice(0, max);

class TowRuleError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function appliesTo(jobType) {
  return DESTINATION_JOB_TYPES.includes(String(jobType || ""));
}

/** The car's age in whole years from its model year; null when the year is not known. */
function carAge(vehicle, at = new Date()) {
  const year = Number(vehicle && (vehicle.vehicleYear || vehicle.year));
  if (!Number.isInteger(year) || year < 1950) return null;
  return Math.max(0, at.getUTCFullYear() - year);
}

/** Does this rule fit the car and the job? */
function ruleFits(rule, { age, brand, planId, jobType }) {
  if (!rule || rule.isActive === false) return false;
  if (rule.minCarAge != null || rule.maxCarAge != null) {
    if (age == null) return false;
    if (rule.minCarAge != null && age < Number(rule.minCarAge)) return false;
    if (rule.maxCarAge != null && age > Number(rule.maxCarAge)) return false;
  }
  const brands = (rule.brands || []).map(lower).filter(Boolean);
  if (brands.length && !brands.includes(lower(brand))) return false;
  const plans = (rule.plan_ids || []).map(String);
  if (plans.length && !plans.includes(String(planId || ""))) return false;
  const types = (rule.jobTypes || []).map(String);
  if (types.length && !types.includes(String(jobType || ""))) return false;
  return true;
}

function shownGarage(branch, distance) {
  return {
    ...dealer().shownBranch(branch, distance),
    kind: branch.garageKind || "",
    kind_text: KIND_WORDS[branch.garageKind] || "",
  };
}

/** The insurer's active garages, nearest to `point` first (no pin last); only those of `kind` when given. */
async function garagesFor(insurerId, { kind, brand, point } = {}) {
  const DealerBranch = require("../models/DealerBranch");
  const filter = { insurer_id: insurerId, type: "garage", isActive: true };
  if (kind) filter.garageKind = kind;
  const rows = await DealerBranch.find(filter).sort({ name: 1 }).lean();
  const serves = (b) =>
    !(b.brands || []).length || !lower(brand) || (b.brands || []).some((x) => lower(x) === lower(brand));
  const d = dealer();
  return rows
    .filter(serves)
    .map((b) => {
      const at = pointOf(b);
      return { b, distance: point && at ? d.distanceKm(point, at) : null };
    })
    .sort((a, b) => (a.distance == null ? 1 : 0) - (b.distance == null ? 1 : 0) || (a.distance ?? 0) - (b.distance ?? 0))
    .map(({ b, distance }) => shownGarage(b, distance));
}

function pointOf(branch) {
  const lat = Number(branch?.location?.lat);
  const lng = Number(branch?.location?.lng);
  if (branch?.location?.lat == null || branch?.location?.lng == null) return null;
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) return null;
  return { lat, lng };
}

/** The first of a list sorted nearest first, when the choice is not a guess. */
function nearestOf(list, point) {
  if (!list.length) return null;
  if (!point && list.length > 1) return null;
  return list[0];
}

/**
 * The destination the rules give, or null.
 * @returns {Promise<null | { garage: object, rule: { id, name } | null, chosen_by: "rule" | "nearest" }>}
 */
async function pickDestination({ insurer, vehicle = {}, planId = null, jobType, point = null, at = new Date() }) {
  if (!insurer || !appliesTo(jobType)) return null;
  const brand = vehicle.vehicleMake || "";
  const facts = { age: carAge(vehicle, at), brand, planId: planId || vehicle.plan_id || null, jobType };
  for (const rule of insurer.towRules || []) {
    if (!ruleFits(rule, facts)) continue;
    const list = await garagesFor(insurer._id, { kind: rule.sendTo, brand, point });
    if (!list.length) continue;
    const garage = nearestOf(list, point);
    return garage ? { garage, rule: { id: String(rule._id || ""), name: rule.name || "" }, chosen_by: "rule" } : null;
  }
  const garage = nearestOf(await garagesFor(insurer._id, { kind: "approved", brand, point }), point);
  return garage ? { garage, rule: null, chosen_by: "nearest" } : null;
}

function stampOf(garage, { rule = null, chosen_by = "" } = {}) {
  return {
    branch_id: garage.id,
    name: garage.name,
    address: garage.address || "",
    location: garage.location || { lat: null, lng: null },
    distance_km: garage.distance_km ?? null,
    kind: garage.kind || "",
    chosen_by,
    rule: rule ? { id: rule.id || "", name: rule.name || "" } : { id: "", name: "" },
  };
}

/**
 * What a new tow of an insurer's car adds to its cover stamp
 * (services/insurerCover.js coverForNewJob): the garage dispatch chose,
 * else the one the rules give. Never throws.
 */
async function addToNewInsurerJob(stamp, { body = {}, cover: found, asked = {}, at = new Date() } = {}) {
  try {
    if (!found?.vehicle?.id || !appliesTo(body.jobType)) return stamp;
    const Insurer = require("../models/Insurer");
    const insurer = await Insurer.findById(found.insurer.id).select("towRules").lean();
    if (!insurer) return stamp;
    const point = dealer().pointOfJobBody(body);
    const chosenId = asked.tow_destination_branch_id || body.tow_destination_branch_id;
    if (chosenId && validId(chosenId)) {
      const list = await garagesFor(insurer._id, { point });
      const garage = list.find((g) => g.id === String(chosenId));
      if (garage) {
        stamp.towDestination = stampOf(garage, { chosen_by: "office" });
        return stamp;
      }
    }
    const vehicle = {
      vehicleMake: found.vehicle.vehicleMake || body.vehicleMake || "",
      vehicleYear: found.vehicle.vehicleYear || null,
    };
    const picked = await pickDestination({ insurer, vehicle, planId: found.plan?.id || null, jobType: body.jobType, point, at });
    if (picked) stamp.towDestination = stampOf(picked.garage, picked);
  } catch (err) {
    console.error("[towRules] destination not set:", err.message);
  }
  return stamp;
}

/** For the office cover check: the garages a tow of this car may go to, and the one the rules give. */
async function addGarageChoices(found, { lat, lng, location, jobType } = {}) {
  if (!found?.found || found.insurer?.kind === "dealer") return found;
  const Insurer = require("../models/Insurer");
  const insurer = await Insurer.findById(found.insurer.id).select("towRules").lean();
  if (!insurer) return found;
  const point = dealer().pointOfJobBody({ lat, lng, location });
  const list = await garagesFor(insurer._id, { brand: found.vehicle?.vehicleMake, point });
  if (!list.length) return found;
  const picked = await pickDestination({
    insurer,
    vehicle: { vehicleMake: found.vehicle?.vehicleMake, vehicleYear: found.vehicle?.vehicleYear },
    planId: found.plan?.id || null,
    jobType: appliesTo(jobType) ? jobType : "Towing",
    point,
  });
  found.tow_choices = list;
  found.tow_destination = picked ? { ...picked.garage, rule: picked.rule, chosen_by: picked.chosen_by } : null;
  found.tow_applies = appliesTo(jobType);
  return found;
}

/**
 * Move a case's tow to another of the account's garages (or, for a
 * dealership, service centres). `by` is "office", "insurer" or "driver".
 * Answers the new destination.
 */
async function changeDestination(jobId, { branchId, reason, by, byName = "", now = new Date() }) {
  const Job = require("../models/Job");
  const Insurer = require("../models/Insurer");
  const DealerBranch = require("../models/DealerBranch");
  if (!validId(jobId)) throw new TowRuleError(404, "NOT_FOUND", "That case was not found");
  const job = await Job.findById(jobId).select("insurer job_status locationCoordinates location").lean();
  if (!job || !job.insurer?.insurer_id) throw new TowRuleError(404, "NOT_FOUND", "That case was not found");
  if (job.job_status === "cancelled") throw new TowRuleError(409, "CANCELLED", "This case was cancelled");
  const tow = job.insurer.towDestination || null;
  if (tow && tow.received_at) throw new TowRuleError(409, "RECEIVED", "The car has already been received there");
  const insurer = await Insurer.findById(job.insurer.insurer_id).select("kind").lean();
  const type = insurer && insurer.kind === "dealer" ? "service_centre" : "garage";
  if (!validId(branchId)) throw new TowRuleError(400, "BAD_PLACE", "Choose one of the places on the list");
  const branch = await DealerBranch.findOne({ _id: branchId, insurer_id: job.insurer.insurer_id, type, isActive: true }).lean();
  if (!branch) throw new TowRuleError(400, "BAD_PLACE", "Choose one of the places on the list");
  if (tow && String(tow.branch_id) === String(branch._id)) throw new TowRuleError(409, "SAME", "The car already goes there");
  const why = by === "driver" ? "Chosen by the driver" : text(reason, 300);
  if (!why) throw new TowRuleError(400, "NO_REASON", "Say why the car goes somewhere else");

  const c = job.locationCoordinates?.coordinates;
  const carAt = Array.isArray(c) && c.length >= 2 ? { lat: Number(c[1]), lng: Number(c[0]) } : null;
  const at = pointOf(branch);
  const distance = carAt && at ? dealer().distanceKm(carAt, at) : null;
  const shown = type === "garage" ? shownGarage(branch, distance) : dealer().shownBranch(branch, distance);
  const next = {
    ...(tow || {}),
    branch_id: branch._id,
    name: branch.name,
    address: branch.address || "",
    location: shown.location || { lat: null, lng: null },
    distance_km: shown.distance_km ?? null,
    kind: type === "garage" ? branch.garageKind || "" : "",
    chosen_by: by === "driver" ? "driver" : by === "insurer" ? "insurer" : "office",
    rule: { id: "", name: "" },
    changes: [
      ...((tow && tow.changes) || []),
      { from_name: tow ? tow.name || "" : "", to_name: branch.name, reason: why, by, by_name: text(byName, 120), at: now },
    ],
  };
  // Only lands if nobody received the car or moved it a moment ago.
  const guard = { _id: job._id, job_status: { $ne: "cancelled" } };
  if (tow) {
    guard["insurer.towDestination.branch_id"] = tow.branch_id;
    guard["insurer.towDestination.received_at"] = null;
  }
  const done = await Job.updateOne(guard, { $set: { "insurer.towDestination": next } });
  if (done.modifiedCount !== 1) throw new TowRuleError(409, "CHANGED", "The case changed a moment ago. Open it again.");
  return { job, destination: next };
}

/** A case's destination as the portal shows it. */
function shownDestination(tow) {
  if (!tow || !tow.branch_id) return null;
  return {
    id: String(tow.branch_id),
    name: tow.name || "",
    address: tow.address || "",
    location: tow.location && tow.location.lat != null ? { lat: tow.location.lat, lng: tow.location.lng } : null,
    distance_km: tow.distance_km ?? null,
    kind: tow.kind || "",
    kind_text: KIND_WORDS[tow.kind] || "",
    chosen_by: tow.chosen_by || "",
    rule: tow.rule && tow.rule.name ? { id: tow.rule.id || "", name: tow.rule.name } : null,
    changes: (tow.changes || []).map((ch) => ({
      from: ch.from_name || "",
      to: ch.to_name || "",
      reason: ch.reason || "",
      by: ch.by || "",
      at: ch.at || null,
    })),
    received_at: tow.received_at || null,
  };
}

/** One tow rule cleaned from what the portal sends, or a refusal. */
function cleanRule(body, planIds = []) {
  const b = body || {};
  const name = text(b.name, 120);
  if (!name) throw new TowRuleError(400, "MISSING", "Give the rule a name");
  if (!["agency", "approved", "salvage"].includes(b.sendTo)) {
    throw new TowRuleError(400, "BAD_SEND_TO", "Choose where the car goes");
  }
  const age = (v, label) => {
    if (v === undefined || v === null || v === "") return null;
    const n = Number(v);
    if (!Number.isInteger(n) || n < 0 || n > 60) throw new TowRuleError(400, "BAD_AGE", `${label} must be a whole number of years`);
    return n;
  };
  const minCarAge = age(b.minCarAge, "The youngest age");
  const maxCarAge = age(b.maxCarAge, "The oldest age");
  if (minCarAge != null && maxCarAge != null && minCarAge > maxCarAge) {
    throw new TowRuleError(400, "BAD_AGE", "The youngest age is above the oldest");
  }
  const list = (v) => (Array.isArray(v) ? v : String(v || "").split(","));
  const brands = [...new Set(list(b.brands).map((x) => text(x, 60)).filter(Boolean))].slice(0, 40);
  const { ALL_JOB_TYPES } = require("../constants/jobTypes");
  const jobTypes = [...new Set(list(b.jobTypes).map((x) => text(x, 40)).filter(Boolean))];
  if (jobTypes.some((t) => !ALL_JOB_TYPES.includes(t))) throw new TowRuleError(400, "BAD_JOB_TYPE", "Choose job types from the list");
  const allowedPlans = new Set(planIds.map(String));
  const plans = [...new Set(list(b.plan_ids).map((x) => text(x, 40)).filter(Boolean))];
  if (plans.some((p) => !allowedPlans.has(p))) throw new TowRuleError(400, "BAD_PLAN", "Choose plans from the list");
  return {
    name,
    minCarAge,
    maxCarAge,
    brands,
    plan_ids: plans,
    jobTypes,
    sendTo: b.sendTo,
    isActive: b.isActive === undefined ? true : Boolean(b.isActive),
  };
}

function shownRule(rule) {
  return {
    id: String(rule._id),
    name: rule.name,
    minCarAge: rule.minCarAge ?? null,
    maxCarAge: rule.maxCarAge ?? null,
    brands: rule.brands || [],
    plan_ids: (rule.plan_ids || []).map(String),
    jobTypes: rule.jobTypes || [],
    sendTo: rule.sendTo,
    sendTo_text: KIND_WORDS[rule.sendTo] || "",
    isActive: rule.isActive !== false,
  };
}

module.exports = {
  DESTINATION_JOB_TYPES,
  KIND_WORDS,
  TowRuleError,
  addGarageChoices,
  addToNewInsurerJob,
  appliesTo,
  carAge,
  changeDestination,
  cleanRule,
  garagesFor,
  pickDestination,
  ruleFits,
  shownDestination,
  shownGarage,
  shownRule,
  stampOf,
};
