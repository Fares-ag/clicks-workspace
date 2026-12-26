/**
 * The dealership side of the insurance portal (15 Dec 2026).
 *
 * A car dealership is an Insurer with kind "dealer" (see
 * clicks-shared/services/dealerCover.js). On top of everything an insurer
 * does on the portal, its staff:
 *   - read their cover plans (Sanad sets them; the price is a commercial term);
 *   - keep their showrooms and service centres (Head office);
 *   - enrol a car at handover, before it has a plate (Sales, Head office);
 *   - follow the cars towed to their service centres and mark each one
 *     received, ready and returned (After-sales, Head office).
 * Every answer is limited to the signed-in dealership's own rows, and never
 * names the technician or shows a price the customer paid or Sanad's costs.
 */
const axios = require("axios");
const mongoose = require("mongoose");
const { CoveredVehicle, CoverPlan, DealerBranch, InsurerUser, Job } = require("../../../clicks-shared/models");
const { str, num } = require("../../../clicks-shared/utils/coerce");
const { recordInsurerActivity } = require("../../../clicks-shared/services/insurerActivity");
const dealer = require("../../../clicks-shared/services/dealerCover");
const cover = require("../../../clicks-shared/services/insurerCover");
const cases = require("../../../clicks-shared/services/insurerCases");
const { handler, refuse } = require("./insurerPortalController");
const { can } = require("../../../clicks-shared/services/insurerRights");

const TECH_POSITION = "currentLocation lastLocationAt";
const validId = (id) => mongoose.isValidObjectId(id);
const DAY_MS = 24 * 60 * 60 * 1000;

/** Only a dealership's logins reach these pages. */
function dealerOnly(req) {
  if (!dealer.isDealer(req.insurer)) throw refuse(404, "NOT_DEALER", "This is for dealerships only");
}

function brandsOf(value) {
  const list = Array.isArray(value) ? value : String(value || "").split(",");
  return [...new Set(list.map((b) => str(b, { maxLength: 60 }).trim()).filter(Boolean))].slice(0, 40);
}

// ---------------------------------------------------------------- plans (read only)

/** GET /plans : the account's cover plans (a dealership's, or an insurer's Silver, Gold). Sanad sets them on the admin site. */
const listPlans = handler(async (req, res) => {
  const plans = await CoverPlan.find({ insurer_id: req.insurer._id }).sort({ isActive: -1, name: 1 }).lean();
  // The price per car is a commercial term: Head office only.
  const withPrice = can(req.insurerUser && req.insurerUser.role, "branches.manage");
  res.json({ plans: plans.map((p) => dealer.shownPlan(p, { withPrice })) });
});

// ---------------------------------------------------------------- branches

/** GET /branches?type= : showrooms and service centres. */
const listBranches = handler(async (req, res) => {
  dealerOnly(req);
  const type = str(req.query.type, { maxLength: 20 });
  const filter = { insurer_id: req.insurer._id };
  if (type === "showroom" || type === "service_centre") filter.type = type;
  const headOffice = can(req.insurerUser && req.insurerUser.role, "branches.manage");
  const [branches, logins] = await Promise.all([
    DealerBranch.find(filter).sort({ isActive: -1, type: 1, name: 1 }).lean(),
    InsurerUser.find({ insurer_id: req.insurer._id }).select("name role branch_id isActive").sort({ name: 1 }).lean(),
  ]);
  const count = new Map();
  for (const l of logins) if (l.branch_id) count.set(String(l.branch_id), (count.get(String(l.branch_id)) || 0) + 1);
  res.json({
    branches: branches.map((b) => ({ ...dealer.shownBranch(b), logins: count.get(String(b._id)) || 0 })),
    // Head office also sees who works where, to move a login between branches.
    ...(headOffice
      ? {
          people: logins.map((l) => ({
            id: String(l._id),
            name: l.name,
            role: l.role,
            isActive: l.isActive !== false,
            branch_id: l.branch_id ? String(l.branch_id) : null,
          })),
        }
      : {}),
  });
});

