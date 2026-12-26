/**
 * What a dealership's reports, statement and Visits advised page add to an
 * insurer's (15 Dec 2026). Used only when the account's kind is "dealer"
 * (controllers/insurerPortalController.js and insurerVisitsController.js);
 * an insurer's answers never pass through here.
 *
 *   - reports: cases by showroom, brand, model and year, and the cars whose
 *     cover ends in the next 60 days;
 *   - statement: one line per car enrolled in the month at its plan's price
 *     per car (a car without a plan at the contract's fee per car), plus the
 *     covered visits and tows of cars without a plan at the contract's fees.
 *     A covered visit of a car on a plan is inside the plan's price;
 *   - visits advised: a technician's advice to visit the workshop, as the
 *     dealership sees it (never who the technician is).
 *
 * Never given to a dealership: the technician's name, phone or photo, what
 * the customer paid, and Sanad's costs.
 */
const { minutesBetween, median } = require("./insurerCases");
const { isTow, endOfDay } = require("./insurerCover");
const { plateOrVin, normalizeVin } = require("./dealerCover");

const DAY_MS = 24 * 60 * 60 * 1000;
const ENDING_DAYS = 60;
const money = (n) => Math.round(Number(n || 0) * 100) / 100;
const lower = (v) => String(v || "").trim().toLowerCase();

function models() {
  return {
    CoveredVehicle: require("../models/CoveredVehicle"),
    CoverPlan: require("../models/CoverPlan"),
    DealerBranch: require("../models/DealerBranch"),
    Job: require("../models/Job"),
  };
}

const carText = (row) => [row.vehicleMake, row.vehicleModel, row.vehicleYear].filter(Boolean).join(" ");

/** Cars, plans and branches of these ids, by id. */
async function lookups(insurerId, { carIds = [], planIds = [], branchIds = [] } = {}) {
  const { CoveredVehicle, CoverPlan, DealerBranch } = models();
  const uniq = (ids) => [...new Set(ids.filter(Boolean).map(String))];
  const [cars, plans, branches] = await Promise.all([
    uniq(carIds).length ? CoveredVehicle.find({ _id: { $in: uniq(carIds) }, insurer_id: insurerId }).lean() : [],
    uniq(planIds).length ? CoverPlan.find({ _id: { $in: uniq(planIds) }, insurer_id: insurerId }).lean() : [],
    uniq(branchIds).length ? DealerBranch.find({ _id: { $in: uniq(branchIds) }, insurer_id: insurerId }).select("name type").lean() : [],
  ]);
  const byId = (rows) => new Map(rows.map((r) => [String(r._id), r]));
  return { cars: byId(cars), plans: byId(plans), branches: byId(branches) };
}

// ---------------------------------------------------------------- reports

function group(map, name, minutes) {
  const key = String(name);
  if (!map.has(key)) map.set(key, { name: key, cases: 0, minutes: [] });
  const g = map.get(key);
  g.cases += 1;
  if (Number.isFinite(minutes)) g.minutes.push(minutes);
}

const rows = (map) =>
  [...map.values()]
    .sort((a, b) => b.cases - a.cases || a.name.localeCompare(b.name))
    .map((g) => ({ name: g.name, cases: g.cases, arrival_minutes: median(g.minutes) }));

/** The cars whose cover ends between today and `days` days from now, soonest first. */
async function carsEndingSoon(insurer, { now = new Date(), days = ENDING_DAYS, limit = 500 } = {}) {
  const { CoveredVehicle } = models();
  const filter = {
    insurer_id: insurer._id,
    status: "active",
    coverEnd: { $gte: new Date(now.getTime() - DAY_MS + 1), $lte: new Date(now.getTime() + days * DAY_MS) },
  };
  const [list, total] = await Promise.all([
    CoveredVehicle.find(filter).sort({ coverEnd: 1, _id: 1 }).limit(limit).lean(),
    CoveredVehicle.countDocuments(filter),
  ]);
  const { plans, branches } = await lookups(insurer._id, {
    planIds: list.map((v) => v.plan_id),
    branchIds: list.map((v) => v.branch_id),
  });
  return {
    total,
    cars: list.map((v) => ({
      id: String(v._id),
      plate: plateOrVin(v),
      car: carText(v),
      holderName: v.holderName || "",
      holderPhone: v.holderPhone || "",
      coverEnd: v.coverEnd,
      days_left: Math.max(0, Math.ceil((endOfDay(v.coverEnd).getTime() - now.getTime()) / DAY_MS)),
      plan: v.plan_id && plans.get(String(v.plan_id)) ? plans.get(String(v.plan_id)).name : "",
      branch: v.branch_id && branches.get(String(v.branch_id)) ? branches.get(String(v.branch_id)).name : "",
    })),
  };
}

