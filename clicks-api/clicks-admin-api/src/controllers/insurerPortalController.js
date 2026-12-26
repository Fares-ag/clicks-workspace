/**
 * The insurance portal: what an insurer's own staff do (14 Dec 2026).
 *
 * Sign in, check a car's cover, open a case, follow its cases live, keep
 * the list of covered cars, and read the response report and the monthly
 * statement. Every answer is limited to the signed-in insurer's own rows.
 *
 * An opened case is a Lead: dispatch turns it into a job, as it does a
 * business's request. The shapes are in clicks-shared/services/insurerCases.js
 * and the cover rules in clicks-shared/services/insurerCover.js.
 */
const axios = require("axios");
const mongoose = require("mongoose");
const { generateAccessToken, comparePassword } = require("../utils/authUtils");
const { Insurer, InsurerUser, CoveredVehicle, CoverPlan, Job, Lead, Source } = require("../../../clicks-shared/models");
const { JOB_TYPES } = require("../../../clicks-shared/constants/jobTypes");
const { str, num, normaliseEmail } = require("../../../clicks-shared/utils/coerce");
const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");
const { currentTimezone, currentCurrency } = require("../../../clicks-shared/utils/countryContext");
const { startOfBusinessMonth } = require("../../../clicks-shared/utils/businessClock");
const cover = require("../../../clicks-shared/services/insurerCover");
const cases = require("../../../clicks-shared/services/insurerCases");
const rightsService = require("../../../clicks-shared/services/insurerRights");
const { recordInsurerActivity } = require("../../../clicks-shared/services/insurerActivity");

const TECH_POSITION = "currentLocation lastLocationAt";
const MAX_IMPORT_PER_REQUEST = 2000;

class Refusal extends Error {
  constructor(status, code, message, extra) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}
const refuse = (status, code, message, extra) => new Refusal(status, code, message, extra);

/** A refusal is the caller's mistake (always below 500), so it is answered, not reported. */
const isRefusal = (err) => err instanceof Refusal || Boolean(err && err.status && err.status < 500);
function answerRefusal(res, err) {
  return res.status(err.status).json({ code: err.code || "REFUSED", message: err.message, ...(err.extra || {}) });
}

/** Wraps a handler: a refusal becomes its answer, anything else a 500. */
function handler(fn) {
  return async (req, res) => {
    try {
      await fn(req, res);
    } catch (err) {
      if (isRefusal(err)) return answerRefusal(res, err);
      console.error("Insurer portal error:", err);
      captureHandledError(err, req);
      res.status(500).json({ code: "SERVER", message: "Something went wrong on our side. Try again." });
    }
  };
}

const zone = () => currentTimezone("Asia/Qatar");
const escapeRegex = (text) => String(text).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const validId = (id) => mongoose.isValidObjectId(id);

function termsOf(insurer) {
  return {
    coveredServices: insurer.coveredServices || [],
    visitLimit: insurer.visitLimit == null ? null : Number(insurer.visitLimit),
    towLimit: insurer.towLimit == null ? null : Number(insurer.towLimit),
    responseTargetMinutes: Number(insurer.responseTargetMinutes) || 60,
    contractStart: insurer.contractStart || null,
    contractEnd: insurer.contractEnd || null,
    hotline: insurer.hotline || "",
  };
}

async function carsOnCover(insurer, now = new Date()) {
  return CoveredVehicle.countDocuments({
    insurer_id: insurer._id,
    status: "active",
    coverStart: { $lte: now },
    coverEnd: { $gte: new Date(now.getTime() - 24 * 60 * 60 * 1000 + 1) },
  });
}

/** Our dispatch desk's number, for the portal's "call the desk" box. */
async function dispatchPhone() {
  try {
    return (await require("../../../clicks-shared/services/opsSettings").getSupportPhone()) || "";
  } catch {
    return "";
  }
}

async function profile(req) {
  const insurer = req.insurer;
  const user = req.insurerUser;
  return {
    dispatch_phone: await dispatchPhone(),
    user: {
      id: String(user._id),
      name: user.name,
      email: user.email,
      role: user.role,
      // The role's name for this kind of account, and what it may do (services/insurerRights.js).
      roleLabel: rightsService.roleLabel(user.role, rightsService.kindOf(insurer)),
      two_step: Boolean(user.twoStep?.enabledAt),
    },
    rights: rightsService.rightsOf(user.role),
    kind: rightsService.kindOf(insurer),
    two_step_required: Boolean(insurer.twoStepRequired),
    insurer: {
      id: String(insurer._id),
      name: insurer.name,
      // "dealer": a car dealership on the same portal, with its own words (clicks-insurance-web/src/terms.js).
      kind: insurer.kind === "dealer" ? "dealer" : "insurer",
      currency: currentCurrency("QAR"),
      timezone: zone(),
      cars_on_cover: await carsOnCover(insurer),
      ...termsOf(insurer),
    },
    job_types: JOB_TYPES,
  };
}

/**
 * POST /auth/login : now in insurerAccountController.js, with the pause after
 * five wrong passwords and two-step sign-in.
 */
const login = (req, res) => require("./insurerAccountController").login(req, res);

const me = handler(async (req, res) => {
  res.json(await profile(req));
});

/** GET /cover?q=<plate, policy number or phone>&jobType= */
const lookUpCover = handler(async (req, res) => {
  const q = str(req.query.q, { maxLength: 80 }).trim();
  const jobType = str(req.query.jobType, { maxLength: 60 }).trim() || undefined;
  if (q.length < 2) throw refuse(400, "MISSING", "Type a plate, a policy number or the driver's phone");
  const found = await cover.findForInsurer(req.insurer, q, { jobType });
  if (found.found) found.open_case = await openCaseOfVehicle(req.insurer, found.vehicle.id);
  res.json(found);
});

