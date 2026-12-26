/**
 * Insurers, managed from the admin portal (14 Dec 2026).
 *
 * A full admin adds an insurer, sets what its cover includes (services,
 * visits per car, the arrival promise, the rates its statement is priced
 * at), makes its portal logins and uploads its covered cars. Any signed-in
 * office user can check a plate's cover, which the Add New Job form does as
 * the plate is typed.
 *
 * Tow partners are here too: a vendor marked as a tow partner with a rate,
 * and the technician accounts of its drivers. A partner driver's completed
 * job records what the partner is owed (services/insurerCover.js).
 */
const mongoose = require("mongoose");
const { Insurer, InsurerUser, CoveredVehicle, Job, Lead, Vendor, Technician } = require("../../../clicks-shared/models");
const { ALL_JOB_TYPES } = require("../../../clicks-shared/constants/jobTypes");
const { str, num, normaliseEmail } = require("../../../clicks-shared/utils/coerce");
const { currentCountryCode } = require("../../../clicks-shared/utils/countryContext");
const { hashPassword } = require("../utils/authUtils");
const { recordAudit } = require("../utils/auditLog");
const cover = require("../../../clicks-shared/services/insurerCover");
const cases = require("../../../clicks-shared/services/insurerCases");
const portal = require("./insurerPortalController");
const logins = require("../services/insurerLogins");
const { recordInsurerActivity } = require("../../../clicks-shared/services/insurerActivity");

const { handler, refuse } = portal;
const MIN_PASSWORD = 10;
const validId = (id) => mongoose.isValidObjectId(id);
const DAY_MS = 24 * 60 * 60 * 1000;

function shown(insurer) {
  const o = insurer.toObject ? insurer.toObject() : insurer;
  return {
    id: String(o._id),
    name: o.name,
    phone: o.phone || "",
    email: o.email || "",
    isActive: o.isActive !== false,
    coveredServices: o.coveredServices || [],
    visitLimit: o.visitLimit == null ? null : Number(o.visitLimit),
    towLimit: o.towLimit == null ? null : Number(o.towLimit),
    contractStart: o.contractStart || null,
    contractEnd: o.contractEnd || null,
    responseTargetMinutes: Number(o.responseTargetMinutes) || 60,
    waitingDays: Number(o.waitingDays) || 0,
    feePerVisit: Number(o.feePerVisit) || 0,
    feePerTow: Number(o.feePerTow) || 0,
    feePerCarPerYear: Number(o.feePerCarPerYear) || 0,
    feePerCarMove: Number(o.feePerCarMove) || 0,
    hotline: o.hotline || "",
    showNameInApp: o.showNameInApp !== false,
    // Text the driver a tracking link (services/insurerTrackLinks.js).
    trackTextsEnabled: Boolean(o.trackTextsEnabled),
    twoStepRequired: Boolean(o.twoStepRequired),
    kind: o.kind === "dealer" ? "dealer" : "insurer",
    createdAt: o.createdAt,
  };
}

const shownUser = (u, insurer) => ({
  id: String(u._id),
  name: u.name,
  email: u.email,
  phone: u.phone || "",
  role: u.role,
  isActive: u.isActive !== false,
  lastLoginAt: u.lastLoginAt || null,
  // Role name, invited or active, two-step, paused (services/insurerLogins.js).
  ...(insurer ? logins.shownLogin(u, insurer) : {}),
});

/** A number that may be left empty ("no limit"); undefined when not sent. */
function limitOf(body, key, { max = 1000 } = {}) {
  if (body[key] === undefined) return undefined;
  if (body[key] === null || body[key] === "") return null;
  const n = num(body[key], { min: 0, max, integer: true });
  if (n == null) throw refuse(400, "BAD_NUMBER", "A limit is a whole number, or empty for no limit");
  return n;
}

function amountOf(body, key) {
  if (body[key] === undefined) return undefined;
  const n = num(body[key] === "" || body[key] === null ? 0 : body[key], { min: 0, max: 1000000 });
  if (n == null) throw refuse(400, "BAD_NUMBER", "A rate is a number, 0 or more");
  return n;
}