/**
 * GET /reports, for a dealership: its cases of the days (not cancelled) by
 * the car's showroom, brand, model and year, and the cars ending soon.
 */
async function reportExtras(insurer, days, { now = new Date() } = {}) {
  const { Job } = models();
  const jobs = await Job.find({
    "insurer.insurer_id": insurer._id,
    createdAt: { $gte: days.from, $lte: days.to },
    job_status: { $ne: "cancelled" },
  })
    .select("insurer.covered_vehicle_id insurer.requested_at vehicleMake vehicleModel vehicleYear arrived_at createdAt")
    .limit(20000)
    .lean();
  const { cars } = await lookups(insurer._id, { carIds: jobs.map((j) => j.insurer?.covered_vehicle_id) });
  const { branches } = await lookups(insurer._id, { branchIds: [...cars.values()].map((v) => v.branch_id) });

  const byBranch = new Map();
  const byBrand = new Map();
  const byModel = new Map();
  const byYear = new Map();
  for (const job of jobs) {
    const car = cars.get(String(job.insurer?.covered_vehicle_id || "")) || {};
    const make = car.vehicleMake || job.vehicleMake || "";
    const model = car.vehicleModel || job.vehicleModel || "";
    const year = car.vehicleYear || job.vehicleYear || "";
    const branch = car.branch_id ? branches.get(String(car.branch_id)) : null;
    const minutes = minutesBetween(job.insurer?.requested_at || job.createdAt, job.arrived_at);
    group(byBranch, branch ? branch.name : "No showroom", minutes);
    group(byBrand, make || "Not given", minutes);
    group(byModel, [make, model].filter(Boolean).join(" ") || "Not given", minutes);
    group(byYear, year ? String(year) : "Not given", minutes);
  }
  const ending = await carsEndingSoon(insurer, { now });
  return {
    dealer: {
      branches: rows(byBranch),
      brands: rows(byBrand),
      models: rows(byModel),
      years: rows(byYear),
      ending_days: ENDING_DAYS,
      ending_soon: ending.cars,
      ending_soon_total: ending.total,
    },
  };
}

// ---------------------------------------------------------------- statement

/**
 * A dealership's month: the statement insurerCases.buildStatement made, with
 * its lines, total and cases replaced. `completedJobs` are the month's
 * completed jobs as read from the database (with insurer.covered_vehicle_id),
 * `completed` the same as cases (caseFromJob).
 */