function branchFields(body, { creating } = {}) {
  const out = {};
  if (creating || body.type !== undefined) {
    if (!["showroom", "service_centre"].includes(body.type)) throw refuse(400, "BAD_TYPE", "Choose showroom or service centre");
    out.type = body.type;
  }
  if (creating || body.name !== undefined) {
    const name = str(body.name, { maxLength: 160 }).trim();
    if (!name) throw refuse(400, "MISSING", "The branch needs a name");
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
      if (lat == null || lng == null) throw refuse(400, "BAD_PLACE", "Mark the branch on the map, or leave its place empty");
      out.location = { lat, lng };
    }
  }
  return out;
}

/** POST /branches */
const addBranch = handler(async (req, res) => {
  dealerOnly(req);
  const fields = branchFields(req.body || {}, { creating: true });
  const branch = await DealerBranch.create({ ...fields, insurer_id: req.insurer._id, countryCode: req.insurer.countryCode || "QA" });
  await recordInsurerActivity(req, {
    action: "branches.added",
    target: { kind: "branch", id: branch._id, name: branch.name },
    summary: `Added the ${branch.type === "showroom" ? "showroom" : "service centre"} ${branch.name}`,
  });
  res.status(201).json({ branch: dealer.shownBranch(branch.toObject()) });
});

async function ownBranch(req, id) {
  if (!validId(id)) throw refuse(404, "NOT_FOUND", "That branch was not found");
  const branch = await DealerBranch.findOne({ _id: id, insurer_id: req.insurer._id });
  if (!branch) throw refuse(404, "NOT_FOUND", "That branch was not found");
  return branch;
}

/** PATCH /branches/:id */
const changeBranch = handler(async (req, res) => {
  dealerOnly(req);
  const branch = await ownBranch(req, str(req.params.id, { maxLength: 40 }));
  const fields = branchFields(req.body || {});
  Object.assign(branch, fields);
  await branch.save();
  await recordInsurerActivity(req, {
    action: "branches.changed",
    target: { kind: "branch", id: branch._id, name: branch.name },
    details: { fields: Object.keys(fields) },
    summary: `Changed the branch ${branch.name}`,
  });
  res.json({ branch: dealer.shownBranch(branch.toObject()) });
});

/** PUT /logins/:userId/branch { branch_id | null } : a login's showroom or service centre. */
const setLoginBranch = handler(async (req, res) => {
  dealerOnly(req);
  const userId = str(req.params.userId, { maxLength: 40 });
  if (!validId(userId)) throw refuse(404, "NOT_FOUND", "That login was not found");
  const user = await InsurerUser.findOne({ _id: userId, insurer_id: req.insurer._id });
  if (!user) throw refuse(404, "NOT_FOUND", "That login was not found");
  let branch = null;
  if (req.body?.branch_id) branch = await ownBranch(req, str(req.body.branch_id, { maxLength: 40 }));
  user.branch_id = branch ? branch._id : null;
  await user.save();
  await recordInsurerActivity(req, {
    action: "team.branch_set",
    target: { kind: "login", id: user._id, name: user.name },
    summary: branch ? `Put ${user.name} at ${branch.name}` : `${user.name} now sees every branch`,
  });
  res.json({ user: { id: String(user._id), name: user.name, branch_id: branch ? String(branch._id) : null } });
});

// ---------------------------------------------------------------- enrol at handover

/** GET /enrol/options : what the enrol form chooses from. */
const enrolOptions = handler(async (req, res) => {
  dealerOnly(req);
  const [plans, showrooms] = await Promise.all([
    CoverPlan.find({ insurer_id: req.insurer._id, isActive: true }).sort({ name: 1 }).lean(),
    DealerBranch.find({ insurer_id: req.insurer._id, type: "showroom", isActive: true }).sort({ name: 1 }).lean(),
  ]);
  const user = req.insurerUser;
  res.json({
    plans: plans.map((p) => dealer.shownPlan(p)),
    showrooms: showrooms.map((b) => dealer.shownBranch(b)),
    // Sales enrol at their own showroom.
    my_branch_id: user.role === "sales" && user.branch_id ? String(user.branch_id) : null,
    today: dealer.todayKeyDate().toISOString().slice(0, 10),
    welcome_text_available: dealer.welcomeTextAllowed(req.insurer),
  });
});

