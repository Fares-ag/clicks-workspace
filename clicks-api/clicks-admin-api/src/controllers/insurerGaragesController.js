/**
 * An insurer's garages and tow rules (22 Dec 2026), its covered-car upload
 * history, and moving one of its cases to another garage.
 *
 * The garages are the places its towed cars go: brand workshops, approved
 * garages and a salvage yard. The tow rules (Insurer.towRules) say which
 * kind a car goes to; services/towRules.js applies them when a case opens.
 * The account owner keeps both; everyone who sees cars reads them.
 * Every change is in the account's activity history.
 */
const mongoose = require("mongoose");
const { CoverPlan, CoverUpload, DealerBranch, Insurer, Job } = require("../../../clicks-shared/models");
const { str, num } = require("../../../clicks-shared/utils/coerce");
const { recordInsurerActivity } = require("../../../clicks-shared/services/insurerActivity");
const towRules = require("../../../clicks-shared/services/towRules");
const { JOB_TYPES } = require("../../../clicks-shared/constants/jobTypes");
const { handler, refuse } = require("./insurerPortalController");
const { can } = require("../../../clicks-shared/services/insurerRights");

const validId = (id) => mongoose.isValidObjectId(id);
const MAX_RULES = 30;

/** A dealership's places are its branches (controllers/dealerPortalController.js). */
function insurerOnly(req) {
  if (req.insurer && req.insurer.kind === "dealer") throw refuse(404, "NOT_INSURER", "Dealerships keep branches instead");
}

function rethrow(err) {
  if (err instanceof towRules.TowRuleError) throw refuse(err.status, err.code, err.message);
  throw err;
}

function brandsOf(value) {
  const list = Array.isArray(value) ? value : String(value || "").split(",");
  return [...new Set(list.map((b) => str(b, { maxLength: 60 }).trim()).filter(Boolean))].slice(0, 40);
}

function garageFields(body, { creating } = {}) {
  const out = {};
  if (creating || body.kind !== undefined) {
    if (!towRules.KIND_WORDS[body.kind]) throw refuse(400, "BAD_KIND", "Choose brand workshop, approved garage or salvage yard");
    out.garageKind = body.kind;
  }
  if (creating || body.name !== undefined) {
    const name = str(body.name, { maxLength: 160 }).trim();
    if (!name) throw refuse(400, "MISSING", "The garage needs a name");
    out.name = name;
  }
  if (body.address !== undefined) out.address = str(body.address, { maxLength: 400 }).trim();
  if (body.hours !== undefined) out.hours = str(body.hours, { maxLength: 200 }).trim();
  if (body.phone !== undefined) out.phone = str(body.phone, { maxLength: 40 }).trim();
  if (body.brands !== undefined) out.brands = brandsOf(body.brands);
  if (body.isActive !== undefined) out.isActive = Boolean(body.isActive);
  if (body.lat !== undefined || body.lng !== undefined) {
    const empty = (v) => v === null || v === "";
    if (empty(body.lat) && empty(body.lng)) {
      out.location = { lat: null, lng: null };
    } else {
      const lat = num(body.lat, { min: -90, max: 90 });
      const lng = num(body.lng, { min: -180, max: 180 });
      if (lat == null || lng == null) throw refuse(400, "BAD_PLACE", "Mark the garage on the map, or leave its place empty");
      out.location = { lat, lng };
    }
  }
  return out;
}

/** GET /garages : the garages, the tow rules in order, and what a rule can name. */
const listGarages = handler(async (req, res) => {
  insurerOnly(req);
  const [garages, insurer, plans, sent] = await Promise.all([
    DealerBranch.find({ insurer_id: req.insurer._id, type: "garage" }).sort({ isActive: -1, garageKind: 1, name: 1 }).lean(),
    Insurer.findById(req.insurer._id).select("towRules").lean(),
    CoverPlan.find({ insurer_id: req.insurer._id }).select("name isActive").sort({ name: 1 }).lean(),
    // Cars towed to each garage in the last 30 days.
    Job.aggregate([
      {
        $match: {
          "insurer.insurer_id": req.insurer._id,
          "insurer.towDestination.branch_id": { $ne: null },
          job_status: { $ne: "cancelled" },
          createdAt: { $gte: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) },
        },
      },
      { $group: { _id: "$insurer.towDestination.branch_id", n: { $sum: 1 } } },
    ]),
  ]);
  const towed = new Map(sent.map((s) => [String(s._id), s.n]));
  res.json({
    garages: garages.map((g) => ({ ...towRules.shownGarage(g), towed_30_days: towed.get(String(g._id)) || 0 })),
    rules: ((insurer && insurer.towRules) || []).map(towRules.shownRule),
    plans: plans.map((p) => ({ id: String(p._id), name: p.name, isActive: p.isActive !== false })),
    job_types: JOB_TYPES,
    kinds: Object.entries(towRules.KIND_WORDS).map(([key, label]) => ({ key, label })),
    can_manage: can(req.insurerUser && req.insurerUser.role, "garages.manage"),
  });
});

/** POST /garages */
const addGarage = handler(async (req, res) => {
  insurerOnly(req);
  const fields = garageFields(req.body || {}, { creating: true });
  const garage = await DealerBranch.create({
    ...fields,
    type: "garage",
    insurer_id: req.insurer._id,
    countryCode: req.insurer.countryCode || "QA",
  });
  await recordInsurerActivity(req, {
    action: "garages.added",
    target: { kind: "garage", id: garage._id, name: garage.name },
    summary: `Added the ${towRules.KIND_WORDS[garage.garageKind].toLowerCase()} ${garage.name}`,
  });
  res.status(201).json({ garage: towRules.shownGarage(garage.toObject()) });
});

