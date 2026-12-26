/**
 * A dealership's cover plans and branches, set by Sanad's staff on the admin
 * site (15 Dec 2026). Full admins only (routes/insurers.js).
 *
 *   GET    /api/insurers/:id/plans              PATCH /api/insurers/:id/plans/:planId
 *   POST   /api/insurers/:id/plans              DELETE /api/insurers/:id/plans/:planId
 *   GET    /api/insurers/:id/branches           PATCH /api/insurers/:id/branches/:branchId
 *   POST   /api/insurers/:id/branches           DELETE /api/insurers/:id/branches/:branchId
 *
 * A plan or branch that cars (or logins) use is not deleted: switch it off
 * instead. Only accounts of kind "dealer" have branches; an insurer has
 * plans too (Silver, Gold: its upload names a car's plan), and keeps its
 * garages on its own portal (controllers/insurerGaragesController.js).
 */
const mongoose = require("mongoose");
const { Insurer, CoverPlan, DealerBranch, CoveredVehicle, InsurerUser } = require("../../../clicks-shared/models");
const { ALL_JOB_TYPES } = require("../../../clicks-shared/constants/jobTypes");
const { str, num } = require("../../../clicks-shared/utils/coerce");
const { recordAudit } = require("../utils/auditLog");
const dealer = require("../../../clicks-shared/services/dealerCover");
const { handler, refuse } = require("./insurerPortalController");

const validId = (id) => mongoose.isValidObjectId(id);

async function ownDealer(req, { anyKind = false } = {}) {
  const id = str(req.params.id, { maxLength: 40 });
  if (!validId(id)) throw refuse(404, "NOT_FOUND", "That dealership was not found");
  // Only this market's accounts are found (the request is in its market).
  const insurer = await Insurer.findById(id).lean();
  if (!insurer) throw refuse(404, "NOT_FOUND", "That dealership was not found");
  if (!anyKind && insurer.kind !== "dealer") throw refuse(400, "NOT_DEALER", "Branches are for dealerships only");
  return insurer;
}

/** Plans are for insurers and dealerships alike. */
const ownAccount = (req) => ownDealer(req, { anyKind: true });

function brandsOf(value) {
  if (value === undefined) return undefined;
  const list = Array.isArray(value) ? value : String(value || "").split(",");
  return [...new Set(list.map((b) => str(b, { maxLength: 60 }).trim()).filter(Boolean))].slice(0, 50);
}

const isOn = (v) => v === true || v === "true" || v === 1 || v === "1";

function limitOf(body, key) {
  if (body[key] === undefined) return undefined;
  if (body[key] === null || body[key] === "") return null;
  const n = num(body[key], { min: 0, max: 1000, integer: true });
  if (n == null) throw refuse(400, "BAD_NUMBER", "A limit is a whole number, or empty for no limit");
  return n;
}

// ---------------------------------------------------------------- plans

function planFields(body, { creating } = {}) {
  const out = {};
  if (creating || body.name !== undefined) {
    const name = str(body.name, { maxLength: 120 }).trim();
    if (!name) throw refuse(400, "MISSING", "The plan needs a name");
    out.name = name;
  }
  const brands = brandsOf(body.brands);
  if (brands !== undefined) out.brands = brands;
  if (creating || body.months !== undefined) {
    const months = num(body.months, { min: 1, max: 120, integer: true });
    if (months == null) throw refuse(400, "BAD_MONTHS", "Months of cover is a whole number from 1 to 120");
    out.months = months;
  }
  if (body.coveredServices !== undefined) {
    if (!Array.isArray(body.coveredServices)) throw refuse(400, "BAD_SERVICES", "Choose the services from the list");
    const picked = [...new Set(body.coveredServices.map((s) => str(s, { maxLength: 60 })))];
    if (picked.some((s) => !ALL_JOB_TYPES.includes(s))) throw refuse(400, "BAD_SERVICES", "Choose the services from the list");
    out.coveredServices = picked;
  }
  for (const key of ["visitLimit", "towLimit"]) {
    const v = limitOf(body, key);
    if (v !== undefined) out[key] = v;
  }
  if (body.partsIncluded !== undefined) out.partsIncluded = isOn(body.partsIncluded);
  if (body.pricePerCar !== undefined) {
    const n = num(body.pricePerCar === "" || body.pricePerCar === null ? 0 : body.pricePerCar, { min: 0, max: 1000000 });
    if (n == null) throw refuse(400, "BAD_NUMBER", "The price per car is a number, 0 or more");
    out.pricePerCar = n;
  }
  if (body.waitingDays !== undefined) {
    if (body.waitingDays === null || body.waitingDays === "") out.waitingDays = null;
    else {
      const n = num(body.waitingDays, { min: 0, max: 365, integer: true });
      if (n == null) throw refuse(400, "BAD_NUMBER", "The waiting period is in whole days, or empty for the account's own");
      out.waitingDays = n;
    }
  }
  if (body.isActive !== undefined) out.isActive = isOn(body.isActive);
  if (out.visitLimit != null && out.towLimit != null && out.towLimit > out.visitLimit) {
    throw refuse(400, "BAD_NUMBER", "Tows cannot be more than the visits they are part of");
  }
  return out;
}