/** The welcome text goes through the technician API, which sends every text. */
async function sendWelcomeViaTechApi(body) {
  const path = "/api/internal/dealer-welcome-text";
  try {
    const secret = process.env.INTERNAL_API_SECRET;
    if (!secret) throw new Error("INTERNAL_API_SECRET missing");
    const base = process.env.CUSTOMER_TECH_API_URL || "http://localhost:5001";
    const answer = await axios.post(`${base}${path}`, body, {
      headers: { "x-internal-secret": secret },
      timeout: 8000,
      validateStatus: () => true,
    });
    if (answer.status >= 200 && answer.status < 300) return "sent";
    throw new Error(`Welcome text returned ${answer.status}`);
  } catch (err) {
    console.error("Dealer welcome text not sent at once:", err.message);
    try {
      const { enqueueOutboxEvent, OUTBOX_TYPES } = require("../../../clicks-shared/services/outboxWorker");
      await enqueueOutboxEvent(OUTBOX_TYPES.TECH_API_NOTIFY, { path, body });
      return "queued";
    } catch (outboxErr) {
      console.error("Dealer welcome text not queued:", outboxErr.message);
      return "failed";
    }
  }
}

/**
 * POST /enrol
 * { vin, make, model, year?, holderName, holderPhone, invoiceNumber?, handoverDate?,
 *   plan_id?, plate?, branch_id?, send_welcome_text? }
 */
const enrol = handler(async (req, res) => {
  dealerOnly(req);
  const { vehicle, plan } = await dealer.enrolCar(req.insurer, req.insurerUser, req.body || {});

  let welcomeText = "not_asked";
  if (req.body?.send_welcome_text === true) {
    if (!dealer.welcomeTextAllowed(req.insurer)) {
      welcomeText = "off";
    } else {
      const body = {
        to: vehicle.holderPhone,
        dealerName: req.insurer.name,
        coverEnd: vehicle.coverEnd,
        appLink: process.env.CUSTOMER_APP_LINK || "",
      };
      // Tests replace the sender with app.set("sendDealerWelcomeText").
      const send = req.app.get("sendDealerWelcomeText") || sendWelcomeViaTechApi;
      try {
        welcomeText = (await send(body)) || "sent";
      } catch (err) {
        console.error("Dealer welcome text failed:", err.message);
        welcomeText = "failed";
      }
    }
  }

  await recordInsurerActivity(req, {
    action: "cars.enrolled",
    target: { kind: "car", id: vehicle._id, name: dealer.plateOrVin(vehicle) },
    details: { plan: plan ? plan.name : "", welcome_text: welcomeText },
    summary: `Enrolled ${[vehicle.vehicleMake, vehicle.vehicleModel].filter(Boolean).join(" ")} ${dealer.plateOrVin(vehicle)}`.trim(),
  });

  const used = new Map([[String(vehicle._id), { visits: 0, tows: 0 }]]);
  const { carRow } = require("./insurerPortalController");
  const [row] = await dealer.decorateCarRows(req.insurer, [carRow(vehicle, used, req.insurer, new Date())], [vehicle]);
  res.status(201).json({
    message: "Enrolled. The car is covered from today.",
    car: row,
    plan: plan ? dealer.shownPlan(plan) : null,
    welcome_text: welcomeText,
  });
});

// ---------------------------------------------------------------- incoming tows

/**
 * What a login may see of the account's tows: After-sales see only those
 * going to their own service centre when their login has one.
 */
function incomingScope(req) {
  const user = req.insurerUser;
  if (user.role === "staff" && user.branch_id) return { "insurer.towDestination.branch_id": user.branch_id };
  return {};
}