/** The car's case that is still open, if any: one car, one open case. */
async function openCaseOfVehicle(insurer, vehicleId) {
  const job = await Job.findOne({
    "insurer.insurer_id": insurer._id,
    "insurer.covered_vehicle_id": vehicleId,
    job_status: { $in: cases.OPEN_JOB_STATUSES },
  })
    .select("insurer.caseNumber")
    .lean();
  if (job) return { id: String(job._id), caseNumber: job.insurer?.caseNumber || "" };
  const lead = await Lead.findOne({
    "insurer.insurer_id": insurer._id,
    "insurer.covered_vehicle_id": vehicleId,
    status: { $in: cases.OPEN_LEAD_STATUSES },
  })
    .select("insurer.caseNumber")
    .lean();
  if (lead) return { id: String(lead._id), caseNumber: lead.insurer?.caseNumber || "" };
  return null;
}

/** "+97450000142" from what was typed; null when it is not a phone number. */
function phoneOf(raw, callingCode) {
  const text = String(raw || "").trim();
  const digits = text.replace(/\D/g, "");
  if (text.startsWith("+") || text.startsWith("00")) {
    const full = text.startsWith("00") ? digits.slice(2) : digits;
    return full.length >= 8 && full.length <= 15 ? `+${full}` : null;
  }
  const cc = String(callingCode || "+974").replace(/\D/g, "");
  if (digits.startsWith(cc) && digits.length > cc.length + 6) return `+${digits}`;
  if (digits.length >= 7 && digits.length <= 11) return `+${cc}${digits.replace(/^0+/, "")}`;
  return null;
}

async function sourceOf(insurer) {
  if (insurer.source) {
    const existing = await Source.findById(insurer.source);
    if (existing) return existing;
  }
  let source = await Source.findOne({ mainSourceName: "Insurance" });
  if (!source) {
    source = await Source.create({
      mainSourceName: "Insurance",
      isActive: true,
      subSources: [{ name: insurer.name }],
    });
  }
  insurer.source = source._id;
  await insurer.save();
  return source;
}

/** Tell the office a case came in: the same alert a business's request raises. */
async function alertDispatch(insurer, lead) {
  const notifyPath = "/api/sos/notify-business-lead";
  const body = {
    lead_id: String(lead._id),
    insurer_id: String(insurer._id),
    businessName: insurer.name,
    companyName: insurer.name,
    sourceLabel: "Insurance Portal",
    caseNumber: lead.insurer?.caseNumber || lead.dealerMove?.caseNumber || "",
    clientName: lead.clientName,
    clientMobileNumber: lead.clientMobileNumber,
    clientEmail: "",
    vehicle: {
      make: lead.vehicleMake || "Unknown",
      model: lead.vehicleModel || "Unknown",
      year: lead.vehicleYear || "—",
      plate: lead.licensePlate || "—",
    },
    location: { address: lead.location_label || lead.location || "" },
    issue: lead.inquiry || "",
    jobType: lead.serviceType || "",
    dateTime: lead.preferredDateTime,
    status: lead.status,
  };
  try {
    const secret = process.env.INTERNAL_API_SECRET;
    if (!secret) throw new Error("INTERNAL_API_SECRET missing");
    const base = process.env.CUSTOMER_TECH_API_URL || "http://localhost:5001";
    const answer = await axios.post(`${base}${notifyPath}`, body, {
      headers: { "x-internal-secret": secret },
      timeout: 8000,
      validateStatus: () => true,
    });
    if (answer.status >= 200 && answer.status < 300) return true;
    throw new Error(`Notify returned ${answer.status}`);
  } catch (err) {
    console.error("Insurer case: office not alerted at once:", err.message);
    try {
      const { enqueueOutboxEvent, OUTBOX_TYPES } = require("../../../clicks-shared/services/outboxWorker");
      await enqueueOutboxEvent(OUTBOX_TYPES.ADMIN_BUSINESS_JOB_NOTIFY, { targetPath: notifyPath, body });
    } catch (outboxErr) {
      console.error("Insurer case: alert not queued:", outboxErr.message);
    }
    return false;
  }
}

/**
 * A case as dispatch receives it: the lead, the office's alert and the
 * account's own alerts. Used when its staff open a case, and when a driver
 * scans the car's QR sticker (carStickersController.js). `asCase` false: an
 * ordinary request, for a car that is on no cover today.
 */
async function makeCaseLead({
  insurer, found, jobType, driverName, phone, point, place, what = "", note = "", claimNumber = "", openedBy = null, internalNotes = "", asCase = true,
}) {
  const source = await sourceOf(insurer);
  const caseNumber = asCase ? await cover.nextCaseNumber(insurer._id) : "";
  const lead = await Lead.create({
    countryCode: insurer.countryCode || "QA",
    clientName: driverName,
    clientMobileNumber: phone,
    inquiry: what || `${jobType}, sent by ${insurer.name}`,
    internalNotes,
    serviceType: jobType,
    timing: "immediate",
    preferredDateTime: new Date(),
    location: point ? `${point.lat}, ${point.lng}` : place,
    location_label: place,
    customer_note: note,
    vehicleMake: found.vehicle.vehicleMake,
    vehicleModel: found.vehicle.vehicleModel,
    vehicleYear: found.vehicle.vehicleYear,
    licensePlate: found.vehicle.plate,
    vinNumber: found.vehicle.vinNumber,
    source: source._id,
    subSource: insurer.name,
    status: "new",
    ...(asCase
      ? {
          insurer: {
            insurer_id: insurer._id,
            insurerName: insurer.name,
            caseNumber,
            opened_by: openedBy,
            covered_vehicle_id: found.vehicle.id,
            plate: found.vehicle.plate,
            policyNumber: found.vehicle.policyNumber,
            claimNumber,
            covered: found.covered,
            reason: found.covered ? "" : found.reason,
          },
        }
      : {}),
  });
  lead.$locals.officeAlerted = await alertDispatch(insurer, lead);
  // The insurer's own alerts: "case opened" (and "not covered"); never throws.
  if (asCase) await require("../../../clicks-shared/services/insurerAlerts").notifyCaseOpened(lead);
  return lead;
}

