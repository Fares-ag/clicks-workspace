/**
 * Customer onboarding: the Mobile Support Specialist's workspace.
 *
 * A specialist creates the app account for an existing customer (name, phone,
 * cars), then follows up until the customer has installed the app and signed
 * in. The customer takes the account over through the app's own sign-up, with
 * a code sent to the phone, and chooses the password there; staff never set or
 * see one (see clicks-shared/utils/staffAccount.js and the customer API's
 * register / resetPassword).
 */

const crypto = require("crypto");
const mongoose = require("mongoose");
const Admin = require("../models/Admin");
const Customer = require("../../../clicks-shared/models/Customer");
const CustomerVehicle = require("../../../clicks-shared/models/CustomerVehicle");
const CustomerOnboarding = require("../../../clicks-shared/models/CustomerOnboarding");
const VehicleMake = require("../../../clicks-shared/models/VehicleMake");
const VehicleModel = require("../../../clicks-shared/models/VehicleModel");
const VehicleType = require("../../../clicks-shared/models/VehicleType");
const Job = require("../../../clicks-shared/models/Job");
const { hashPassword } = require("../utils/authUtils");
const { recordAudit } = require("../utils/auditLog");
const { FULL_ACCESS, ONBOARDING_ACCESS } = require("../middleware/rbac");
const { requireCountry } = require("../../../clicks-shared/services/countryRegistry");
const {
  ADMIN_ACCESS_FIELDS,
  adminsWithRoleIn,
  adminRoleHere,
} = require("../../../clicks-shared/services/adminCountryStaff");
const { str, objectId, normaliseEmail } = require("../../../clicks-shared/utils/coerce");
const { capAdminLimit } = require("../../../clicks-shared/utils/adminListLimit");
const { escapeRegex } = require("../../../clicks-shared/utils/escapeRegex");
const { normalizeSearchName } = require("../../../clicks-shared/utils/searchFields");
const {
  normalizePhoneE164,
  findCustomerByPhone,
  phoneAllowedByPolicy,
} = require("../../../clicks-shared/utils/phone");
const { getPhonePolicy } = require("../../../clicks-shared/services/opsSettings");
const { normalizeName, validateNames } = require("../../../clicks-shared/utils/customerName");
const {
  placeholderEmail,
  publicEmail,
  isUnclaimedStaffAccount,
} = require("../../../clicks-shared/utils/staffAccount");
const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");
const freeInspection = require("../../../clicks-shared/services/freeInspection");
const OTPVerification = require("../../../clicks-shared/models/OTPVerification");

const { ONBOARDING_STATUSES, MANUAL_STATUSES, OPEN_STATUSES, INVITE_CHANNELS, INSPECTION_STATES } =
  CustomerOnboarding;
// A call-back date counts as due on these. Signed in is included: the
// specialist keeps following a customer up after they are in the app.
const FOLLOW_UP_STATUSES = [...OPEN_STATUSES, "signed_in"];

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const E164_RE = /^\+[1-9]\d{7,14}$/;
const QATAR_OFFSET_MS = 3 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_VEHICLES_PER_REQUEST = 6;
const HISTORY_SCAN_LIMIT = 300;

const STATUS_LABELS = {
  account_created: "Account created",
  invited: "Invited",
  signed_in: "Signed in",
  unreachable: "Unreachable",
  not_interested: "Not interested",
};
const INSPECTION_LABELS = {
  none: "Not offered",
  proposed: "Waiting for the customer",
  time_requested: "Asked for another time",
  confirmed: "Confirmed",
  completed: "Done",
  cancelled: "Cancelled",
};
const CHANNEL_LABELS = {
  whatsapp: "WhatsApp",
  sms: "text message",
  call: "phone call",
  copy: "copied message",
};

class Refusal extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

function refuse(res, err) {
  return res.status(err.status).json({ message: err.message, code: err.code, ...err.extra });
}

function handle(fn, failure) {
  return async (req, res) => {
    try {
      await fn(req, res);
    } catch (err) {
      if (err instanceof Refusal) return refuse(res, err);
      // The shared booking rules refuse with a status and a code of their own.
      if (err?.code && Number(err.status) >= 400 && Number(err.status) < 500) {
        return refuse(res, new Refusal(Number(err.status), err.code, err.message));
      }
      if (err?.name === "CastError") {
        return res.status(404).json({ message: "Not found", code: "NOT_FOUND" });
      }
      if (err?.code === 11000) {
        const fields = Object.keys(err.keyPattern || err.keyValue || {});
        if (fields.includes("email")) {
          return res
            .status(409)
            .json({ message: "This email is already registered", code: "EMAIL_ALREADY_REGISTERED" });
        }
        return res.status(409).json({
          message: "This phone number already has an account",
          code: "PHONE_ALREADY_REGISTERED",
        });
      }
      captureHandledError(err, req);
      console.error(`${failure}:`, err.message);
      res.status(500).json({ message: failure });
    }
  };
}

function adminName(admin) {
  if (!admin) return "";
  return `${admin.firstName || ""} ${admin.lastName || ""}`.trim();
}

async function actorOf(req) {
  const admin = await Admin.findById(req.user.id).select("firstName lastName role").lean();
  return { id: req.user.id, name: adminName(admin) || "Staff" };
}

function isFullAdmin(req) {
  return FULL_ACCESS.has(req.user?.role);
}

/** Start and end of "today" in Qatar, as UTC instants. */
function qatarDay(now = new Date()) {
  const shifted = new Date(now.getTime() + QATAR_OFFSET_MS);
  const start =
    Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate()) -
    QATAR_OFFSET_MS;
  return { start: new Date(start), end: new Date(start + DAY_MS - 1) };
}

function fullName(customer) {
  return `${customer.first_name || ""} ${customer.last_name || ""}`.trim();
}

function phoneDigits(raw) {
  return String(raw || "").replace(/\D/g, "");
}