function incomingRow(job, now) {
  const c = cases.caseFromJob(job, { now, reasons: cover.REASONS });
  const tow = job.insurer?.towDestination || {};
  return {
    id: c.id,
    caseNumber: c.caseNumber,
    status: c.status,
    status_text: c.status_text,
    service: c.service,
    plate: c.plate,
    car: c.car,
    driver: c.driver,
    place: c.place,
    requested_at: c.requested_at,
    completed_at: c.completed_at,
    // Minutes until the tow truck reaches the service centre, when known.
    eta_minutes: dealer.minutesToCentre(job, now),
    centre: { id: tow.branch_id ? String(tow.branch_id) : null, name: tow.name || "", address: tow.address || "" },
    stage: dealer.towStage(job),
    received_at: tow.received_at || null,
    ready_at: tow.ready_at || null,
    returned_at: tow.returned_at || null,
    advised_at: tow.advised_at || null,
    chosen_by: tow.chosen_by || "",
    repair_order: shownRepairOrder(tow.repairOrder),
    return_booked: Boolean(tow.return_id && !tow.returned_at),
  };
}

const RO_KINDS = { paid: "Paid by the owner", warranty: "Warranty", goodwill: "Goodwill" };

function shownRepairOrder(ro) {
  if (!ro || !ro.opened_at) return null;
  return {
    number: ro.number || "",
    value: Number(ro.value) || 0,
    kind: ro.kind || "paid",
    kind_text: RO_KINDS[ro.kind] || RO_KINDS.paid,
    lapsed: !!ro.lapsed,
    opened_at: ro.opened_at,
    by: ro.by_name || "",
  };
}

/** GET /incoming?show=active|returned : cars towed to the dealership's service centres. */
const listIncoming = handler(async (req, res) => {
  dealerOnly(req);
  const now = new Date();
  // A Sanad driver may have delivered a repaired car since the last look.
  await require("../../../clicks-shared/services/dealerCars").syncMoves(req.insurer, now);
  const show = str(req.query.show, { maxLength: 12 }) || "active";
  const filter = {
    "insurer.insurer_id": req.insurer._id,
    "insurer.towDestination.branch_id": { $ne: null },
    job_status: { $ne: "cancelled" },
    ...incomingScope(req),
  };
  if (show === "returned") {
    filter["insurer.towDestination.returned_at"] = { $gte: new Date(now.getTime() - 30 * DAY_MS) };
  } else {
    filter["insurer.towDestination.returned_at"] = null;
  }
  const jobs = await Job.find(filter)
    .select(`${cases.JOB_FIELDS} insurer`)
    .populate("assignedTechnician", TECH_POSITION)
    .sort({ createdAt: -1 })
    .limit(300)
    .lean();
  const rows = jobs.map((j) => incomingRow(j, now));
  res.json({
    now,
    incoming: rows,
    summary: {
      on_the_way: rows.filter((r) => r.stage.key === "on_the_way").length,
      delivered: rows.filter((r) => r.stage.key === "delivered").length,
      in_workshop: rows.filter((r) => r.stage.key === "received").length,
      ready: rows.filter((r) => r.stage.key === "ready").length,
    },
  });
});

const STEPS = {
  received: { field: "received_at", needs: null, text: "Received at the service centre" },
  ready: { field: "ready_at", needs: "received_at", text: "Ready for the owner" },
  returned: { field: "returned_at", needs: "received_at", text: "Returned to the owner" },
};