/**
 * POST /cases
 * { vehicle_id, jobType, driverName?, driverPhone, claimNumber?, place?, lat?, lng?,
 *   note?, what_happened?, send_uncovered? }
 */
const openCase = handler(async (req, res) => {
  const insurer = req.insurer;
  const b = req.body || {};
  const vehicleId = str(b.vehicle_id, { maxLength: 40 });
  const jobType = str(b.jobType, { maxLength: 60 }).trim();
  if (!validId(vehicleId)) throw refuse(400, "NO_CAR", "Check the car's cover first");
  if (!JOB_TYPES.includes(jobType)) throw refuse(400, "NO_SERVICE", "Choose what happened");

  const found = await cover.checkVehicleId(vehicleId, { jobType, insurerId: insurer._id });
  if (!found.found) throw refuse(404, "NO_CAR", "That car is not on your covered list");
  if (!found.covered && b.send_uncovered !== true) {
    throw refuse(409, "NOT_COVERED", found.reason_text || "This visit is not covered", { cover: found });
  }
  const already = await openCaseOfVehicle(insurer, found.vehicle.id);
  if (already) {
    throw refuse(409, "ALREADY_OPEN", `This car already has an open case, ${already.caseNumber}`, { open_case: already });
  }

  const driverName = str(b.driverName, { maxLength: 120 }).trim() || found.vehicle.holderName;
  if (!driverName) throw refuse(400, "NO_DRIVER", "Enter the driver's name");
  const phone = phoneOf(b.driverPhone || found.vehicle.holderPhone, req.country?.callingCode);
  if (!phone) throw refuse(400, "NO_PHONE", "Enter the driver's phone number, so the technician can call");

  const lat = num(b.lat, { min: -90, max: 90 });
  const lng = num(b.lng, { min: -180, max: 180 });
  const hasPin = lat != null && lng != null;
  const place = str(b.place, { maxLength: 500 }).trim();
  if (!hasPin && place.length < 3) {
    throw refuse(400, "NO_PLACE", "Say where the car is: mark it on the map or type the place");
  }

  const lead = await makeCaseLead({
    insurer,
    found,
    jobType,
    driverName,
    phone,
    point: hasPin ? { lat, lng } : null,
    place,
    what: str(b.what_happened, { maxLength: 500 }).trim(),
    note: str(b.note, { maxLength: 500 }).trim(),
    claimNumber: str(b.claimNumber, { maxLength: 80 }).trim(),
    openedBy: req.insurerUser._id,
  });
  const caseNumber = lead.insurer.caseNumber;
  const officeAlerted = lead.$locals.officeAlerted;
  await recordInsurerActivity(req, {
    action: "case.opened",
    details: { plate: found.vehicle.plate, service: jobType, covered: found.covered },
    target: { kind: "case", id: lead._id, name: caseNumber },
  });
  res.status(201).json({
    message: "Sent to Sanad. A technician is being found.",
    case: cases.caseFromLead(lead.toObject(), { reasons: cover.REASONS }),
    office_alerted: officeAlerted,
  });
});

async function openedByNames(list) {
  const ids = [...new Set(list.map((c) => c.opened_by).filter(Boolean))];
  if (!ids.length) return list;
  const users = await InsurerUser.find({ _id: { $in: ids } }).select("name").lean();
  const names = new Map(users.map((u) => [String(u._id), u.name]));
  return list.map((c) => ({ ...c, opened_by_name: names.get(c.opened_by) || "" }));
}

async function openCasesOf(insurer, now = new Date()) {
  const [jobs, leads] = await Promise.all([
    Job.find({ "insurer.insurer_id": insurer._id, job_status: { $in: cases.OPEN_JOB_STATUSES } })
      .select(cases.JOB_FIELDS)
      .populate("assignedTechnician", TECH_POSITION)
      .sort({ createdAt: -1 })
      .limit(300)
      .lean(),
    Lead.find({ "insurer.insurer_id": insurer._id, status: { $in: cases.OPEN_LEAD_STATUSES } })
      .select(cases.LEAD_FIELDS)
      .sort({ createdAt: -1 })
      .limit(100)
      .lean(),
  ]);
  const opts = { now, reasons: cover.REASONS };
  return [...leads.map((l) => cases.caseFromLead(l, opts)), ...jobs.map((j) => cases.caseFromJob(j, opts))].sort(
    (a, b) => new Date(b.requested_at) - new Date(a.requested_at)
  );
}

/** GET /cases/live : every open case, with positions, and today's arrival time. */
const liveCases = handler(async (req, res) => {
  const now = new Date();
  const tz = zone();
  const today = cases.dayBounds(tz, cases.dayKey(tz, now));
  const [open, todays] = await Promise.all([
    openCasesOf(req.insurer, now),
    Job.find({
      "insurer.insurer_id": req.insurer._id,
      job_status: { $ne: "cancelled" },
      createdAt: { $gte: today[0], $lte: today[1] },
    })
      .select("insurer.requested_at arrived_at createdAt")
      .lean(),
  ]);
  const arrivals = todays
    .map((j) => cases.minutesBetween(j.insurer?.requested_at || j.createdAt, j.arrived_at))
    .filter((v) => v != null);
  const onTheWay = open.filter((c) => c.status === "on_the_way");
  const etas = onTheWay.map((c) => c.eta_minutes).filter((v) => v != null);
  res.json({
    now,
    cases: open,
    summary: {
      open: open.length,
      waiting: open.filter((c) => c.status === "received").length,
      on_the_way: onTheWay.length,
      nearest_eta_minutes: etas.length ? Math.min(...etas) : null,
      on_site: open.filter((c) => c.status === "on_site").length,
      today_cases: todays.length,
      today_arrival_minutes: cases.median(arrivals),
    },
    target_minutes: Number(req.insurer.responseTargetMinutes) || 60,
  });
});