async function planCounts(insurerId, plans) {
  if (!plans.length) return new Map();
  const counts = await CoveredVehicle.aggregate([
    { $match: { insurer_id: insurerId, plan_id: { $in: plans.map((p) => p._id) } } },
    { $group: { _id: "$plan_id", n: { $sum: 1 } } },
  ]);
  return new Map(counts.map((c) => [String(c._id), c.n]));
}

const shownPlan = (plan, cars = 0) => ({ ...dealer.shownPlan(plan), cars, createdAt: plan.createdAt, updatedAt: plan.updatedAt });

const listPlans = handler(async (req, res) => {
  const insurer = await ownAccount(req);
  const plans = await CoverPlan.find({ insurer_id: insurer._id }).sort({ isActive: -1, name: 1 }).lean();
  const counts = await planCounts(insurer._id, plans);
  res.json({ plans: plans.map((p) => shownPlan(p, counts.get(String(p._id)) || 0)), job_types: ALL_JOB_TYPES });
});

const createPlan = handler(async (req, res) => {
  const insurer = await ownAccount(req);
  const fields = planFields(req.body || {}, { creating: true });
  if (!fields.coveredServices) fields.coveredServices = insurer.coveredServices || [];
  const plan = await CoverPlan.create({ ...fields, insurer_id: insurer._id, countryCode: insurer.countryCode || "QA" });
  await recordAudit({ req, action: "dealer.plan.created", entityType: "CoverPlan", entityId: plan._id, changes: { name: plan.name, insurer: String(insurer._id) } });
  res.status(201).json({ plan: shownPlan(plan.toObject()) });
});

async function ownPlan(req, insurer) {
  const id = str(req.params.planId, { maxLength: 40 });
  if (!validId(id)) throw refuse(404, "NOT_FOUND", "That plan was not found");
  const plan = await CoverPlan.findOne({ _id: id, insurer_id: insurer._id });
  if (!plan) throw refuse(404, "NOT_FOUND", "That plan was not found");
  return plan;
}

const updatePlan = handler(async (req, res) => {
  const insurer = await ownAccount(req);
  const plan = await ownPlan(req, insurer);
  const fields = planFields(req.body || {});
  const visits = fields.visitLimit !== undefined ? fields.visitLimit : plan.visitLimit;
  const tows = fields.towLimit !== undefined ? fields.towLimit : plan.towLimit;
  if (visits != null && tows != null && tows > visits) throw refuse(400, "BAD_NUMBER", "Tows cannot be more than the visits they are part of");
  Object.assign(plan, fields);
  await plan.save();
  await recordAudit({ req, action: "dealer.plan.updated", entityType: "CoverPlan", entityId: plan._id, changes: fields });
  const counts = await planCounts(insurer._id, [plan]);
  res.json({ plan: shownPlan(plan.toObject(), counts.get(String(plan._id)) || 0) });
});

const deletePlan = handler(async (req, res) => {
  const insurer = await ownAccount(req);
  const plan = await ownPlan(req, insurer);
  const cars = await CoveredVehicle.countDocuments({ insurer_id: insurer._id, plan_id: plan._id });
  if (cars) throw refuse(409, "IN_USE", `${cars} ${cars === 1 ? "car is" : "cars are"} on this plan. Switch it off instead.`);
  await CoverPlan.deleteOne({ _id: plan._id });
  await recordAudit({ req, action: "dealer.plan.deleted", entityType: "CoverPlan", entityId: plan._id, changes: { name: plan.name } });
  res.json({ deleted: true });
});

// ---------------------------------------------------------------- branches

const BRANCH_TYPES = ["showroom", "service_centre"];