/** POST /incoming/:id/:step (received | ready | returned) */
const markIncoming = handler(async (req, res) => {
  dealerOnly(req);
  const step = STEPS[str(req.params.step, { maxLength: 12 })];
  if (!step) throw refuse(404, "NOT_FOUND", "No such step");
  const id = str(req.params.id, { maxLength: 40 });
  if (!validId(id)) throw refuse(404, "NOT_FOUND", "That car was not found");
  const filter = {
    _id: id,
    "insurer.insurer_id": req.insurer._id,
    "insurer.towDestination.branch_id": { $ne: null },
    ...incomingScope(req),
  };
  const job = await Job.findOne(filter).select("insurer job_status").lean();
  if (!job) throw refuse(404, "NOT_FOUND", "That car was not found");
  if (job.job_status === "cancelled") throw refuse(409, "CANCELLED", "This tow was cancelled");
  const tow = job.insurer.towDestination || {};
  if (step.needs && !tow[step.needs]) throw refuse(409, "NOT_RECEIVED", "Mark the car received first");
  if (tow.returned_at) throw refuse(409, "RETURNED", "This car has already been returned to its owner");
  if (tow[step.field]) throw refuse(409, "ALREADY", `Already marked: ${step.text.toLowerCase()}`);
  if (step.field === "returned_at" && tow.return_id) {
    throw refuse(409, "RETURN_BOOKED", "A Sanad driver is booked to take this car back. Cancel that first, or wait for the delivery.");
  }

  const at = new Date();
  // Only lands if nobody marked the same step a moment ago.
  const done = await Job.updateOne(
    { ...filter, [`insurer.towDestination.${step.field}`]: null },
    { $set: { [`insurer.towDestination.${step.field}`]: at } }
  );
  if (done.modifiedCount !== 1) throw refuse(409, "ALREADY", `Already marked: ${step.text.toLowerCase()}`);
  await recordInsurerActivity(req, {
    action: `incoming.${req.params.step}`,
    target: { kind: "case", id: job._id, name: job.insurer.caseNumber || "" },
    summary: `${step.text}: ${job.insurer.caseNumber || ""}`.trim(),
  });
  const fresh = await Job.findById(id).select(`${cases.JOB_FIELDS} insurer`).populate("assignedTechnician", TECH_POSITION).lean();
  res.json({ incoming: incomingRow(fresh, new Date()) });
});

/**
 * POST /incoming/:id/repair-order { number, value, kind, lapsed } : the
 * service advisor opened a repair order for the towed car (the Won back
 * report counts them). Once the car is received; it can be corrected until
 * 30 days after the car went back to its owner.
 */
const saveRepairOrder = handler(async (req, res) => {
  dealerOnly(req);
  const id = str(req.params.id, { maxLength: 40 });
  if (!validId(id)) throw refuse(404, "NOT_FOUND", "That car was not found");
  const filter = {
    _id: id,
    "insurer.insurer_id": req.insurer._id,
    "insurer.towDestination.branch_id": { $ne: null },
    ...incomingScope(req),
  };
  const job = await Job.findOne(filter).select("insurer job_status").lean();
  if (!job) throw refuse(404, "NOT_FOUND", "That car was not found");
  if (job.job_status === "cancelled") throw refuse(409, "CANCELLED", "This tow was cancelled");
  const tow = job.insurer.towDestination || {};
  if (!tow.received_at) throw refuse(409, "NOT_RECEIVED", "Mark the car received first");
  if (tow.returned_at && Date.now() - new Date(tow.returned_at).getTime() > 30 * DAY_MS) {
    throw refuse(409, "TOO_LATE", "This car went back to its owner more than 30 days ago");
  }
  const b = req.body || {};
  const number = str(b.number, { maxLength: 60 }).trim();
  if (!number) throw refuse(400, "MISSING", "Type the repair order number");
  const value = num(b.value === "" || b.value == null ? 0 : b.value, { min: 0, max: 10000000 });
  if (value == null) throw refuse(400, "BAD_NUMBER", "The value is a number, 0 or more");
  const kind = str(b.kind, { maxLength: 12 }) || "paid";
  if (!RO_KINDS[kind]) throw refuse(400, "BAD_KIND", "Choose paid, warranty or goodwill");
  const before = tow.repairOrder && tow.repairOrder.opened_at ? tow.repairOrder : null;
  const ro = {
    number,
    value,
    kind,
    lapsed: b.lapsed === true || b.lapsed === "true",
    opened_at: before ? before.opened_at : new Date(),
    by: req.insurerUser._id,
    by_name: str(req.insurerUser.name, { maxLength: 120 }),
  };
  await Job.updateOne(filter, { $set: { "insurer.towDestination.repairOrder": ro } });
  await recordInsurerActivity(req, {
    action: before ? "incoming.repair_order_changed" : "incoming.repair_order",
    target: { kind: "case", id: job._id, name: job.insurer.caseNumber || "" },
    summary: `${before ? "Changed the" : "Opened"} repair order ${number} for ${job.insurer.caseNumber || "the car"}`,
    details: { value, kind },
  });
  const fresh = await Job.findById(id).select(`${cases.JOB_FIELDS} insurer`).populate("assignedTechnician", TECH_POSITION).lean();
  res.json({ incoming: incomingRow(fresh, new Date()) });
});