const LIST_STATUS = {
  open: { jobs: { $in: cases.OPEN_JOB_STATUSES }, leads: cases.OPEN_LEAD_STATUSES },
  completed: { jobs: "completed", leads: null },
  cancelled: { jobs: "cancelled", leads: ["lost"] },
};

function searchFilter(q) {
  const rx = new RegExp(escapeRegex(q), "i");
  const plateKey = cover.normalizePlate(q);
  const or = [
    { "insurer.caseNumber": rx },
    { "insurer.claimNumber": rx },
    { "insurer.policyNumber": rx },
    { clientName: rx },
    { licensePlate: rx },
  ];
  // "314827" finds the plate written "31 4827".
  if (plateKey.length >= 3) or.push({ licensePlate: new RegExp(plateKey.split("").map(escapeRegex).join("\\W*"), "i") });
  return or;
}

/** The jobs filter of a date range on the day the case was asked for. */
function rangeOf(req) {
  const tz = zone();
  const from = cases.dayBounds(tz, str(req.query.from, { maxLength: 10 }));
  const to = cases.dayBounds(tz, str(req.query.to, { maxLength: 10 }));
  if ((req.query.from && !from) || (req.query.to && !to)) throw refuse(400, "BAD_DATE", "Dates are written as 2026-12-31");
  if (from && to && to[1] < from[0]) throw refuse(400, "BAD_DATE", "The last day is before the first day");
  const created = {};
  if (from) created.$gte = from[0];
  if (to) created.$lte = to[1];
  return Object.keys(created).length ? created : null;
}

/** GET /cases?status=&q=&from=&to=&page=&limit= */
const listCases = handler(async (req, res) => {
  const insurer = req.insurer;
  const status = str(req.query.status, { maxLength: 20 }) || "all";
  const q = str(req.query.q, { maxLength: 80 }).trim();
  const page = Math.max(1, num(req.query.page, { integer: true }) || 1);
  const limit = Math.min(100, Math.max(1, num(req.query.limit, { integer: true }) || 25));
  const picked = LIST_STATUS[status];
  if (status !== "all" && !picked) throw refuse(400, "BAD_STATUS", "No such status");
  const created = rangeOf(req);

  const jobFilter = { "insurer.insurer_id": insurer._id };
  const leadFilter = { "insurer.insurer_id": insurer._id, status: { $in: [...cases.OPEN_LEAD_STATUSES, "lost"] } };
  if (picked) {
    jobFilter.job_status = picked.jobs;
    if (picked.leads) leadFilter.status = { $in: picked.leads };
  }
  if (created) {
    jobFilter.createdAt = created;
    leadFilter.createdAt = created;
  }
  if (q) {
    jobFilter.$or = searchFilter(q);
    leadFilter.$or = searchFilter(q);
  }
  const withLeads = !picked || !!picked.leads;

  const [jobs, jobTotal, leads] = await Promise.all([
    Job.find(jobFilter)
      .select(cases.JOB_FIELDS)
      .populate("assignedTechnician", TECH_POSITION)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Job.countDocuments(jobFilter),
    // Cases still waiting for dispatch are few and newest: all on page one.
    withLeads && page === 1
      ? Lead.find(leadFilter).select(cases.LEAD_FIELDS).sort({ createdAt: -1 }).limit(100).lean()
      : [],
  ]);
  const leadTotal = withLeads ? await Lead.countDocuments(leadFilter) : 0;
  const opts = { reasons: cover.REASONS };
  const rows = [...leads.map((l) => cases.caseFromLead(l, opts)), ...jobs.map((j) => cases.caseFromJob(j, opts))];
  res.json({
    cases: await openedByNames(rows),
    total: jobTotal + leadTotal,
    page,
    pages: Math.max(1, Math.ceil(jobTotal / limit)),
  });
});

/** GET /cases/:id : one case, with its car's cover today. */
const getCase = handler(async (req, res) => {
  const id = str(req.params.id, { maxLength: 40 });
  if (!validId(id)) throw refuse(404, "NOT_FOUND", "That case was not found");
  const insurer = req.insurer;
  const opts = { reasons: cover.REASONS };
  let found = null;
  let jobDoc = null;
  const job = await Job.findOne({ _id: id, "insurer.insurer_id": insurer._id })
    .select(cases.JOB_FIELDS)
    .populate("assignedTechnician", TECH_POSITION)
    .lean();
  if (job) {
    found = cases.caseFromJob(job, opts);
    jobDoc = job;
  } else {
    const lead = await Lead.findOne({ _id: id, "insurer.insurer_id": insurer._id }).select(cases.LEAD_FIELDS).lean();
    if (lead && lead.status === "converted" && lead.job_id) {
      // The case has moved on: the page follows it to its job.
      const moved = await Job.findOne({ _id: lead.job_id, "insurer.insurer_id": insurer._id })
        .select(cases.JOB_FIELDS)
        .populate("assignedTechnician", TECH_POSITION)
        .lean();
      if (moved) {
        found = cases.caseFromJob(moved, opts);
        jobDoc = moved;
      }
    } else if (lead) {
      found = cases.caseFromLead(lead, opts);
    }
  }
  if (!found) throw refuse(404, "NOT_FOUND", "That case was not found");
  [found] = await openedByNames([found]);

  const vehicleId = (job || {}).insurer?.covered_vehicle_id;
  let usage = null;
  let plan = null;
  let waiting = null;
  const carId = vehicleId || (await coveredVehicleOfCase(insurer, id));
  if (carId) {
    const c = await cover.checkVehicleId(carId, { insurerId: insurer._id });
    if (c.found) {
      usage = c.usage;
      plan = c.plan ? { id: c.plan.id, name: c.plan.name } : null;
      waiting = c.waiting || null;
    }
  }
  // Where the car is towed, which rule chose it and every change (services/towRules.js).
  if (jobDoc) {
    found.destination = require("../../../clicks-shared/services/towRules").shownDestination(jobDoc.insurer?.towDestination);
  }
  // Proof of the job (signature, photos) of a finished case: shapes in services/jobProof.js.
  if (found.kind === "job" && found.status === "completed") {
    found.proof = await require("../../../clicks-shared/services/jobProof").loadProofForInsurer(found.id, insurer._id);
  }
  // The driver's tracking link: when it was texted, never the link itself (services/insurerTrackLinks.js).
  if (found.kind === "job") {
    found.trackLink = await require("../../../clicks-shared/services/insurerTrackLinks").trackInfoOf(found.id);
  }
  res.json({
    now: new Date(),
    case: found,
    usage,
    plan,
    waiting,
    target_minutes: Number(insurer.responseTargetMinutes) || 60,
  });
});