function branchFields(body, { creating } = {}) {
  const out = {};
  if (creating || body.type !== undefined) {
    const type = str(body.type, { maxLength: 20 });
    if (!BRANCH_TYPES.includes(type)) throw refuse(400, "BAD_TYPE", "Choose a showroom or a service centre");
    out.type = type;
  }
  if (creating || body.name !== undefined) {
    const name = str(body.name, { maxLength: 160 }).trim();
    if (!name) throw refuse(400, "MISSING", "The branch needs a name");
    out.name = name;
  }
  if (body.address !== undefined) out.address = str(body.address, { maxLength: 400 }).trim();
  const point = body.location && typeof body.location === "object" ? body.location : body;
  if (point.lat !== undefined || point.lng !== undefined) {
    const empty = (v) => v === null || v === "" || v === undefined;
    if (empty(point.lat) && empty(point.lng)) {
      out.location = { lat: null, lng: null };
    } else {
      const lat = num(point.lat, { min: -90, max: 90 });
      const lng = num(point.lng, { min: -180, max: 180 });
      if (lat == null || lng == null) throw refuse(400, "BAD_PLACE", "Give the branch's latitude and longitude, or leave both empty");
      out.location = { lat, lng };
    }
  }
  const brands = brandsOf(body.brands);
  if (brands !== undefined) out.brands = brands;
  if (body.hours !== undefined) out.hours = str(body.hours, { maxLength: 200 }).trim();
  if (body.phone !== undefined) out.phone = str(body.phone, { maxLength: 40 }).trim();
  if (body.isActive !== undefined) out.isActive = isOn(body.isActive);
  return out;
}

async function branchCounts(insurerId, branches) {
  if (!branches.length) return { cars: new Map(), logins: new Map() };
  const ids = branches.map((b) => b._id);
  const [cars, logins] = await Promise.all([
    CoveredVehicle.aggregate([{ $match: { insurer_id: insurerId, branch_id: { $in: ids } } }, { $group: { _id: "$branch_id", n: { $sum: 1 } } }]),
    InsurerUser.aggregate([{ $match: { insurer_id: insurerId, branch_id: { $in: ids } } }, { $group: { _id: "$branch_id", n: { $sum: 1 } } }]),
  ]);
  const map = (rows) => new Map(rows.map((r) => [String(r._id), r.n]));
  return { cars: map(cars), logins: map(logins) };
}

const shownBranch = (branch, counts) => ({
  ...dealer.shownBranch(branch),
  cars: counts ? counts.cars.get(String(branch._id)) || 0 : 0,
  logins: counts ? counts.logins.get(String(branch._id)) || 0 : 0,
});

const listBranches = handler(async (req, res) => {
  const insurer = await ownDealer(req);
  const branches = await DealerBranch.find({ insurer_id: insurer._id }).sort({ type: 1, isActive: -1, name: 1 }).lean();
  const counts = await branchCounts(insurer._id, branches);
  res.json({ branches: branches.map((b) => shownBranch(b, counts)) });
});

const createBranch = handler(async (req, res) => {
  const insurer = await ownDealer(req);
  const fields = branchFields(req.body || {}, { creating: true });
  const branch = await DealerBranch.create({ ...fields, insurer_id: insurer._id, countryCode: insurer.countryCode || "QA" });
  await recordAudit({ req, action: "dealer.branch.created", entityType: "DealerBranch", entityId: branch._id, changes: { name: branch.name, type: branch.type } });
  res.status(201).json({ branch: shownBranch(branch.toObject()) });
});

async function ownBranch(req, insurer) {
  const id = str(req.params.branchId, { maxLength: 40 });
  if (!validId(id)) throw refuse(404, "NOT_FOUND", "That branch was not found");
  const branch = await DealerBranch.findOne({ _id: id, insurer_id: insurer._id });
  if (!branch) throw refuse(404, "NOT_FOUND", "That branch was not found");
  return branch;
}

const updateBranch = handler(async (req, res) => {
  const insurer = await ownDealer(req);
  const branch = await ownBranch(req, insurer);
  const fields = branchFields(req.body || {});
  Object.assign(branch, fields);
  await branch.save();
  await recordAudit({ req, action: "dealer.branch.updated", entityType: "DealerBranch", entityId: branch._id, changes: fields });
  const counts = await branchCounts(insurer._id, [branch]);
  res.json({ branch: shownBranch(branch.toObject(), counts) });
});

const deleteBranch = handler(async (req, res) => {
  const insurer = await ownDealer(req);
  const branch = await ownBranch(req, insurer);
  const [cars, logins] = await Promise.all([
    CoveredVehicle.countDocuments({ insurer_id: insurer._id, branch_id: branch._id }),
    InsurerUser.countDocuments({ insurer_id: insurer._id, branch_id: branch._id }),
  ]);
  if (cars || logins) throw refuse(409, "IN_USE", "Cars or logins belong to this branch. Switch it off instead.");
  await DealerBranch.deleteOne({ _id: branch._id });
  await recordAudit({ req, action: "dealer.branch.deleted", entityType: "DealerBranch", entityId: branch._id, changes: { name: branch.name } });
  res.json({ deleted: true });
});

module.exports = {
  listPlans,
  createPlan,
  updatePlan,
  deletePlan,
  listBranches,
  createBranch,
  updateBranch,
  deleteBranch,
};