// ---------------------------------------------------------------- won back

const QATAR_OFFSET_MS = 3 * 60 * 60 * 1000;

/** "2026-12": the month's first and last moment in Qatar time; null when it is not a month. */
function monthRange(key) {
  const m = /^(\d{4})-(\d{2})$/.exec(String(key || ""));
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  if (mo < 1 || mo > 12 || y < 2020 || y > 2100) return null;
  return {
    from: new Date(Date.UTC(y, mo - 1, 1) - QATAR_OFFSET_MS),
    to: new Date(Date.UTC(y, mo, 1) - QATAR_OFFSET_MS - 1),
  };
}

function thisMonthKey(now = new Date()) {
  const q = new Date(now.getTime() + QATAR_OFFSET_MS);
  return `${q.getUTCFullYear()}-${String(q.getUTCMonth() + 1).padStart(2, "0")}`;
}

/**
 * GET /reports/won-back?month=2026-12 : what the month's tows brought into
 * the service centres. Counted by the month the tow was asked for; a repair
 * order counts in its tow's month.
 */
const wonBack = handler(async (req, res) => {
  dealerOnly(req);
  const month = str(req.query.month, { maxLength: 7 }) || thisMonthKey();
  const range = monthRange(month);
  if (!range) throw refuse(400, "BAD_MONTH", "Choose a month");
  const jobs = await Job.find({
    "insurer.insurer_id": req.insurer._id,
    "insurer.towDestination.branch_id": { $ne: null },
    job_status: { $ne: "cancelled" },
    createdAt: { $gte: range.from, $lte: range.to },
    ...incomingScope(req),
  })
    .select("insurer createdAt")
    .limit(5000)
    .lean();
  const blank = () => ({ tows: 0, received: 0, orders: 0, value: 0, paid: 0, warranty: 0, goodwill: 0, lapsed: 0 });
  const total = blank();
  const byCentre = new Map();
  for (const j of jobs) {
    const tow = j.insurer.towDestination || {};
    const key = String(tow.branch_id);
    if (!byCentre.has(key)) byCentre.set(key, { id: key, name: tow.name || "", ...blank() });
    for (const row of [total, byCentre.get(key)]) {
      row.tows += 1;
      if (tow.received_at) row.received += 1;
      const ro = tow.repairOrder;
      if (ro && ro.opened_at) {
        row.orders += 1;
        const v = Number(ro.value) || 0;
        row.value += v;
        row[RO_KINDS[ro.kind] ? ro.kind : "paid"] += v;
        if (ro.lapsed) row.lapsed += 1;
      }
    }
  }
  const finish = (row) => ({
    ...row,
    value: Math.round(row.value * 100) / 100,
    order_rate: row.tows ? Math.round((row.orders / row.tows) * 1000) / 10 : 0,
    average_order: row.orders ? Math.round((row.value / row.orders) * 100) / 100 : 0,
  });
  res.json({
    month,
    total: finish(total),
    centres: [...byCentre.values()].map(finish).sort((a, b) => b.tows - a.tows || a.name.localeCompare(b.name)),
  });
});

module.exports = {
  dealerOnly,
  incomingScope,
  listPlans,
  listBranches,
  addBranch,
  changeBranch,
  setLoginBranch,
  enrolOptions,
  enrol,
  listIncoming,
  markIncoming,
  saveRepairOrder,
  wonBack,
  monthRange,
};