function dateOf(body, key) {
  if (body[key] === undefined) return undefined;
  if (body[key] === null || body[key] === "") return null;
  const d = cover.parseDate(body[key]);
  if (!d) throw refuse(400, "BAD_DATE", "Dates are written as 2026-12-31");
  return d;
}

/** The fields of a request that may be saved on an insurer. */
function termsFrom(body) {
  const out = {};
  if (body.name !== undefined) {
    const name = str(body.name, { maxLength: 200 }).trim();
    if (!name) throw refuse(400, "MISSING", "The insurer needs a name");
    out.name = name;
  }
  if (body.phone !== undefined) out.phone = str(body.phone, { maxLength: 40 }).trim();
  if (body.email !== undefined) out.email = str(body.email, { maxLength: 200 }).trim().toLowerCase();
  if (body.hotline !== undefined) out.hotline = str(body.hotline, { maxLength: 40 }).trim();
  if (body.showNameInApp !== undefined) out.showNameInApp = body.showNameInApp !== false && body.showNameInApp !== "false";
  if (body.trackTextsEnabled !== undefined) out.trackTextsEnabled = body.trackTextsEnabled === true || body.trackTextsEnabled === "true";
  if (body.isActive !== undefined) out.isActive = Boolean(body.isActive);
  if (body.coveredServices !== undefined) {
    if (!Array.isArray(body.coveredServices)) throw refuse(400, "BAD_SERVICES", "Choose the services from the list");
    const picked = [...new Set(body.coveredServices.map((s) => str(s, { maxLength: 60 })))];
    if (picked.some((s) => !ALL_JOB_TYPES.includes(s))) throw refuse(400, "BAD_SERVICES", "Choose the services from the list");
    out.coveredServices = picked;
  }
  for (const [key, value] of [
    ["visitLimit", limitOf(body, "visitLimit")],
    ["towLimit", limitOf(body, "towLimit")],
    ["contractStart", dateOf(body, "contractStart")],
    ["contractEnd", dateOf(body, "contractEnd")],
    ["feePerVisit", amountOf(body, "feePerVisit")],
    ["feePerTow", amountOf(body, "feePerTow")],
    ["feePerCarPerYear", amountOf(body, "feePerCarPerYear")],
    ["feePerCarMove", amountOf(body, "feePerCarMove")],
  ]) {
    if (value !== undefined) out[key] = value;
  }
  if (body.responseTargetMinutes !== undefined) {
    const n = num(body.responseTargetMinutes, { min: 5, max: 1440, integer: true });
    if (n == null) throw refuse(400, "BAD_NUMBER", "The arrival promise is in whole minutes, 5 or more");
    out.responseTargetMinutes = n;
  }
  if (body.waitingDays !== undefined) {
    const n = body.waitingDays === "" || body.waitingDays === null ? 0 : num(body.waitingDays, { min: 0, max: 365, integer: true });
    if (n == null) throw refuse(400, "BAD_NUMBER", "The waiting period is in whole days, from 0 to 365");
    out.waitingDays = n;
  }
  return out;
}

async function own(req) {
  const id = str(req.params.id, { maxLength: 40 });
  if (!validId(id)) throw refuse(404, "NOT_FOUND", "That insurer was not found");
  // Only this market's insurers are found (the request is in its market).
  const insurer = await Insurer.findById(id);
  if (!insurer) throw refuse(404, "NOT_FOUND", "That insurer was not found");
  return insurer;
}

async function carsOnCoverCount(insurerId, now = new Date()) {
  return CoveredVehicle.countDocuments({
    insurer_id: insurerId,
    status: "active",
    coverStart: { $lte: now },
    coverEnd: { $gte: new Date(now.getTime() - DAY_MS + 1) },
  });
}