async function coveredVehicleOfCase(insurer, id) {
  const lead = await Lead.findOne({ _id: id, "insurer.insurer_id": insurer._id })
    .select("insurer.covered_vehicle_id job_id")
    .lean();
  return lead?.insurer?.covered_vehicle_id || null;
}

// ---------------------------------------------------------------- covered cars

const DAY_MS = 24 * 60 * 60 * 1000;

function carStatus(vehicle, used, insurer, now) {
  if (vehicle.status !== "active") return { key: "off", text: "Taken off cover" };
  if (now < new Date(vehicle.coverStart)) return { key: "soon", text: "Not started" };
  const end = cover.endOfDay(vehicle.coverEnd);
  if (now > end) return { key: "ended", text: "Ended" };
  if (insurer.visitLimit != null && used >= Number(insurer.visitLimit)) return { key: "used", text: "Visits used" };
  const daysLeft = Math.ceil((end.getTime() - now.getTime()) / DAY_MS);
  if (daysLeft <= 30) return { key: "ending", text: daysLeft <= 1 ? "Ends today" : `Ends in ${daysLeft} days` };
  return { key: "on", text: "On cover" };
}

/** Covered, uncancelled visits of these cars, counted inside each car's dates. */
async function usageOfCars(insurer, vehicles) {
  const used = new Map(vehicles.map((v) => [String(v._id), { visits: 0, tows: 0 }]));
  if (!vehicles.length) return used;
  const jobs = await Job.find({
    "insurer.insurer_id": insurer._id,
    "insurer.covered_vehicle_id": { $in: vehicles.map((v) => v._id) },
    "insurer.covered": true,
    job_status: { $ne: "cancelled" },
  })
    .select("insurer.covered_vehicle_id jobType createdAt")
    .lean();
  const byId = new Map(vehicles.map((v) => [String(v._id), v]));
  for (const job of jobs) {
    const key = String(job.insurer.covered_vehicle_id);
    const v = byId.get(key);
    if (!v) continue;
    const at = new Date(job.createdAt);
    if (at < new Date(v.coverStart) || at > cover.endOfDay(v.coverEnd)) continue;
    const u = used.get(key);
    u.visits += 1;
    if (cover.isTow(job.jobType)) u.tows += 1;
  }
  return used;
}

function carRow(vehicle, used, insurer, now) {
  const u = used.get(String(vehicle._id)) || { visits: 0, tows: 0 };
  return {
    id: String(vehicle._id),
    plate: vehicle.plate,
    policyNumber: vehicle.policyNumber || "",
    holderName: vehicle.holderName || "",
    holderPhone: vehicle.holderPhone || "",
    car: [vehicle.vehicleMake, vehicle.vehicleModel, vehicle.vehicleYear].filter(Boolean).join(" "),
    vehicleMake: vehicle.vehicleMake || "",
    vehicleModel: vehicle.vehicleModel || "",
    vehicleYear: vehicle.vehicleYear || null,
    vinNumber: vehicle.vinNumber || "",
    coverStart: vehicle.coverStart,
    coverEnd: vehicle.coverEnd,
    visits: u.visits,
    tows: u.tows,
    status: carStatus(vehicle, u.visits, insurer, now),
  };
}

function carsFilter(insurer, { q, show, now }) {
  const filter = { insurer_id: insurer._id };
  const soon = new Date(now.getTime() + 30 * DAY_MS);
  const startOfToday = new Date(now.getTime() - DAY_MS + 1);
  if (show === "on") Object.assign(filter, { status: "active", coverStart: { $lte: now }, coverEnd: { $gte: startOfToday } });
  if (show === "ending") Object.assign(filter, { status: "active", coverStart: { $lte: now }, coverEnd: { $gte: startOfToday, $lte: soon } });
  if (show === "ended") Object.assign(filter, { status: "active", coverEnd: { $lt: startOfToday } });
  if (show === "off") filter.status = "cancelled";
  if (q) {
    const rx = new RegExp(escapeRegex(q), "i");
    const or = [{ policyNumber: rx }, { holderName: rx }, { holderPhone: rx }, { plate: rx }];
    const key = cover.normalizePlate(q);
    if (key.length >= 2) or.push({ plateKey: new RegExp(`^${escapeRegex(key)}`) });
    // A dealership also searches its cars by VIN (any part) and invoice number.
    if (insurer.kind === "dealer") {
      const vin = require("../../../clicks-shared/services/dealerCover").normalizeVin(q);
      if (vin.length >= 4) or.push({ vinKey: new RegExp(escapeRegex(vin)) });
      or.push({ invoiceNumber: rx });
    }
    filter.$or = or;
  }
  return filter;
}