async function dealerStatement(insurer, { month, statement, completedJobs }) {
  const { CoveredVehicle } = models();
  const feeVisit = Number(insurer.feePerVisit) || 0;
  const feeTow = Number(insurer.feePerTow) || 0;
  const feeCar = Number(insurer.feePerCarPerYear) || 0;

  // Cars enrolled in the month and still on the list (a car taken off is not charged).
  const enrolled = await CoveredVehicle.find({
    insurer_id: insurer._id,
    createdAt: { $gte: month.from, $lte: month.to },
    status: { $ne: "cancelled" },
  })
    .sort({ createdAt: 1, _id: 1 })
    .limit(20000)
    .lean();
  const jobCarIds = completedJobs.map((j) => j.insurer?.covered_vehicle_id);
  const { cars: jobCars } = await lookups(insurer._id, { carIds: jobCarIds });
  const { plans, branches } = await lookups(insurer._id, {
    planIds: enrolled.map((v) => v.plan_id),
    branchIds: enrolled.map((v) => v.branch_id),
  });

  const carRows = enrolled.map((v) => {
    const plan = v.plan_id ? plans.get(String(v.plan_id)) : null;
    const branch = v.branch_id ? branches.get(String(v.branch_id)) : null;
    const rate = plan ? Number(plan.pricePerCar) || 0 : feeCar;
    return {
      id: String(v._id),
      plate: plateOrVin(v),
      vin_tail: normalizeVin(v.vinNumber || v.vinKey).slice(-6),
      car: carText(v),
      holderName: v.holderName || "",
      invoiceNumber: v.invoiceNumber || v.policyNumber || "",
      enrolled_at: v.createdAt,
      handoverDate: v.handoverDate || v.coverStart || null,
      plan: plan ? { id: String(plan._id), name: plan.name } : null,
      branch: branch ? { id: String(branch._id), name: branch.name } : null,
      amount: money(rate),
    };
  });

  // One summary line per plan, then the cars without a plan.
  const perPlan = new Map();
  let noPlan = 0;
  for (const row of carRows) {
    if (!row.plan) {
      noPlan += 1;
      continue;
    }
    if (!perPlan.has(row.plan.id)) perPlan.set(row.plan.id, { plan: row.plan, number: 0, amount: 0, rate: row.amount });
    const p = perPlan.get(row.plan.id);
    p.number += 1;
    p.amount = money(p.amount + row.amount);
  }
  const lines = [...perPlan.values()]
    .sort((a, b) => a.plan.name.localeCompare(b.plan.name))
    .map((p) => ({ key: `plan:${p.plan.id}`, item: `Cars enrolled on ${p.plan.name}`, number: p.number, rate: p.rate, amount: p.amount }));
  if (noPlan || !lines.length) {
    lines.push({ key: "cars", item: "Cars enrolled without a plan", number: noPlan, rate: feeCar, amount: money(noPlan * feeCar) });
  }

  // Covered visits and tows outside a plan: of a car without one (or no car at all).
  const onPlan = (job) => {
    const car = jobCars.get(String(job.insurer?.covered_vehicle_id || ""));
    return Boolean(car && car.plan_id);
  };
  const jobsById = new Map(completedJobs.map((j) => [String(j._id), j]));
  const outside = new Set(completedJobs.filter((j) => j.insurer?.covered && !onPlan(j)).map((j) => String(j._id)));
  const covered = statement.cases;
  const charged = covered.filter((c) => outside.has(String(c.id)));
  const tows = charged.filter((c) => isTow(jobsById.get(String(c.id))?.jobType));
  const visits = charged.filter((c) => !tows.includes(c));
  lines.push(
    { key: "visits", item: "Covered visits outside a plan", number: visits.length, rate: feeVisit, amount: money(visits.length * feeVisit) },
    { key: "tows", item: "Covered tows outside a plan", number: tows.length, rate: feeTow, amount: money(tows.length * feeTow) }
  );

  // Cars a Sanad driver moved for the dealership (services/dealerCars.js).
  const moves = await require("./dealerCars").movesOfMonth(insurer, month);
  const feeMove = Number(insurer.feePerCarMove) || 0;
  if (moves.length || feeMove) {
    lines.push({ key: "moves", item: "Cars moved by a Sanad driver", number: moves.length, rate: feeMove, amount: money(moves.length * feeMove) });
  }

  return {
    lines,
    moves: moves.map((m) => ({ ...m, amount: feeMove })),
    total: money(lines.reduce((sum, l) => sum + l.amount, 0)),
    // Covered cases inside a plan's price, not charged on their own.
    plan_cases: covered.length - charged.length,
    cases: charged.map((c) => ({ ...c, amount: tows.includes(c) ? feeTow : feeVisit })),
    cars: carRows,
  };
}

/** The statement's cars as an Excel sheet (exportStatement). */
function carsSheet(s, { cell, dayText }) {
  const out = [["Plate or VIN", "Car", "Owner", "Invoice", "Enrolled", "Handover", "Showroom", "Plan", `Amount (${s.currency})`]];
  for (const c of s.cars || []) {
    out.push([
      cell(c.plate), cell(c.car), cell(c.holderName), cell(c.invoiceNumber), dayText(c.enrolled_at), dayText(c.handoverDate),
      cell(c.branch?.name || ""), cell(c.plan?.name || "No plan"), c.amount,
    ]);
  }
  return { name: "Cars enrolled", rows: out, widths: [16, 26, 24, 16, 12, 12, 20, 22, 14] };
}