// ---------------------------------------------------------------------------
// Past jobs under a phone number (read-only; nothing is linked or changed)
// ---------------------------------------------------------------------------

function vehicleText(job) {
  return [job.vehicleMake, job.vehicleModel, job.vehicleYear].filter(Boolean).join(" ").trim();
}

/**
 * What the business already knows about this number from its jobs. Jobs keep
 * the phone as it was typed, so they are found by the last eight digits and
 * then checked against the whole number, which keeps a foreign number from
 * picking up a Qatar customer's history.
 */
async function jobHistory(phone, customerId) {
  const full = phoneDigits(phone);
  const empty = {
    count: 0,
    completed: 0,
    last_job_at: null,
    total_spent: 0,
    names: [],
    vehicles: [],
    recent: [],
  };
  if (full.length < 8) return empty;

  const or = [{ search_phone: full.slice(-8) }];
  if (customerId) or.push({ customer_id: customerId });
  const rows = await Job.find({ $or: or })
    .select(
      "clientName clientMobileNumber customer_id dateTime job_status issue jobType price " +
        "vehicleMake vehicleModel vehicleYear licensePlate location job_reference"
    )
    .sort({ dateTime: -1 })
    .limit(HISTORY_SCAN_LIMIT)
    .lean();

  const jobs = rows.filter((job) => {
    if (customerId && String(job.customer_id || "") === String(customerId)) return true;
    const digits = phoneDigits(job.clientMobileNumber);
    if (digits.length < 8) return false;
    return full.endsWith(digits) || digits.endsWith(full);
  });
  if (!jobs.length) return empty;

  const names = new Map();
  const vehicles = new Map();
  let completed = 0;
  let spent = 0;
  for (const job of jobs) {
    const name = String(job.clientName || "").trim();
    if (name) names.set(name.toLowerCase(), name);
    const car = vehicleText(job);
    const plate = String(job.licensePlate || "").trim();
    if (car || plate) {
      const key = `${car.toLowerCase()}|${plate.toLowerCase()}`;
      if (!vehicles.has(key)) {
        vehicles.set(key, {
          make: job.vehicleMake || "",
          model: job.vehicleModel || "",
          year: job.vehicleYear || null,
          plate,
        });
      }
    }
    if (job.job_status === "completed") {
      completed += 1;
      spent += Number(job.price) || 0;
    }
  }

  return {
    count: jobs.length,
    completed,
    last_job_at: jobs[0].dateTime || null,
    total_spent: Math.round(spent * 100) / 100,
    names: [...names.values()].slice(0, 3),
    vehicles: [...vehicles.values()].slice(0, 6),
    recent: jobs.slice(0, 8).map((job) => ({
      id: String(job._id),
      reference: job.job_reference || "",
      date: job.dateTime || null,
      status: job.job_status || "",
      issue: job.issue || job.jobType || "",
      price: Number(job.price) || 0,
      vehicle: vehicleText(job),
      location: job.location || "",
    })),
  };
}

// ---------------------------------------------------------------------------
// Cars
// ---------------------------------------------------------------------------

async function fallbackVehicleType() {
  return VehicleType.findOne({ isActive: true }).sort({ typeName: 1 }).select("_id").lean();
}

/** Check one car as typed and return the fields to store. Throws a Refusal. */
async function resolveVehicle(raw, { position = 1, takenPlates = new Set() } = {}) {
  const where = `Car ${position}`;
  const makeId = objectId(raw?.vehicle_make);
  const modelId = objectId(raw?.vehicle_model);
  if (!makeId || !modelId) {
    throw new Refusal(400, "VEHICLE_FIELDS_REQUIRED", `${where}: choose the make and the model`);
  }
  const [make, model] = await Promise.all([
    VehicleMake.findById(makeId).select("_id").lean(),
    VehicleModel.findById(modelId).select("_id makeId").lean(),
  ]);
  if (!make) throw new Refusal(400, "VEHICLE_MAKE_UNKNOWN", `${where}: that make is not in the list`);
  if (!model || String(model.makeId) !== String(make._id)) {
    throw new Refusal(400, "VEHICLE_MODEL_UNKNOWN", `${where}: that model does not belong to the make`);
  }

  const year = Math.trunc(Number(raw?.year));
  const latest = new Date().getUTCFullYear() + 1;
  if (!Number.isFinite(year) || year < 1950 || year > latest) {
    throw new Refusal(400, "VEHICLE_YEAR_INVALID", `${where}: enter a year between 1950 and ${latest}`);
  }
  // The colour may be left empty; the plate may not (owner, 27 Nov 2026).
  const color = str(raw?.vehicle_color, { maxLength: 40 }).trim();

  let typeId = objectId(raw?.vehicle_type);
  if (typeId) {
    const type = await VehicleType.findById(typeId).select("_id").lean();
    if (!type) throw new Refusal(400, "VEHICLE_TYPE_UNKNOWN", `${where}: that type is not in the list`);
  } else {
    const type = await fallbackVehicleType();
    if (!type) throw new Refusal(400, "VEHICLE_TYPE_MISSING", "No vehicle type is set up yet");
    typeId = String(type._id);
  }

  const plate = str(raw?.plate_number, { maxLength: 20 }).trim();
  if (!plate) throw new Refusal(400, "VEHICLE_PLATE_REQUIRED", `${where}: enter the plate number`);
  {
    const key = plate.toLowerCase();
    if (takenPlates.has(key)) {
      throw new Refusal(409, "PLATE_ALREADY_REGISTERED", `${where}: plate ${plate} is entered twice`);
    }
    // Same rule as the customer app: one account per plate.
    const owner = await CustomerVehicle.findOne({ plate_number: plate }).select("_id").lean();
    if (owner) {
      throw new Refusal(
        409,
        "PLATE_ALREADY_REGISTERED",
        `${where}: plate ${plate} is already on another account`
      );
    }
    takenPlates.add(key);
  }

  return {
    vehicle_make: makeId,
    vehicle_model: modelId,
    vehicle_type: typeId,
    year,
    vehicle_color: color,
    plate_number: plate,
    vin_number: str(raw?.vin_number, { maxLength: 32 }).trim(),
  };
}