/** PATCH /garages/:id */
const changeGarage = handler(async (req, res) => {
  insurerOnly(req);
  const id = str(req.params.id, { maxLength: 40 });
  if (!validId(id)) throw refuse(404, "NOT_FOUND", "That garage was not found");
  const garage = await DealerBranch.findOne({ _id: id, insurer_id: req.insurer._id, type: "garage" });
  if (!garage) throw refuse(404, "NOT_FOUND", "That garage was not found");
  Object.assign(garage, garageFields(req.body || {}));
  await garage.save();
  await recordInsurerActivity(req, {
    action: "garages.changed",
    target: { kind: "garage", id: garage._id, name: garage.name },
    summary: `Changed the garage ${garage.name}${garage.isActive === false ? " (no longer used)" : ""}`,
  });
  res.json({ garage: towRules.shownGarage(garage.toObject()) });
});

/** PUT /tow-rules { rules: [...] } : the whole list, in the order they are checked. */
const saveRules = handler(async (req, res) => {
  insurerOnly(req);
  const given = req.body && Array.isArray(req.body.rules) ? req.body.rules : null;
  if (!given) throw refuse(400, "NO_RULES", "Send the list of rules");
  if (given.length > MAX_RULES) throw refuse(400, "TOO_MANY", `Keep at most ${MAX_RULES} rules`);
  const plans = await CoverPlan.find({ insurer_id: req.insurer._id }).select("_id").lean();
  let rules;
  try {
    rules = given.map((r) => towRules.cleanRule(r, plans.map((p) => p._id)));
  } catch (err) {
    rethrow(err);
  }
  const saved = await Insurer.findOneAndUpdate(
    { _id: req.insurer._id },
    { $set: { towRules: rules } },
    { new: true, select: "towRules" }
  ).lean();
  await recordInsurerActivity(req, {
    action: "garages.rules_saved",
    summary: `Saved the tow rules (${rules.length} ${rules.length === 1 ? "rule" : "rules"})`,
    details: { rules: rules.map((r) => `${r.name} -> ${towRules.KIND_WORDS[r.sendTo]}`) },
  });
  res.json({ rules: (saved.towRules || []).map(towRules.shownRule) });
});

/** GET /cars/uploads : the latest uploads of the covered-car list. */
const listUploads = handler(async (req, res) => {
  const rows = await CoverUpload.find({ insurer_id: req.insurer._id }).sort({ createdAt: -1 }).limit(30).lean();
  res.json({
    uploads: rows.map((u) => ({
      id: String(u._id),
      at: u.createdAt,
      via: u.via,
      by: u.by_name || "",
      fileName: u.fileName || "",
      rows: u.rows,
      added: u.added,
      updated: u.updated,
      rejected: u.rejected,
      rejectedRows: u.rejectedRows || [],
    })),
  });
});

/** GET /cases/:id/destinations : the places the case's tow may be moved to. */
const caseDestinations = handler(async (req, res) => {
  const id = str(req.params.id, { maxLength: 40 });
  if (!validId(id)) throw refuse(404, "NOT_FOUND", "That case was not found");
  const job = await Job.findOne({ _id: id, "insurer.insurer_id": req.insurer._id })
    .select("insurer vehicleMake locationCoordinates job_status")
    .lean();
  if (!job) throw refuse(404, "NOT_FOUND", "That case was not found");
  const c = job.locationCoordinates?.coordinates;
  const point = Array.isArray(c) && c.length >= 2 ? { lat: Number(c[1]), lng: Number(c[0]) } : null;
  const dealerCover = require("../../../clicks-shared/services/dealerCover");
  const places =
    req.insurer.kind === "dealer"
      ? await dealerCover.serviceCentresFor(req.insurer._id, "", point)
      : await towRules.garagesFor(req.insurer._id, { point });
  res.json({
    current: towRules.shownDestination(job.insurer?.towDestination),
    places,
  });
});

/** POST /cases/:id/destination { branch_id, reason } : the car goes somewhere else. */
const moveCase = handler(async (req, res) => {
  const id = str(req.params.id, { maxLength: 40 });
  if (!validId(id)) throw refuse(404, "NOT_FOUND", "That case was not found");
  const own = await Job.findOne({ _id: id, "insurer.insurer_id": req.insurer._id }).select("insurer").lean();
  if (!own) throw refuse(404, "NOT_FOUND", "That case was not found");
  let moved;
  try {
    moved = await towRules.changeDestination(id, {
      branchId: str(req.body?.branch_id, { maxLength: 40 }),
      reason: str(req.body?.reason, { maxLength: 300 }),
      by: "insurer",
      byName: req.insurerUser.name,
    });
  } catch (err) {
    rethrow(err);
  }
  await recordInsurerActivity(req, {
    action: "cases.destination_changed",
    target: { kind: "case", id: own._id, name: own.insurer?.caseNumber || "" },
    summary: `Sent case ${own.insurer?.caseNumber || ""} to ${moved.destination.name}`.replace(/\s+/g, " ").trim(),
    details: { reason: moved.destination.changes.at(-1).reason },
  });
  res.json({ destination: towRules.shownDestination(moved.destination) });
});

module.exports = {
  listGarages,
  addGarage,
  changeGarage,
  saveRules,
  listUploads,
  caseDestinations,
  moveCase,
};