/** How many of the insurer's cars on cover have used every visit. */
async function carsWithNoVisitsLeft(insurer, now) {
  if (insurer.visitLimit == null) return 0;
  const limit = Number(insurer.visitLimit);
  const busy = await Job.aggregate([
    { $match: { "insurer.insurer_id": insurer._id, "insurer.covered": true, job_status: { $ne: "cancelled" } } },
    { $group: { _id: "$insurer.covered_vehicle_id", n: { $sum: 1 } } },
    { $match: { n: { $gte: Math.max(1, limit) } } },
    { $limit: 2000 },
  ]);
  if (!busy.length) return 0;
  const vehicles = await CoveredVehicle.find({
    _id: { $in: busy.map((b) => b._id) },
    insurer_id: insurer._id,
    status: "active",
    coverStart: { $lte: now },
    coverEnd: { $gte: new Date(now.getTime() - DAY_MS + 1) },
  }).lean();
  const used = await usageOfCars(insurer, vehicles);
  return vehicles.filter((v) => used.get(String(v._id)).visits >= limit).length;
}

/** GET /cars?q=&show=&page=&limit= */
const listCars = handler(async (req, res) => {
  const insurer = req.insurer;
  const now = new Date();
  const q = str(req.query.q, { maxLength: 80 }).trim();
  const show = str(req.query.show, { maxLength: 12 }) || "all";
  const page = Math.max(1, num(req.query.page, { integer: true }) || 1);
  const limit = Math.min(100, Math.max(1, num(req.query.limit, { integer: true }) || 25));
  const dealerCover = require("../../../clicks-shared/services/dealerCover");
  // A dealership's Sales login sees its own showroom's cars.
  const filter = { ...carsFilter(insurer, { q, show, now }), ...dealerCover.carScope(insurer, req.insurerUser) };
  const monthStart = startOfBusinessMonth(zone(), now);

  const [vehicles, total, onCover, added, ending, lastUpload, noVisitsLeft] = await Promise.all([
    CoveredVehicle.find(filter)
      .sort({ updatedAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    CoveredVehicle.countDocuments(filter),
    carsOnCover(insurer, now),
    CoveredVehicle.countDocuments({ insurer_id: insurer._id, createdAt: { $gte: monthStart } }),
    CoveredVehicle.countDocuments(carsFilter(insurer, { show: "ending", now })),
    CoveredVehicle.findOne({ insurer_id: insurer._id }).sort({ updatedAt: -1 }).select("updatedAt added_by").lean(),
    carsWithNoVisitsLeft(insurer, now),
  ]);
  const used = await usageOfCars(insurer, vehicles);
  res.json({
    cars: await dealerCover.decorateCarRows(insurer, vehicles.map((v) => carRow(v, used, insurer, now)), vehicles),
    total,
    page,
    pages: Math.max(1, Math.ceil(total / limit)),
    visitLimit: insurer.visitLimit == null ? null : Number(insurer.visitLimit),
    towLimit: insurer.towLimit == null ? null : Number(insurer.towLimit),
    summary: {
      on_cover: onCover,
      added_this_month: added,
      ending_soon: ending,
      no_visits_left: noVisitsLeft,
      last_change_at: lastUpload?.updatedAt || null,
    },
  });
});

/** POST /cars/import { rows: [{ plate, policyNumber, holderName, holderPhone, make, model, year, vin, coverStart, coverEnd }] } */
const importCars = handler(async (req, res) => {
  const rows = Array.isArray(req.body?.rows) ? req.body.rows : null;
  if (!rows || !rows.length) throw refuse(400, "NO_ROWS", "The list is empty");
  if (rows.length > MAX_IMPORT_PER_REQUEST) {
    throw refuse(400, "TOO_MANY", `Send at most ${MAX_IMPORT_PER_REQUEST} cars at a time`);
  }
  const fileName = str(req.body?.fileName, { maxLength: 200 });
  const result = await cover.importVehicles(req.insurer, rows, { addedBy: req.insurerUser.name, via: "portal", fileName });
  await recordInsurerActivity(req, {
    action: "cars.imported",
    details: { rows: rows.length, added: result.added, updated: result.updated, rejected: (result.rejected || []).length },
  });
  res.json(result);
});

/** POST /cars : one car, typed in. A plate already on the list is updated. */
const addCar = handler(async (req, res) => {
  const cleaned = cover.cleanVehicleRow(req.body || {}, req.insurer);
  if (cleaned.error) throw refuse(400, "BAD_CAR", cleaned.error);
  const result = await cover.importVehicles(req.insurer, [req.body], { addedBy: req.insurerUser.name });
  if (result.rejected.length) throw refuse(400, "BAD_CAR", result.rejected[0].reason);
  const vehicle = await CoveredVehicle.findOne({ insurer_id: req.insurer._id, plateKey: cleaned.value.plateKey }).lean();
  const used = await usageOfCars(req.insurer, [vehicle]);
  await recordInsurerActivity(req, {
    action: result.added ? "cars.added" : "cars.changed",
    target: { kind: "car", id: vehicle?._id, name: vehicle?.plate },
  });
  res.status(result.added ? 201 : 200).json({ ...result, car: carRow(vehicle, used, req.insurer, new Date()) });
});

async function ownCar(req) {
  const id = str(req.params.id, { maxLength: 40 });
  if (!validId(id)) throw refuse(404, "NOT_FOUND", "That car was not found");
  const vehicle = await CoveredVehicle.findOne({ _id: id, insurer_id: req.insurer._id });
  if (!vehicle) throw refuse(404, "NOT_FOUND", "That car was not found");
  return vehicle;
}

/** POST /cars/:id/cancel : take a car off cover from now. Its past cases stay. */
const cancelCar = handler(async (req, res) => {
  const vehicle = await ownCar(req);
  if (vehicle.status !== "cancelled") {
    vehicle.status = "cancelled";
    vehicle.cancelled_at = new Date();
    await vehicle.save();
    await recordInsurerActivity(req, { action: "cars.cancelled", target: { kind: "car", id: vehicle._id, name: vehicle.plate } });
  }
  const used = await usageOfCars(req.insurer, [vehicle]);
  res.json({ car: carRow(vehicle.toObject(), used, req.insurer, new Date()) });
});

/** POST /cars/:id/restore : put a car back on cover. */
const restoreCar = handler(async (req, res) => {
  const vehicle = await ownCar(req);
  const wasOff = vehicle.status !== "active";
  vehicle.status = "active";
  vehicle.cancelled_at = null;
  await vehicle.save();
  if (wasOff) await recordInsurerActivity(req, { action: "cars.restored", target: { kind: "car", id: vehicle._id, name: vehicle.plate } });
  const used = await usageOfCars(req.insurer, [vehicle]);
  res.json({ car: carRow(vehicle.toObject(), used, req.insurer, new Date()) });
});

// ---------------------------------------------------------------- Excel files

function sendWorkbook(res, filename, sheets) {
  const XLSX = require("xlsx");
  const book = XLSX.utils.book_new();
  for (const { name, rows, widths } of sheets) {
    const sheet = XLSX.utils.aoa_to_sheet(rows);
    if (widths) sheet["!cols"] = widths.map((wch) => ({ wch }));
    XLSX.utils.book_append_sheet(book, sheet, name.slice(0, 31));
  }
  const buffer = XLSX.write(book, { type: "buffer", bookType: "xlsx" });
  res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  res.send(buffer);
}

/** Text that a spreadsheet must never read as a formula. */
const cell = (v) => {
  const text = v == null ? "" : String(v);
  return /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
};
const dayText = (d) => (d ? cases.dayKey(zone(), d) : "");
const timeText = (d) => {
  if (!d) return "";
  const { wallClock } = require("../../../clicks-shared/utils/businessClock");
  const w = wallClock(zone(), new Date(d));
  return `${dayText(d)} ${String(w.hour).padStart(2, "0")}:${String(w.minute).padStart(2, "0")}`;
};
const slug = (name) => String(name).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "insurer";

const CAR_COLUMNS = ["Plate", "Policy number", "Policyholder", "Phone", "Make", "Model", "Year", "VIN", "Cover starts", "Cover ends", "Plan"];

/** GET /cars/export : the whole list as an Excel file, in the upload's own columns. */
const exportCars = handler(async (req, res) => {
  const insurer = req.insurer;
  const now = new Date();
  const vehicles = await CoveredVehicle.find({ insurer_id: insurer._id }).sort({ plateKey: 1 }).limit(50000).lean();
  const used = await usageOfCars(insurer, vehicles);
  const planRows = await CoverPlan.find({ insurer_id: insurer._id }).select("name").lean();
  const planNames = new Map(planRows.map((p) => [String(p._id), p.name]));
  const rows = [[...CAR_COLUMNS, "Visits used", "Tows used", "Status"]];
  for (const v of vehicles) {
    const r = carRow(v, used, insurer, now);
    rows.push([
      cell(v.plate), cell(v.policyNumber), cell(v.holderName), cell(v.holderPhone), cell(v.vehicleMake),
      cell(v.vehicleModel), v.vehicleYear || "", cell(v.vinNumber), dayText(v.coverStart), dayText(v.coverEnd),
      cell(v.plan_id ? planNames.get(String(v.plan_id)) || "" : ""),
      r.visits, r.tows, r.status.text,
    ]);
  }
  await recordInsurerActivity(req, { action: "export.cars", details: { rows: vehicles.length } });
  sendWorkbook(res, `covered-cars-${slug(insurer.name)}-${dayText(now)}.xlsx`, [
    { name: "Covered cars", rows, widths: [12, 20, 26, 16, 14, 16, 8, 20, 13, 13, 12, 11, 10, 16] },
  ]);
});

/** GET /cars/template : an empty list with the columns an upload needs. */
const carsTemplate = handler(async (_req, res) => {
  sendWorkbook(res, "covered-cars-template.xlsx", [
    {
      name: "Covered cars",
      rows: [CAR_COLUMNS, ["31 4827", "MP-2026-000001", "Example Name", "+974 5000 0000", "Toyota", "Land Cruiser", 2023, "", "2026-01-15", "2027-01-14", ""]],
      widths: [12, 20, 26, 16, 14, 16, 8, 20, 13, 13, 12],
    },
  ]);
});

// ---------------------------------------------------------------- reports

/** The days a report covers: what was asked, else this month so far. */
function reportDays(req, now = new Date()) {
  const tz = zone();
  const today = cases.dayKey(tz, now);
  const fromKey = str(req.query.from, { maxLength: 10 }) || `${today.slice(0, 8)}01`;
  const toKey = str(req.query.to, { maxLength: 10 }) || today;
  const from = cases.dayBounds(tz, fromKey);
  const to = cases.dayBounds(tz, toKey);
  if (!from || !to) throw refuse(400, "BAD_DATE", "Dates are written as 2026-12-31");
  if (to[1] < from[0]) throw refuse(400, "BAD_DATE", "The last day is before the first day");
  if (to[1].getTime() - from[0].getTime() > 400 * DAY_MS) throw refuse(400, "BAD_DATE", "Choose a year or less");
  return { tz, fromKey, toKey, from: from[0], to: to[1] };
}

async function reportCases(insurer, days) {
  const jobs = await Job.find({
    "insurer.insurer_id": insurer._id,
    createdAt: { $gte: days.from, $lte: days.to },
  })
    .select(cases.JOB_FIELDS)
    .sort({ createdAt: 1 })
    .limit(20000)
    .lean();
  return jobs.map((j) => cases.caseFromJob({ ...j, assignedTechnician: null }, { reasons: cover.REASONS }));
}

/** GET /reports?from=&to= */
const reports = handler(async (req, res) => {
  const days = reportDays(req);
  const list = await reportCases(req.insurer, days);
  res.json({
    from: days.fromKey,
    to: days.toKey,
    ...cases.buildReport(list, {
      targetMinutes: Number(req.insurer.responseTargetMinutes) || 60,
      timezone: days.tz,
    }),
    // A dealership's breakdowns and cars ending soon (services/dealerReports.js); an insurer's report is unchanged.
    ...(req.insurer.kind === "dealer" ? await require("../../../clicks-shared/services/dealerReports").reportExtras(req.insurer, days) : {}),
  });
});

/** GET /reports/export?from=&to= : every case of the days, one row each. */
const exportReport = handler(async (req, res) => {
  const days = reportDays(req);
  const list = await reportCases(req.insurer, days);
  const rows = [[
    "Case", "Asked for", "Plate", "Policy number", "Your claim", "Service", "Status", "Covered",
    "Accepted", "Arrived", "Completed", "Minutes to arrive",
  ]];
  for (const c of list) {
    rows.push([
      cell(c.caseNumber), timeText(c.requested_at), cell(c.plate), cell(c.policyNumber), cell(c.claimNumber),
      cell(c.service), c.status_text, c.covered ? "Yes" : "No", timeText(c.accepted_at), timeText(c.arrived_at),
      timeText(c.completed_at), c.arrival_minutes == null ? "" : c.arrival_minutes,
    ]);
  }
  await recordInsurerActivity(req, { action: "export.report", details: { from: days.fromKey, to: days.toKey, rows: list.length } });
  sendWorkbook(res, `cases-${slug(req.insurer.name)}-${days.fromKey}-to-${days.toKey}.xlsx`, [
    { name: "Cases", rows, widths: [12, 17, 12, 20, 16, 20, 20, 9, 17, 17, 17, 16] },
  ]);
});

// ---------------------------------------------------------------- statement

async function statementOf(req) {
  const insurer = req.insurer;
  const tz = zone();
  const now = new Date();
  const monthKey = str(req.query.month, { maxLength: 7 }) || cases.dayKey(tz, now).slice(0, 7);
  const month = cases.monthBounds(tz, monthKey);
  if (!month) throw refuse(400, "BAD_MONTH", "A month is written as 2026-12");
  const [completedJobs, cancelled, carsStarted] = await Promise.all([
    Job.find({
      "insurer.insurer_id": insurer._id,
      job_status: "completed",
      completed_at: { $gte: month.from, $lte: month.to },
    })
      .select(cases.JOB_FIELDS)
      .limit(20000)
      .lean(),
    Job.countDocuments({
      "insurer.insurer_id": insurer._id,
      job_status: "cancelled",
      createdAt: { $gte: month.from, $lte: month.to },
    }),
    CoveredVehicle.countDocuments({
      insurer_id: insurer._id,
      coverStart: { $gte: month.from, $lte: month.to },
    }),
  ]);
  const completed = completedJobs.map((j) => cases.caseFromJob({ ...j, assignedTechnician: null }));
  const statement = cases.buildStatement({ insurer, completed, cancelled, carsStarted, currency: currentCurrency("QAR") });
  // A dealership: one line per car enrolled at its plan's price, plus visits outside a plan (services/dealerReports.js).
  if (insurer.kind === "dealer") {
    Object.assign(statement, await require("../../../clicks-shared/services/dealerReports").dealerStatement(insurer, { month, statement, completedJobs }));
  }
  return {
    month: monthKey,
    first_day: month.first,
    last_day: month.last,
    // A month is open until its last day has passed.
    open: now <= month.to,
    ...statement,
  };
}

/** GET /statement?month=2026-12 */
const statement = handler(async (req, res) => {
  res.json(await statementOf(req));
});

/** GET /statement/export?month= */
const exportStatement = handler(async (req, res) => {
  const s = await statementOf(req);
  const summary = [
    [`${req.insurer.name}: statement for ${s.month}${s.open ? " (month still open)" : ""}`],
    [],
    ["Item", "Number", `Rate (${s.currency})`, `Amount (${s.currency})`],
    ...s.lines.map((l) => [l.item, l.number, l.rate, l.amount]),
    ["Total", "", "", s.total],
    [],
    ["Not covered (paid by the driver)", s.not_covered],
    ["Cancelled (not charged)", s.cancelled],
  ];
  const rows = [["Case", "Completed", "Plate", "Policy number", "Your claim", "Service", "Minutes to arrive", `Amount (${s.currency})`]];
  for (const c of s.cases) {
    rows.push([
      cell(c.caseNumber), timeText(c.completed_at), cell(c.plate), cell(c.policyNumber), cell(c.claimNumber),
      cell(c.service), c.arrival_minutes == null ? "" : c.arrival_minutes, c.amount,
    ]);
  }
  await recordInsurerActivity(req, { action: "export.statement", details: { month: s.month } });
  sendWorkbook(res, `statement-${slug(req.insurer.name)}-${s.month}.xlsx`, [
    { name: "Summary", rows: summary, widths: [36, 10, 14, 16] },
    { name: "Cases", rows, widths: [12, 17, 12, 20, 16, 20, 16, 14] },
    // A dealership's statement: its cars enrolled in the month, one row each.
    ...(s.cars ? [require("../../../clicks-shared/services/dealerReports").carsSheet(s, { cell, dayText })] : []),
    ...(s.moves?.length ? [require("../../../clicks-shared/services/dealerReports").movesSheet(s, { cell, timeText })] : []),
  ]);
});

module.exports = {
  login,
  me,
  lookUpCover,
  openCase,
  liveCases,
  listCases,
  getCase,
  listCars,
  importCars,
  addCar,
  cancelCar,
  restoreCar,
  exportCars,
  carsTemplate,
  reports,
  exportReport,
  statement,
  exportStatement,
  // For the admin side, which shows an insurer's cars the same way.
  carRow,
  usageOfCars,
  carsFilter,
  handler,
  refuse,
  // For the QR sticker's request and a dealership's car moves.
  alertDispatch,
  makeCaseLead,
  phoneOf,
  sourceOf,
  // For the sign-in answer (insurerAccountController.js).
  profile,
};