/** GET / : every insurer of this market, with the numbers a list needs. */
const listInsurers = handler(async (_req, res) => {
  // ?kind=dealer: dealerships only; ?kind=insurer: insurers only (rows from before kinds count as insurers).
  const kindAsked = String(_req.query?.kind || "");
  const kindFilter = kindAsked === "dealer" ? { kind: "dealer" } : kindAsked === "insurer" ? { kind: { $ne: "dealer" } } : {};
  const insurers = await Insurer.find(kindFilter).sort({ name: 1 }).lean();
  const now = new Date();
  const rows = await Promise.all(
    insurers.map(async (insurer) => {
      const [cars, openJobs, openLeads, logins] = await Promise.all([
        carsOnCoverCount(insurer._id, now),
        Job.countDocuments({ "insurer.insurer_id": insurer._id, job_status: { $in: cases.OPEN_JOB_STATUSES } }),
        Lead.countDocuments({ "insurer.insurer_id": insurer._id, status: { $in: cases.OPEN_LEAD_STATUSES } }),
        InsurerUser.countDocuments({ insurer_id: insurer._id, isActive: true }),
      ]);
      return { ...shown(insurer), cars_on_cover: cars, open_cases: openJobs + openLeads, logins };
    })
  );
  res.json({ insurers: rows, job_types: ALL_JOB_TYPES, default_services: cover.DEFAULT_COVERED_SERVICES });
});