/** The cars moved in the month as an Excel sheet (exportStatement). */
function movesSheet(s, { cell, timeText }) {
  const out = [["Delivered", "What", "Car", "Plate", "Case", `Amount (${s.currency})`]];
  for (const m of s.moves || []) out.push([timeText(m.delivered_at), m.kind_text, cell(m.car), cell(m.plate), cell(m.caseNumber), m.amount]);
  return { name: "Cars moved", rows: out, widths: [17, 22, 26, 16, 14, 14] };
}

// ---------------------------------------------------------------- visits advised

const VISIT_STATUSES = ["new", "called", "booked", "not_needed"];
const VISIT_STATUS_TEXT = { new: "New", called: "Called", booked: "Booked", not_needed: "Not needed" };

/** Fields of a job the Visits advised page reads; nothing about money or the technician. */
const VISIT_JOB_FIELDS =
  "clientName clientMobileNumber vehicleMake vehicleModel vehicleYear licensePlate jobType job_status createdAt " +
  "completed_at insurer.insurer_id insurer.caseNumber insurer.plate insurer.covered_vehicle_id " +
  "insurer.towDestination.branch_id insurer.towDestination.name " +
  "workshopVisitAdvised.note workshopVisitAdvised.at workshopVisitAdvised.status workshopVisitAdvised.status_note " +
  "workshopVisitAdvised.status_at workshopVisitAdvised.status_by";

/**
 * A branch-bound After-sales login sees the visits of the cars its service
 * centre serves: towed there, or of a brand it serves. A centre for every
 * brand (or a login without a branch) sees them all.
 */
async function visitScope(insurer, user) {
  if (!user || user.role !== "staff" || !user.branch_id) return null;
  const { DealerBranch } = models();
  const branch = await DealerBranch.findOne({ _id: user.branch_id, insurer_id: insurer._id }).select("brands").lean();
  if (!branch || !(branch.brands || []).length) return null;
  const escape = (t) => String(t).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return {
    $or: [
      { "insurer.towDestination.branch_id": branch._id },
      { vehicleMake: { $in: branch.brands.map((b) => new RegExp(`^\\s*${escape(b)}\\s*$`, "i")) } },
    ],
  };
}

function visitRow(job, { cars = new Map(), names = new Map() } = {}) {
  const v = job.workshopVisitAdvised || {};
  const car = cars.get(String(job.insurer?.covered_vehicle_id || "")) || null;
  const status = VISIT_STATUSES.includes(v.status) ? v.status : "new";
  return {
    id: String(job._id),
    caseNumber: job.insurer?.caseNumber || `#${String(job._id).slice(-6).toUpperCase()}`,
    car: car ? carText(car) : carText(job),
    plate: car ? plateOrVin(car) : job.insurer?.plate || job.licensePlate || "",
    owner: {
      name: (car && car.holderName) || job.clientName || "",
      phone: (car && car.holderPhone) || job.clientMobileNumber || "",
    },
    service: job.jobType || "",
    job_date: job.createdAt,
    service_centre: job.insurer?.towDestination?.name || "",
    advised: { note: v.note || "", at: v.at || null },
    status,
    status_text: VISIT_STATUS_TEXT[status],
    status_note: v.status_note || "",
    status_at: v.status_at || null,
    status_by_name: v.status_by ? names.get(String(v.status_by)) || "" : "",
  };
}

/** Rows for these jobs, with each car and the names of the dealership's logins who changed a status. */
async function visitRows(insurer, jobs) {
  const InsurerUser = require("../models/InsurerUser");
  const { cars } = await lookups(insurer._id, { carIds: jobs.map((j) => j.insurer?.covered_vehicle_id) });
  const userIds = [...new Set(jobs.map((j) => j.workshopVisitAdvised?.status_by).filter(Boolean).map(String))];
  const users = userIds.length
    ? await InsurerUser.find({ _id: { $in: userIds }, insurer_id: insurer._id }).select("name").lean()
    : [];
  const names = new Map(users.map((u) => [String(u._id), u.name]));
  return jobs.map((j) => visitRow(j, { cars, names }));
}

module.exports = {
  ENDING_DAYS,
  VISIT_JOB_FIELDS,
  VISIT_STATUSES,
  VISIT_STATUS_TEXT,
  carsEndingSoon,
  carsSheet,
  dealerStatement,
  lower,
  movesSheet,
  reportExtras,
  visitRow,
  visitRows,
  visitScope,
};