async function vehiclesOf(customerId) {
  const rows = await CustomerVehicle.find({ customer_id: customerId })
    .populate("vehicle_make", "makeName")
    .populate("vehicle_model", "modelName")
    .populate("vehicle_type", "typeName")
    .sort({ createdAt: 1 })
    .lean();
  return rows.map((v) => ({
    id: String(v._id),
    make: v.vehicle_make?.makeName || "",
    model: v.vehicle_model?.modelName || "",
    type: v.vehicle_type?.typeName || "",
    year: v.year,
    color: v.vehicle_color || "",
    plate: v.plate_number || "",
    vin: v.vin_number || "",
  }));
}

// ---------------------------------------------------------------------------
// Shapes
// ---------------------------------------------------------------------------

function person(admin) {
  if (!admin || !admin._id) return null;
  return { id: String(admin._id), name: adminName(admin) };
}

function rowOf(record, vehicleCounts = new Map()) {
  const notes = record.notes || [];
  const last = notes.length ? notes[notes.length - 1] : null;
  return {
    id: String(record._id),
    customer_id: String(record.customer_id?._id || record.customer_id),
    name: record.customer_name,
    phone_number: record.phone_number,
    status: record.status,
    status_label: STATUS_LABELS[record.status] || record.status,
    follow_up_at: record.follow_up_at,
    invited_at: record.invited_at,
    invite_count: record.invite_count || 0,
    signed_in_at: record.signed_in_at,
    inspection_status: record.inspection_status || "none",
    inspection_label: INSPECTION_LABELS[record.inspection_status || "none"],
    last_contact_at: record.last_contact_at,
    created_at: record.createdAt,
    created_by: person(record.created_by),
    assigned_to: person(record.assigned_to),
    vehicles_count: vehicleCounts.get(String(record.customer_id?._id || record.customer_id)) || 0,
    last_note: last ? { text: last.text, kind: last.kind, at: last.at, by_name: last.by_name } : null,
  };
}

async function detailOf(recordId) {
  const record = await CustomerOnboarding.findById(recordId)
    .populate("created_by", "firstName lastName")
    .populate("assigned_to", "firstName lastName")
    .lean();
  if (!record) throw new Refusal(404, "NOT_FOUND", "This customer is not in the onboarding list");
  const customer = await Customer.findById(record.customer_id).lean();
  if (!customer) throw new Refusal(404, "NOT_FOUND", "The customer account no longer exists");

  const [vehicles, history, inspection] = await Promise.all([
    vehiclesOf(customer._id),
    jobHistory(customer.phone_number, customer._id),
    freeInspection.staffView(customer._id),
  ]);
  // staffView may just have caught up with a closed booking.
  if (inspection && inspection.status !== (record.inspection_status || "none")) {
    record.inspection_status = inspection.status;
  }
  const row = rowOf(record, new Map([[String(customer._id), vehicles.length]]));
  return {
    onboarding: {
      ...row,
      notes: [...(record.notes || [])]
        .sort((a, b) => new Date(b.at) - new Date(a.at))
        .map((n) => ({
          id: String(n._id),
          text: n.text,
          kind: n.kind,
          by_name: n.by_name || "",
          at: n.at,
        })),
    },
    customer: {
      id: String(customer._id),
      client_id: customer.client_id || "",
      first_name: customer.first_name,
      last_name: customer.last_name,
      phone_number: customer.phone_number,
      email: publicEmail(customer.email),
      status: customer.status,
      // false until the owner has signed up in the app (or reset the password)
      claimed: !isUnclaimedStaffAccount(customer),
      claimed_at: customer.claimed_at || null,
      deleted: Boolean(customer.deleted_at),
      created_at: customer.createdAt,
    },
    vehicles,
    history,
    inspection,
  };
}

// ---------------------------------------------------------------------------
// GET /api/onboarding
// ---------------------------------------------------------------------------

function searchFilter(term) {
  const text = String(term || "").trim().slice(0, 64);
  if (!text) return null;
  const digits = phoneDigits(text);
  const or = [];
  if (digits.length >= 3) {
    // The stored search number is the last eight digits, so "+974 5551…" and
    // "5551…" must both find it.
    const candidates = new Set([digits.slice(-8)]);
    for (const prefix of ["00974", "974"]) {
      if (digits.startsWith(prefix) && digits.length > prefix.length) {
        candidates.add(digits.slice(prefix.length).slice(-8));
      }
    }
    for (const candidate of candidates) {
      or.push({ search_phone: new RegExp(`^${escapeRegex(candidate)}`) });
    }
  }
  const name = normalizeSearchName(text);
  if (name && /[^\d\s+()-]/.test(name)) or.push({ search_name: new RegExp(escapeRegex(name)) });
  return or.length ? { $or: or } : { _id: null };
}