/** POST / */
const createInsurer = handler(async (req, res) => {
  const fields = termsFrom(req.body || {});
  if (!fields.name) throw refuse(400, "MISSING", "The insurer needs a name");
  if (fields.contractStart && fields.contractEnd && fields.contractEnd < fields.contractStart) {
    throw refuse(400, "BAD_DATE", "The contract ends before it starts");
  }
  const same = await Insurer.findOne({ name: new RegExp(`^${fields.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i") }).lean();
  if (same) throw refuse(409, "NAME_TAKEN", "An insurer with that name already exists");
  const insurer = await Insurer.create({
    coveredServices: cover.DEFAULT_COVERED_SERVICES,
    ...fields,
    // A car dealership is made the same way, with kind "dealer" (the admin site's Dealerships page).
    kind: req.body?.kind === "dealer" ? "dealer" : "insurer",
    countryCode: currentCountryCode() || "QA",
  });
  await recordAudit({ req, action: "insurer.created", entityType: "Insurer", entityId: insurer._id, changes: { name: insurer.name } });
  res.status(201).json({ insurer: shown(insurer) });
});

/**
 * GET /:id/driver-scores?quarter=2026-Q4 : what drivers of this account's
 * cars said. `report` is the quarter's totals, the only part that may be
 * given to the insurer; `answers` is for Sanad alone.
 */
const driverScores = handler(async (req, res) => {
  const insurer = await own(req);
  const scores = require("../../../clicks-shared/services/driverScores");
  const asked = str(req.query?.quarter, { maxLength: 10 }).trim();
  if (asked && !scores.cleanQuarter(asked)) throw refuse(400, "BAD_QUARTER", "A quarter is written as 2026-Q4");
  res.json(await scores.quarterOf(insurer, asked || null));
});

/** GET /:id : the insurer, its logins and its cars in numbers. */
const getInsurer = handler(async (req, res) => {
  const insurer = await own(req);
  const now = new Date();
  const [users, carsOnCover, carsTotal, lastCar] = await Promise.all([
    InsurerUser.find({ insurer_id: insurer._id }).sort({ createdAt: 1 }).lean(),
    carsOnCoverCount(insurer._id, now),
    CoveredVehicle.countDocuments({ insurer_id: insurer._id }),
    CoveredVehicle.findOne({ insurer_id: insurer._id }).sort({ updatedAt: -1 }).select("updatedAt added_by").lean(),
  ]);
  res.json({
    insurer: shown(insurer),
    users: users.map((u) => shownUser(u, insurer)),
    roles: logins.roleChoices(insurer),
    cars: {
      on_cover: carsOnCover,
      total: carsTotal,
      last_change_at: lastCar?.updatedAt || null,
      last_change_by: lastCar?.added_by || "",
    },
    job_types: ALL_JOB_TYPES,
  });
});

/** PATCH /:id */
const updateInsurer = handler(async (req, res) => {
  const insurer = await own(req);
  const fields = termsFrom(req.body || {});
  const start = fields.contractStart !== undefined ? fields.contractStart : insurer.contractStart;
  const end = fields.contractEnd !== undefined ? fields.contractEnd : insurer.contractEnd;
  if (start && end && end < start) throw refuse(400, "BAD_DATE", "The contract ends before it starts");
  const changes = {};
  for (const [key, value] of Object.entries(fields)) {
    const before = insurer[key];
    const same =
      Array.isArray(value) && Array.isArray(before)
        ? value.length === before.length && value.every((v) => before.includes(v))
        : String(before ?? "") === String(value ?? "") ||
          (before instanceof Date && value instanceof Date && before.getTime() === value.getTime());
    if (!same) changes[key] = value;
    insurer[key] = value;
  }
  await insurer.save();
  // Switching an insurer off ends its logins' sign-ins at once (the sign-in
  // check refuses an inactive insurer); nothing more to do here.
  if (Object.keys(changes).length) {
    await recordAudit({ req, action: "insurer.updated", entityType: "Insurer", entityId: insurer._id, changes });
    await recordInsurerActivity(req, { insurerId: insurer._id, action: "account.changed", details: { fields: Object.keys(changes) } });
  }
  res.json({ insurer: shown(insurer) });
});

// ---------------------------------------------------------------- logins

function checkPassword(password) {
  if (!password || password.length < MIN_PASSWORD) {
    throw refuse(400, "WEAK_PASSWORD", `A password needs at least ${MIN_PASSWORD} characters`);
  }
}

async function ownUser(req, insurer) {
  const id = str(req.params.userId, { maxLength: 40 });
  if (!validId(id)) throw refuse(404, "NOT_FOUND", "That login was not found");
  const user = await InsurerUser.findOne({ _id: id, insurer_id: insurer._id });
  if (!user) throw refuse(404, "NOT_FOUND", "That login was not found");
  return user;
}

/**
 * POST /:id/users { name, email, role?, password? }
 * With a password the login can sign in at once; without one it is invited
 * by email to choose its own (the link is in the answer when email is off).
 * Roles are those of the account's kind (services/insurerRights.js).
 */
const createUser = handler(async (req, res) => {
  const insurer = await own(req);
  const body = { role: "staff", ...(req.body || {}) };
  const { user, invitation } = await logins.addLogin(req, insurer, body, { inviter: "Sanad RSA", allowPassword: true });
  await recordAudit({
    req,
    action: "insurer_user.created",
    entityType: "InsurerUser",
    entityId: user._id,
    changes: { email: user.email, role: user.role, insurer: insurer.name, invited: Boolean(invitation) },
  });
  res.status(201).json({
    user: shownUser(user, insurer),
    invitation: logins.invitationAnswer(invitation, user, { showLink: true }),
  });
});

/** PATCH /:id/users/:userId { name?, role?, isActive? } : a new role or switching off ends its sign-ins. */
const updateUser = handler(async (req, res) => {
  const insurer = await own(req);
  const user = await ownUser(req, insurer);
  const before = { name: user.name, role: user.role, isActive: user.isActive };
  await logins.changeLogin(req, insurer, user, req.body || {}, { bySanad: true });
  const changes = {};
  for (const key of Object.keys(before)) if (before[key] !== user[key]) changes[key] = user[key];
  if (Object.keys(changes).length) {
    await recordAudit({
      req,
      action: "insurer_user.updated",
      entityType: "InsurerUser",
      entityId: user._id,
      changes: { email: user.email, ...changes },
    });
  }
  res.json({ user: shownUser(user, insurer) });
});

/** POST /:id/users/:userId/reset-password { password } */
const resetUserPassword = handler(async (req, res) => {
  const insurer = await own(req);
  const password = str(req.body?.password, { maxLength: 200 });
  checkPassword(password);
  const user = await ownUser(req, insurer);
  user.password = await hashPassword(password);
  // Ends every sign-in made with the old password.
  user.tokenVersion = (Number(user.tokenVersion) || 0) + 1;
  await user.save();
  await recordAudit({
    req,
    action: "insurer_user.updated",
    entityType: "InsurerUser",
    entityId: user._id,
    changes: { email: user.email, password: "reset" },
  });
  await recordInsurerActivity(req, {
    insurerId: insurer._id,
    action: "team.password_set_by_sanad",
    target: { kind: "login", id: user._id, name: user.name },
  });
  res.json({ message: "Password reset", user: shownUser(user, insurer) });
});

// ---------------------------------------------------------------- covered cars

/** GET /:id/cars?q=&show=&page=&limit= */
const listCars = handler(async (req, res) => {
  const insurer = await own(req);
  const now = new Date();
  const q = str(req.query.q, { maxLength: 80 }).trim();
  const show = str(req.query.show, { maxLength: 12 }) || "all";
  const page = Math.max(1, num(req.query.page, { integer: true }) || 1);
  const limit = Math.min(100, Math.max(1, num(req.query.limit, { integer: true }) || 25));
  const filter = portal.carsFilter(insurer, { q, show, now });
  const [vehicles, total] = await Promise.all([
    CoveredVehicle.find(filter)
      .sort({ updatedAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    CoveredVehicle.countDocuments(filter),
  ]);
  const used = await portal.usageOfCars(insurer, vehicles);
  res.json({
    cars: vehicles.map((v) => portal.carRow(v, used, insurer, now)),
    total,
    page,
    pages: Math.max(1, Math.ceil(total / limit)),
    visitLimit: insurer.visitLimit == null ? null : Number(insurer.visitLimit),
  });
});

/** POST /:id/cars/import { rows } : our own staff upload a list for the insurer. */
const importCars = handler(async (req, res) => {
  const insurer = await own(req);
  const rows = Array.isArray(req.body?.rows) ? req.body.rows : null;
  if (!rows || !rows.length) throw refuse(400, "NO_ROWS", "The list is empty");
  if (rows.length > 2000) throw refuse(400, "TOO_MANY", "Send at most 2000 cars at a time");
  const result = await cover.importVehicles(insurer, rows, {
    addedBy: `Sanad (${req.user?.email || "admin"})`,
    via: "office",
    fileName: str(req.body?.fileName, { maxLength: 200 }),
  });
  await recordAudit({
    req,
    action: "insurer.cars_imported",
    entityType: "Insurer",
    entityId: insurer._id,
    changes: { added: result.added, updated: result.updated, rejected: result.rejected.length },
  });
  await recordInsurerActivity(req, {
    insurerId: insurer._id,
    action: "cars.imported",
    details: { rows: rows.length, added: result.added, updated: result.updated, rejected: result.rejected.length },
  });
  res.json(result);
});

/** POST /:id/cars/:carId/cancel and /restore */
function setCarStatus(status) {
  return handler(async (req, res) => {
    const insurer = await own(req);
    const carId = str(req.params.carId, { maxLength: 40 });
    if (!validId(carId)) throw refuse(404, "NOT_FOUND", "That car was not found");
    const vehicle = await CoveredVehicle.findOne({ _id: carId, insurer_id: insurer._id });
    if (!vehicle) throw refuse(404, "NOT_FOUND", "That car was not found");
    const changed = vehicle.status !== status;
    vehicle.status = status;
    vehicle.cancelled_at = status === "cancelled" ? new Date() : null;
    await vehicle.save();
    if (changed) {
      await recordInsurerActivity(req, {
        insurerId: insurer._id,
        action: status === "cancelled" ? "cars.cancelled" : "cars.restored",
        target: { kind: "car", id: vehicle._id, name: vehicle.plate },
      });
    }
    const used = await portal.usageOfCars(insurer, [vehicle]);
    res.json({ car: portal.carRow(vehicle.toObject(), used, insurer, new Date()) });
  });
}

// ---------------------------------------------------------------- cover check

/**
 * GET /cover-check?plate=&jobType=
 * For the Add New Job form and the convert-a-lead form: what the plate's
 * cover says, and whether the car already has an open case.
 */
const coverCheck = handler(async (req, res) => {
  const plate = str(req.query.plate, { maxLength: 40 }).trim();
  const jobType = str(req.query.jobType, { maxLength: 60 }).trim() || undefined;
  // A dealership's car with no plate yet: by its VIN or its owner's phone, or the one picked from a list.
  const dealerCover = require("../../../clicks-shared/services/dealerCover");
  const more = {
    vehicleId: str(req.query.vehicle_id, { maxLength: 40 }).trim(),
    vin: str(req.query.vin, { maxLength: 40 }).trim(),
    phone: str(req.query.phone, { maxLength: 40 }).trim(),
  };
  const anyMore = Boolean(more.vehicleId || more.vin || more.phone);
  if (cover.normalizePlate(plate).length < 2 && !anyMore) return res.json({ found: false, covered: false });
  let found = more.vehicleId
    ? { found: false, covered: false }
    : cover.normalizePlate(plate).length >= 2
      ? await cover.checkPlate(plate, { jobType })
      : { found: false, covered: false };
  if (!found.found && anyMore) found = await dealerCover.officeLookup(more, { jobType });
  if (found.found) {
    const open = await Job.findOne({
      "insurer.covered_vehicle_id": found.vehicle.id,
      job_status: { $in: cases.OPEN_JOB_STATUSES },
    })
      .select("insurer.caseNumber")
      .lean();
    found.open_case = open ? { id: String(open._id), caseNumber: open.insurer?.caseNumber || "" } : null;
    if (found.covered) found.note = cover.coverNote(found);
    // A dealership's car: the service centres a tow may go to, the nearest for its brand first.
    // An insurer's car: its garages, and the one its tow rules give (services/towRules.js).
    const place = { lat: req.query.lat, lng: req.query.lng, location: str(req.query.location, { maxLength: 300 }), jobType };
    await dealerCover.addTowChoices(found, place);
    await require("../../../clicks-shared/services/towRules").addGarageChoices(found, place);
  }
  res.json(found);
});

// ---------------------------------------------------------------- where a tow goes

/** GET /jobs/:jobId/destinations : the garages (or service centres) a covered tow may go to. */
const jobDestinations = handler(async (req, res) => {
  const towRules = require("../../../clicks-shared/services/towRules");
  const id = str(req.params.jobId, { maxLength: 40 });
  if (!mongoose.isValidObjectId(id)) throw refuse(404, "NOT_FOUND", "That job was not found");
  const job = await Job.findById(id).select("insurer locationCoordinates").lean();
  if (!job || !job.insurer?.insurer_id) throw refuse(404, "NOT_FOUND", "That job is not an insurer's case");
  const insurer = await Insurer.findById(job.insurer.insurer_id).select("kind").lean();
  const c = job.locationCoordinates?.coordinates;
  const point = Array.isArray(c) && c.length >= 2 ? { lat: Number(c[1]), lng: Number(c[0]) } : null;
  const places =
    insurer && insurer.kind === "dealer"
      ? await require("../../../clicks-shared/services/dealerCover").serviceCentresFor(job.insurer.insurer_id, "", point)
      : await towRules.garagesFor(job.insurer.insurer_id, { point });
  res.json({ current: towRules.shownDestination(job.insurer.towDestination), places });
});

/** POST /jobs/:jobId/destination { branch_id, reason } : dispatch sends the car somewhere else. */
const moveJobDestination = handler(async (req, res) => {
  const towRules = require("../../../clicks-shared/services/towRules");
  const id = str(req.params.jobId, { maxLength: 40 });
  let moved;
  try {
    moved = await towRules.changeDestination(id, {
      branchId: str(req.body?.branch_id, { maxLength: 40 }),
      reason: str(req.body?.reason, { maxLength: 300 }),
      by: "office",
      byName: req.user?.name || req.user?.email || "Sanad's office",
    });
  } catch (err) {
    if (err instanceof towRules.TowRuleError) throw refuse(err.status, err.code, err.message);
    throw err;
  }
  await recordAudit({
    req,
    action: "insurer.case_destination_changed",
    entityType: "Job",
    entityId: moved.job._id,
    changes: { to: moved.destination.name, reason: moved.destination.changes.at(-1).reason },
  });
  await recordInsurerActivity(req, {
    insurerId: moved.job.insurer.insurer_id,
    action: "cases.destination_changed",
    target: { kind: "case", id: moved.job._id, name: moved.job.insurer.caseNumber || "" },
    summary: `Sanad's office sent case ${moved.job.insurer.caseNumber || ""} to ${moved.destination.name}`.replace(/\s+/g, " ").trim(),
    details: { reason: moved.destination.changes.at(-1).reason },
  });
  res.json({ destination: towRules.shownDestination(moved.destination) });
});

// ---------------------------------------------------------------- tow partners

const shownVendor = (v) => ({
  id: String(v._id),
  name: v.name,
  phone: v.phone || "",
  isTowPartner: !!v.isTowPartner,
  towRate: Number(v.towRate) || 0,
});

/** GET /tow-partners : vendors, which of them tow for us, and their drivers. */
const listTowPartners = handler(async (_req, res) => {
  const [vendors, drivers] = await Promise.all([
    Vendor.find({ isActive: { $ne: false } }).select("name phone isTowPartner towRate").sort({ name: 1 }).lean(),
    Technician.find({ partner_vendor_id: { $ne: null } })
      .select("firstName lastName phone partner_vendor_id isActive")
      .lean(),
  ]);
  res.json({
    vendors: vendors.map(shownVendor),
    drivers: drivers.map((d) => ({
      id: String(d._id),
      name: [d.firstName, d.lastName].filter(Boolean).join(" "),
      phone: d.phone || "",
      vendor_id: String(d.partner_vendor_id),
    })),
  });
});

/** PATCH /tow-partners/vendors/:vendorId { isTowPartner, towRate } */
const updateTowPartner = handler(async (req, res) => {
  const id = str(req.params.vendorId, { maxLength: 40 });
  if (!validId(id)) throw refuse(404, "NOT_FOUND", "That vendor was not found");
  const vendor = await Vendor.findById(id);
  if (!vendor) throw refuse(404, "NOT_FOUND", "That vendor was not found");
  const changes = {};
  if (req.body?.isTowPartner !== undefined) {
    vendor.isTowPartner = Boolean(req.body.isTowPartner);
    changes.isTowPartner = vendor.isTowPartner;
  }
  if (req.body?.towRate !== undefined) {
    const rate = num(req.body.towRate === "" ? 0 : req.body.towRate, { min: 0, max: 100000 });
    if (rate == null) throw refuse(400, "BAD_NUMBER", "The rate is a number, 0 or more");
    vendor.towRate = rate;
    changes.towRate = rate;
  }
  await vendor.save();
  await recordAudit({ req, action: "tow_partner.updated", entityType: "Vendor", entityId: vendor._id, changes: { name: vendor.name, ...changes } });
  res.json({ vendor: shownVendor(vendor) });
});

/** PUT /tow-partners/drivers/:technicianId { vendor_id | null } : whose driver a technician account is. */
const setPartnerDriver = handler(async (req, res) => {
  const id = str(req.params.technicianId, { maxLength: 40 });
  if (!validId(id)) throw refuse(404, "NOT_FOUND", "That technician was not found");
  const technician = await Technician.findById(id);
  if (!technician) throw refuse(404, "NOT_FOUND", "That technician was not found");
  const vendorId = req.body?.vendor_id ? str(req.body.vendor_id, { maxLength: 40 }) : null;
  if (vendorId) {
    if (!validId(vendorId)) throw refuse(404, "NOT_FOUND", "That vendor was not found");
    const vendor = await Vendor.findById(vendorId).select("isTowPartner").lean();
    if (!vendor) throw refuse(404, "NOT_FOUND", "That vendor was not found");
    if (!vendor.isTowPartner) throw refuse(400, "NOT_PARTNER", "Mark the vendor as a tow partner first");
  }
  await Technician.updateOne({ _id: technician._id }, { $set: { partner_vendor_id: vendorId || null } });
  await recordAudit({
    req,
    action: "tow_partner.driver_set",
    entityType: "Technician",
    entityId: technician._id,
    changes: { partner_vendor_id: vendorId || null },
  });
  res.json({ technician_id: String(technician._id), vendor_id: vendorId || null });
});

module.exports = {
  listInsurers,
  createInsurer,
  getInsurer,
  driverScores,
  updateInsurer,
  createUser,
  updateUser,
  resetUserPassword,
  listCars,
  importCars,
  cancelCar: setCarStatus("cancelled"),
  restoreCar: setCarStatus("active"),
  coverCheck,
  jobDestinations,
  moveJobDestination,
  listTowPartners,
  updateTowPartner,
  setPartnerDriver,
};