const list = handle(async (req, res) => {
  const page = Math.max(1, Math.trunc(Number(req.query.page)) || 1);
  const limit = capAdminLimit(req.query.limit, 20, 100);
  const status = str(req.query.status, { maxLength: 32 });
  const due = ["1", "true"].includes(String(req.query.due));
  const mine = ["1", "true"].includes(String(req.query.mine));
  const inspection = str(req.query.inspection, { maxLength: 32 });
  const today = qatarDay();
  // Bookings close elsewhere (the app, dispatch); catch up before counting.
  await freeInspection
    .syncWithBookings()
    .catch((err) => console.error("onboarding list: inspection sync failed:", err.message));

  // "scope" is what the tabs count over; the tab itself narrows it further.
  const scope = {};
  if (mine) scope.assigned_to = new mongoose.Types.ObjectId(req.user.id);
  const search = searchFilter(req.query.search);
  if (search) Object.assign(scope, search);

  const dueFilter = {
    follow_up_at: { $ne: null, $lte: today.end },
    status: { $in: FOLLOW_UP_STATUSES },
  };
  const filter = { ...scope };
  if (due) Object.assign(filter, dueFilter);
  else if (INSPECTION_STATES.includes(inspection)) filter.inspection_status = inspection;
  else if (ONBOARDING_STATUSES.includes(status)) filter.status = status;

  const [records, total, byStatus, dueCount, byInspection] = await Promise.all([
    CustomerOnboarding.find(filter)
      .populate("created_by", "firstName lastName")
      .populate("assigned_to", "firstName lastName")
      .sort(due ? { follow_up_at: 1 } : { createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    CustomerOnboarding.countDocuments(filter),
    CustomerOnboarding.aggregate([{ $match: scope }, { $group: { _id: "$status", n: { $sum: 1 } } }]),
    CustomerOnboarding.countDocuments({ ...scope, ...dueFilter }),
    CustomerOnboarding.aggregate([
      { $match: scope },
      { $group: { _id: { $ifNull: ["$inspection_status", "none"] }, n: { $sum: 1 } } },
    ]),
  ]);

  const customerIds = records.map((r) => r.customer_id);
  const counts = customerIds.length
    ? await CustomerVehicle.aggregate([
        { $match: { customer_id: { $in: customerIds } } },
        { $group: { _id: "$customer_id", n: { $sum: 1 } } },
      ])
    : [];
  const vehicleCounts = new Map(counts.map((c) => [String(c._id), c.n]));

  const statusCounts = Object.fromEntries(ONBOARDING_STATUSES.map((s) => [s, 0]));
  let all = 0;
  for (const row of byStatus) {
    if (row._id in statusCounts) statusCounts[row._id] = row.n;
    all += row.n;
  }

  const inspectionCounts = Object.fromEntries(INSPECTION_STATES.map((s) => [s, 0]));
  for (const row of byInspection) {
    if (row._id in inspectionCounts) inspectionCounts[row._id] = row.n;
  }

  res.json({
    items: records.map((r) => rowOf(r, vehicleCounts)),
    total,
    page,
    limit,
    counts: { all, due: dueCount, ...statusCounts },
    inspection_counts: inspectionCounts,
  });
}, "Failed to load the onboarding list");

// ---------------------------------------------------------------------------
// GET /api/onboarding/summary
// ---------------------------------------------------------------------------

const summary = handle(async (req, res) => {
  const today = qatarDay();
  const weekAgo = new Date(today.start.getTime() - 6 * DAY_MS);
  // A specialist sees their own figures; a full admin sees the whole team.
  const scope = isFullAdmin(req) ? {} : { created_by: new mongoose.Types.ObjectId(req.user.id) };
  const count = (extra) => CustomerOnboarding.countDocuments({ ...scope, ...extra });

  const [added, addedToday, addedWeek, signedIn, signedInWeek, waiting, due, perStaff, inspections] =
    await Promise.all([
      count({}),
      count({ createdAt: { $gte: today.start } }),
      count({ createdAt: { $gte: weekAgo } }),
      count({ status: "signed_in" }),
      count({ status: "signed_in", signed_in_at: { $gte: weekAgo } }),
      count({ status: { $in: ["account_created", "invited"] } }),
      count({ follow_up_at: { $ne: null, $lte: today.end }, status: { $in: FOLLOW_UP_STATUSES } }),
      CustomerOnboarding.aggregate([
        { $match: scope },
        {
          $group: {
            _id: "$created_by",
            added: { $sum: 1 },
            signed_in: { $sum: { $cond: [{ $eq: ["$status", "signed_in"] }, 1, 0] } },
            added_week: { $sum: { $cond: [{ $gte: ["$createdAt", weekAgo] }, 1, 0] } },
          },
        },
        { $sort: { added: -1 } },
      ]),
      CustomerOnboarding.aggregate([
        { $match: scope },
        { $group: { _id: { $ifNull: ["$inspection_status", "none"] }, n: { $sum: 1 } } },
      ]),
    ]);
  const inspectionCounts = Object.fromEntries(INSPECTION_STATES.map((s) => [s, 0]));
  for (const row of inspections) {
    if (row._id in inspectionCounts) inspectionCounts[row._id] = row.n;
  }

  const staffIds = perStaff.map((s) => s._id).filter(Boolean);
  const staff = staffIds.length
    ? await Admin.find({ _id: { $in: staffIds } }).select("firstName lastName role").lean()
    : [];
  const names = new Map(staff.map((a) => [String(a._id), a]));

  res.json({
    scope: isFullAdmin(req) ? "team" : "mine",
    added,
    added_today: addedToday,
    added_week: addedWeek,
    signed_in: signedIn,
    signed_in_week: signedInWeek,
    signed_in_rate: added ? Math.round((signedIn / added) * 1000) / 10 : null,
    waiting,
    follow_ups_due: due,
    inspections: inspectionCounts,
    by_staff: perStaff.map((s) => {
      const admin = names.get(String(s._id));
      return {
        id: s._id ? String(s._id) : null,
        name: adminName(admin) || "Removed staff member",
        role: admin?.role || "",
        added: s.added,
        added_week: s.added_week,
        signed_in: s.signed_in,
        signed_in_rate: s.added ? Math.round((s.signed_in / s.added) * 1000) / 10 : null,
      };
    }),
  });
}, "Failed to load the onboarding figures");

// ---------------------------------------------------------------------------
// GET /api/onboarding/lookup?phone=
// ---------------------------------------------------------------------------

const lookup = handle(async (req, res) => {
  const typed = str(req.query.phone, { maxLength: 24 }).trim();
  const phone = normalizePhoneE164(typed);
  if (!E164_RE.test(phone)) {
    return res.json({ phone: "", valid: false, allowed: false, account: null, history: null });
  }
  const [existing, policy] = await Promise.all([
    findCustomerByPhone(Customer, phone, {}, "+deleted_at"),
    getPhonePolicy(),
  ]);
  let account = null;
  if (existing) {
    const record = await CustomerOnboarding.findOne({ customer_id: existing._id })
      .select("_id status")
      .lean();
    account = {
      customer_id: String(existing._id),
      name: fullName(existing),
      origin: existing.account_origin || "app",
      claimed: !isUnclaimedStaffAccount(existing),
      deleted: Boolean(existing.deleted_at),
      onboarding_id: record ? String(record._id) : null,
      onboarding_status: record?.status || null,
    };
  }
  res.json({
    phone,
    valid: true,
    // Whether this country may sign up at all (App Settings).
    allowed: phoneAllowedByPolicy(phone, policy),
    account,
    history: await jobHistory(phone, existing?._id),
  });
}, "Failed to look up the number");

// ---------------------------------------------------------------------------
// GET /api/onboarding/catalog, /catalog/models, /staff
// ---------------------------------------------------------------------------

const catalog = handle(async (_req, res) => {
  const [makes, types] = await Promise.all([
    VehicleMake.find({ isActive: true }).select("makeName").sort({ makeName: 1 }).lean(),
    VehicleType.find({ isActive: true }).select("typeName").sort({ typeName: 1 }).lean(),
  ]);
  res.json({
    makes: makes.map((m) => ({ id: String(m._id), name: m.makeName })),
    types: types.map((t) => ({ id: String(t._id), name: t.typeName })),
  });
}, "Failed to load the vehicle list");

const catalogModels = handle(async (req, res) => {
  const makeId = objectId(req.query.make);
  if (!makeId) return res.json({ models: [] });
  const models = await VehicleModel.find({ makeId, isActive: true })
    .select("modelName")
    .sort({ modelName: 1 })
    .lean();
  res.json({ models: models.map((m) => ({ id: String(m._id), name: m.modelName })) });
}, "Failed to load the models");

/**
 * Who may be given onboarding customers in this country: staff who work here
 * with an onboarding role here (their role in this country, which for someone
 * in several countries may differ from their home one), and head office.
 */
const ONBOARDING_TEAM_RULE = { superAdminsEverywhere: true };

const staff = handle(async (req, res) => {
  const code = requireCountry(req).code;
  const admins = await Admin.find({
    isActive: true,
    ...adminsWithRoleIn(code, [...ONBOARDING_ACCESS], ONBOARDING_TEAM_RULE),
  })
    .select(`firstName lastName ${ADMIN_ACCESS_FIELDS}`)
    .sort({ firstName: 1, lastName: 1 })
    .lean();
  res.json({
    staff: admins.map((a) => ({
      id: String(a._id),
      name: adminName(a),
      role: adminRoleHere(a, code, ONBOARDING_TEAM_RULE),
    })),
  });
}, "Failed to load the team");

// ---------------------------------------------------------------------------
// POST /api/onboarding
// ---------------------------------------------------------------------------

function parseFollowUp(value) {
  if (value === null || value === "") return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new Refusal(400, "FOLLOW_UP_INVALID", "The follow-up date is not a valid date");
  }
  return date;
}

const create = handle(async (req, res) => {
  const body = req.body || {};
  const first_name = normalizeName(str(body.first_name, { maxLength: 80 }));
  const last_name = normalizeName(str(body.last_name, { maxLength: 80 }));
  const phone = normalizePhoneE164(str(body.phone_number, { maxLength: 24 }).trim());
  const email = normaliseEmail(body.email);
  const noteText = str(body.note, { maxLength: 2000 }).trim();

  if (!first_name || !last_name) {
    throw new Refusal(400, "NAME_REQUIRED", "Enter the customer's first and last name");
  }
  if (validateNames({ first_name, last_name })) {
    throw new Refusal(400, "NAME_INVALID", "Names must be 1–50 letters (spaces, ' and - allowed)");
  }
  if (!E164_RE.test(phone)) {
    throw new Refusal(400, "PHONE_INVALID", "Enter a valid mobile number");
  }
  if (!phoneAllowedByPolicy(phone, await getPhonePolicy())) {
    throw new Refusal(
      400,
      "PHONE_COUNTRY_NOT_ALLOWED",
      "This country is not open for sign-up. A full admin can allow it in App Settings."
    );
  }
  if (email && !EMAIL_RE.test(email)) {
    throw new Refusal(400, "EMAIL_INVALID", "Enter a valid email address, or leave it empty");
  }

  const existing = await findCustomerByPhone(Customer, phone, {}, "+deleted_at");
  if (existing) {
    const record = await CustomerOnboarding.findOne({ customer_id: existing._id }).select("_id").lean();
    throw new Refusal(
      409,
      "PHONE_ALREADY_REGISTERED",
      existing.deleted_at
        ? "This number belongs to a deleted account. The customer can bring it back by signing up in the app again."
        : "This number already has an account",
      { customer_id: String(existing._id), onboarding_id: record ? String(record._id) : null }
    );
  }
  if (email) {
    const owner = await Customer.findOne({ email: new RegExp(`^${escapeRegex(email)}$`, "i") })
      .select("_id")
      .lean();
    if (owner) throw new Refusal(409, "EMAIL_ALREADY_REGISTERED", "This email is already on another account");
  }

  // Every car is checked before anything is written, so a mistake in the
  // third car cannot leave an account behind without its cars.
  const typedVehicles = Array.isArray(body.vehicles) ? body.vehicles : [];
  if (typedVehicles.length > MAX_VEHICLES_PER_REQUEST) {
    throw new Refusal(400, "TOO_MANY_VEHICLES", `Add at most ${MAX_VEHICLES_PER_REQUEST} cars at once`);
  }
  const takenPlates = new Set();
  const vehicles = [];
  for (let i = 0; i < typedVehicles.length; i += 1) {
    vehicles.push(await resolveVehicle(typedVehicles[i], { position: i + 1, takenPlates }));
  }
  const followUp = body.follow_up_at === undefined ? null : parseFollowUp(body.follow_up_at);

  const actor = await actorOf(req);
  const customerId = new mongoose.Types.ObjectId();
  let customer = null;
  let record = null;
  try {
    customer = await Customer.create({
      _id: customerId,
      countryCode: require("../../../clicks-shared/services/countryRegistry").requireCountry(req).code,
      phone_number: phone,
      first_name,
      last_name,
      email: email || placeholderEmail(customerId),
      // Nobody knows this value. The owner chooses a password when they sign
      // up in the app with the code sent to this number.
      password: hashPassword(crypto.randomBytes(32).toString("hex")),
      status: "Active",
      account_origin: "staff",
      claimed_at: null,
      created_by_admin: actor.id,
    });
    if (vehicles.length) {
      await CustomerVehicle.insertMany(vehicles.map((v) => ({ ...v, customer_id: customer._id })));
    }
    record = await CustomerOnboarding.create({
      countryCode: require("../../../clicks-shared/services/countryRegistry").requireCountry(req).code,
      customer_id: customer._id,
      status: "account_created",
      customer_name: fullName(customer),
      phone_number: customer.phone_number,
      created_by: actor.id,
      assigned_to: actor.id,
      follow_up_at: followUp,
      notes: [
        { kind: "system", text: `Account created by ${actor.name}.`, by: actor.id, by_name: actor.name },
        ...(noteText ? [{ kind: "note", text: noteText, by: actor.id, by_name: actor.name }] : []),
      ],
    });
  } catch (err) {
    // Undo the half that was written; the caller sees the original error.
    if (customer) {
      await Promise.allSettled([
        CustomerVehicle.deleteMany({ customer_id: customer._id }),
        CustomerOnboarding.deleteMany({ customer_id: customer._id }),
        Customer.deleteOne({ _id: customer._id }),
      ]);
    }
    throw err;
  }

  await recordAudit({
    req,
    action: "onboarding.customer_create",
    entityType: "Customer",
    entityId: customer._id,
    changes: { phone_number: phone, vehicles: vehicles.length, email: Boolean(email) },
  });
  res.status(201).json(await detailOf(record._id));
}, "Failed to create the account");

// ---------------------------------------------------------------------------
// GET / PATCH /api/onboarding/:id
// ---------------------------------------------------------------------------

const detail = handle(async (req, res) => {
  res.json(await detailOf(req.params.id));
}, "Failed to load the customer");

const update = handle(async (req, res) => {
  const body = req.body || {};
  const record = await CustomerOnboarding.findById(req.params.id);
  if (!record) throw new Refusal(404, "NOT_FOUND", "This customer is not in the onboarding list");
  const customer = await Customer.findById(record.customer_id);
  if (!customer) throw new Refusal(404, "NOT_FOUND", "The customer account no longer exists");
  const actor = await actorOf(req);
  const changes = {};
  const system = (text) => record.notes.push({ kind: "system", text, by: actor.id, by_name: actor.name });

  if (body.status !== undefined && body.status !== record.status) {
    const next = str(body.status, { maxLength: 32 });
    if (!MANUAL_STATUSES.includes(next)) {
      throw new Refusal(
        400,
        "STATUS_INVALID",
        "Signed in is set automatically when the customer signs up in the app"
      );
    }
    if (record.status === "signed_in") {
      throw new Refusal(409, "ALREADY_SIGNED_IN", "This customer has already signed in to the app");
    }
    changes.status = { from: record.status, to: next };
    system(`Status changed from ${STATUS_LABELS[record.status]} to ${STATUS_LABELS[next]}.`);
    record.status = next;
    if (next === "not_interested") record.follow_up_at = null;
  }

  if (body.follow_up_at !== undefined) {
    const next = parseFollowUp(body.follow_up_at);
    const before = record.follow_up_at ? record.follow_up_at.toISOString() : null;
    const after = next ? next.toISOString() : null;
    if (before !== after) {
      changes.follow_up_at = { from: before, to: after };
      record.follow_up_at = next;
    }
  }

  if (body.assigned_to !== undefined) {
    const nextId = objectId(body.assigned_to);
    if (!nextId) throw new Refusal(400, "ASSIGNEE_INVALID", "Choose who follows up with this customer");
    if (String(record.assigned_to || "") !== nextId) {
      // Someone on this country's onboarding team (see `staff` above).
      const person = await Admin.findOne({ _id: nextId, isActive: true })
        .select(`firstName lastName ${ADMIN_ACCESS_FIELDS}`)
        .lean();
      const roleHere = adminRoleHere(person, requireCountry(req).code, ONBOARDING_TEAM_RULE);
      const assignee = roleHere && ONBOARDING_ACCESS.has(roleHere) ? person : null;
      if (!assignee) {
        throw new Refusal(400, "ASSIGNEE_INVALID", "That person cannot be given onboarding customers");
      }
      changes.assigned_to = { from: String(record.assigned_to || ""), to: nextId };
      system(`Handed over to ${adminName(assignee)}.`);
      record.assigned_to = nextId;
    }
  }

  // The mobile number is the account. Correcting it moves the same account
  // to the new number: the old number has no account afterwards, and whoever
  // was signed in is signed out and signs in again with the new number.
  let numberBefore = null;
  if (body.phone_number !== undefined) {
    const phone = normalizePhoneE164(str(body.phone_number, { maxLength: 24 }).trim());
    if (phone !== customer.phone_number) {
      if (!E164_RE.test(phone)) {
        throw new Refusal(400, "PHONE_INVALID", "Enter a valid mobile number");
      }
      if (!phoneAllowedByPolicy(phone, await getPhonePolicy())) {
        throw new Refusal(
          400,
          "PHONE_COUNTRY_NOT_ALLOWED",
          "This country is not open for sign-up. A full admin can allow it in App Settings."
        );
      }
      const taken = await findCustomerByPhone(
        Customer,
        phone,
        { _id: { $ne: customer._id } },
        "+deleted_at"
      );
      if (taken) {
        const other = await CustomerOnboarding.findOne({ customer_id: taken._id }).select("_id").lean();
        throw new Refusal(
          409,
          "PHONE_ALREADY_REGISTERED",
          taken.deleted_at
            ? "This number belongs to a deleted account. The customer can bring it back by signing up in the app again."
            : "This number already has another account",
          { customer_id: String(taken._id), onboarding_id: other ? String(other._id) : null }
        );
      }
      numberBefore = customer.phone_number;
      changes.phone_number = { from: numberBefore, to: phone };
      system(`Mobile number changed from ${numberBefore} to ${phone}.`);
      customer.phone_number = phone;
      record.phone_number = phone;
    }
  }

  // Staff keep the same controls after the customer has signed up (owner,
  // 27 Nov 2026). The account is the customer's by then, so each change is
  // also written into the customer's notes, where the team can see it.
  const wantsProfile =
    body.first_name !== undefined || body.last_name !== undefined || body.email !== undefined;
  if (wantsProfile) {
    const claimed = !isUnclaimedStaffAccount(customer);
    if (body.first_name !== undefined || body.last_name !== undefined) {
      const first_name = normalizeName(str(body.first_name ?? customer.first_name, { maxLength: 80 }));
      const last_name = normalizeName(str(body.last_name ?? customer.last_name, { maxLength: 80 }));
      if (!first_name || !last_name || validateNames({ first_name, last_name })) {
        throw new Refusal(400, "NAME_INVALID", "Names must be 1–50 letters (spaces, ' and - allowed)");
      }
      if (first_name !== customer.first_name || last_name !== customer.last_name) {
        changes.name = { from: fullName(customer), to: `${first_name} ${last_name}` };
        if (claimed) {
          system(`Name changed from ${fullName(customer)} to ${first_name} ${last_name}.`);
        }
        customer.first_name = first_name;
        customer.last_name = last_name;
      }
    }
    if (body.email !== undefined) {
      const email = normaliseEmail(body.email);
      if (email && !EMAIL_RE.test(email)) {
        throw new Refusal(400, "EMAIL_INVALID", "Enter a valid email address, or leave it empty");
      }
      const next = email || placeholderEmail(customer._id);
      if (next !== customer.email) {
        // An email the customer is using is replaced, never taken away.
        if (claimed && !email) {
          throw new Refusal(
            400,
            "EMAIL_IN_USE",
            "The customer has this email on their account. Replace it with another one, or leave it"
          );
        }
        if (email) {
          const owner = await Customer.findOne({
            _id: { $ne: customer._id },
            email: new RegExp(`^${escapeRegex(email)}$`, "i"),
          })
            .select("_id")
            .lean();
          if (owner) {
            throw new Refusal(409, "EMAIL_ALREADY_REGISTERED", "This email is already on another account");
          }
        }
        changes.email = { from: publicEmail(customer.email), to: email };
        if (claimed) {
          const before = publicEmail(customer.email);
          system(before ? `Email changed from ${before} to ${email}.` : `Email set to ${email}.`);
        }
        customer.email = next;
      }
    }
    await customer.save();
    record.customer_name = fullName(customer);
  } else if (numberBefore) {
    await customer.save();
  }

  if (numberBefore) {
    // Sessions opened with the old number end, and a code still waiting for
    // it can no longer be used.
    await Customer.updateOne({ _id: customer._id }, { $inc: { token_version: 1 } });
    await OTPVerification.deleteMany({ phone: numberBefore }).catch((err) =>
      console.error("onboarding: old number's codes not cleared:", err.message)
    );
  }

  await record.save();
  if (Object.keys(changes).length) {
    await recordAudit({
      req,
      action: "onboarding.update",
      entityType: "Customer",
      entityId: customer._id,
      changes,
    });
  }
  res.json(await detailOf(record._id));
}, "Failed to save the changes");

// ---------------------------------------------------------------------------
// POST /api/onboarding/:id/notes, /:id/invite
// ---------------------------------------------------------------------------

const addNote = handle(async (req, res) => {
  const text = str(req.body?.text, { maxLength: 2000 }).trim();
  const kind = req.body?.kind === "call" ? "call" : "note";
  if (!text) throw new Refusal(400, "NOTE_REQUIRED", "Write the note first");
  const record = await CustomerOnboarding.findById(req.params.id);
  if (!record) throw new Refusal(404, "NOT_FOUND", "This customer is not in the onboarding list");
  const actor = await actorOf(req);
  record.notes.push({ kind, text, by: actor.id, by_name: actor.name });
  if (kind === "call") record.last_contact_at = new Date();
  await record.save();
  res.status(201).json(await detailOf(record._id));
}, "Failed to save the note");

const recordInvite = handle(async (req, res) => {
  const channel = str(req.body?.channel, { maxLength: 16 });
  if (!INVITE_CHANNELS.includes(channel)) {
    throw new Refusal(400, "CHANNEL_INVALID", "Say how the invite was sent");
  }
  const record = await CustomerOnboarding.findById(req.params.id);
  if (!record) throw new Refusal(404, "NOT_FOUND", "This customer is not in the onboarding list");
  if (record.status === "signed_in") {
    throw new Refusal(409, "ALREADY_SIGNED_IN", "This customer has already signed in to the app");
  }
  const actor = await actorOf(req);
  const now = new Date();
  record.invited_at = now;
  record.invite_count = (record.invite_count || 0) + 1;
  record.last_invite_channel = channel;
  record.last_contact_at = now;
  if (record.status === "account_created") record.status = "invited";
  record.notes.push({
    kind: "system",
    text: `Invite sent by ${CHANNEL_LABELS[channel]}.`,
    by: actor.id,
    by_name: actor.name,
  });
  await record.save();
  await recordAudit({
    req,
    action: "onboarding.invite",
    entityType: "Customer",
    entityId: record.customer_id,
    changes: { channel },
  });
  res.json(await detailOf(record._id));
}, "Failed to record the invite");

// ---------------------------------------------------------------------------
// POST /api/onboarding/:id/vehicles, DELETE /:id/vehicles/:vehicleId
// ---------------------------------------------------------------------------

/**
 * The record and its customer, for a change to the customer's cars. Staff
 * keep this after the customer has signed up (owner, 27 Nov 2026); the
 * customer can add and remove cars in the app as well.
 */
async function carTarget(recordId) {
  const record = await CustomerOnboarding.findById(recordId);
  if (!record) throw new Refusal(404, "NOT_FOUND", "This customer is not in the onboarding list");
  const customer = await Customer.findById(record.customer_id);
  if (!customer) throw new Refusal(404, "NOT_FOUND", "The customer account no longer exists");
  return { record, customer, claimed: !isUnclaimedStaffAccount(customer) };
}

/** On an account the customer has taken over, a car change is noted. */
async function noteCarChange(req, record, text) {
  const actor = await actorOf(req);
  record.notes.push({ kind: "system", text, by: actor.id, by_name: actor.name });
  await record.save();
}

const carLabel = (v) => {
  const plate = v?.plate_number ? `plate ${v.plate_number}` : "";
  return [v?.year, plate].filter(Boolean).join(", ");
};

const addVehicle = handle(async (req, res) => {
  const { record, customer, claimed } = await carTarget(req.params.id);
  const vehicle = await resolveVehicle(req.body || {});
  const created = await CustomerVehicle.create({ ...vehicle, customer_id: customer._id });
  if (claimed) {
    const label = carLabel(created);
    await noteCarChange(req, record, label ? `Car added (${label}).` : "Car added.");
  }
  await recordAudit({
    req,
    action: "onboarding.vehicle_add",
    entityType: "CustomerVehicle",
    entityId: created._id,
    changes: { customer_id: String(customer._id), plate_number: vehicle.plate_number },
  });
  res.status(201).json(await detailOf(record._id));
}, "Failed to add the car");

const removeVehicle = handle(async (req, res) => {
  const { record, customer, claimed } = await carTarget(req.params.id);
  const vehicleId = objectId(req.params.vehicleId);
  const removed = vehicleId
    ? await CustomerVehicle.findOneAndDelete({ _id: vehicleId, customer_id: customer._id })
    : null;
  if (!removed) throw new Refusal(404, "NOT_FOUND", "That car is not on this account");
  if (claimed) {
    const label = carLabel(removed);
    await noteCarChange(req, record, label ? `Car removed (${label}).` : "Car removed.");
  }
  await recordAudit({
    req,
    action: "onboarding.vehicle_remove",
    entityType: "CustomerVehicle",
    entityId: removed._id,
    changes: { customer_id: String(customer._id), plate_number: removed.plate_number },
  });
  res.json(await detailOf(record._id));
}, "Failed to remove the car");

// ---------------------------------------------------------------------------
// POST /api/onboarding/:id/inspection, /:id/inspection/withdraw
// ---------------------------------------------------------------------------

/**
 * Offer the free inspection at a time, or change the time of an offer the
 * customer has not confirmed yet. `use_requested: true` offers the time the
 * customer asked for. The customer confirms in the app; only then does a
 * booking reach dispatch.
 */
const offerInspection = handle(async (req, res) => {
  const body = req.body || {};
  const record = await CustomerOnboarding.findById(req.params.id);
  if (!record) throw new Refusal(404, "NOT_FOUND", "This customer is not in the onboarding list");
  const customer = await Customer.findById(record.customer_id).select("+deleted_at");
  if (!customer) throw new Refusal(404, "NOT_FOUND", "The customer account no longer exists");

  let scheduledFor = body.scheduled_for;
  let vehicleId = objectId(body.customer_vehicle_id);
  let note = str(body.note, { maxLength: 300 });
  if (body.use_requested === true) {
    const current = await freeInspection.staffView(customer._id);
    if (!current || current.status !== "time_requested" || !current.requested_for) {
      throw new Refusal(409, "INSPECTION_NO_REQUEST", "The customer has not asked for another time");
    }
    scheduledFor = current.requested_for;
    // Offering the time they asked for changes the time only. The car and
    // the note stay as offered unless this request names others; without
    // this the customer's card lost the car on the second offer.
    if (body.customer_vehicle_id === undefined) vehicleId = objectId(current.vehicle?.id);
    if (body.note === undefined) note = current.staff_note || "";
  }

  const actor = await actorOf(req);
  const doc = await freeInspection.propose({
    customer,
    onboardingId: record._id,
    actor,
    scheduledFor,
    vehicleId,
    note,
  });
  await recordAudit({
    req,
    action: "onboarding.inspection_offer",
    entityType: "Customer",
    entityId: customer._id,
    changes: { scheduled_for: doc.proposed_for, proposal: doc.proposal_count },
  });
  res.status(201).json(await detailOf(record._id));
}, "Failed to offer the free inspection");

const withdrawInspection = handle(async (req, res) => {
  const record = await CustomerOnboarding.findById(req.params.id);
  if (!record) throw new Refusal(404, "NOT_FOUND", "This customer is not in the onboarding list");
  const actor = await actorOf(req);
  const reason = str(req.body?.reason, { maxLength: 300 }).trim();
  await freeInspection.withdraw({ customerId: record.customer_id, actor, reason });
  await recordAudit({
    req,
    action: "onboarding.inspection_withdraw",
    entityType: "Customer",
    entityId: record.customer_id,
    changes: { reason },
  });
  res.json(await detailOf(record._id));
}, "Failed to withdraw the offer");

module.exports = {
  offerInspection,
  withdrawInspection,
  list,
  summary,
  lookup,
  catalog,
  catalogModels,
  staff,
  create,
  detail,
  update,
  addNote,
  recordInvite,
  addVehicle,
  removeVehicle,
};
