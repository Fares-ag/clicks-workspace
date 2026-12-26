/**
 * Hire cars and the return of repaired cars, for a dealership (23 Dec 2026).
 *
 * A car towed to a service centre may need two more things after the tow: a
 * hire car for its owner while it is repaired, and its own trip home. The
 * dealership keeps both on the portal. A Sanad driver can do either trip:
 * that is a DealerCarMove, sent to dispatch as a lead and done as a job.
 *
 * A move is not a breakdown. Its lead and job carry `dealerMove`, never
 * `insurer`, so it is no case, uses no covered visit and is in no arrival
 * time. The dealership is charged `feePerCarMove` for each finished one.
 *
 * A move's state is read from its lead and job (syncMoves) whenever the
 * dealership opens the page: nothing has to be told that a job changed.
 */
const HireCar = require("../models/HireCar");
const DealerCarMove = require("../models/DealerCarMove");
const Job = require("../models/Job");
const Lead = require("../models/Lead");

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const OPEN_STATES = ["booked", "assigned", "on_the_way", "with_driver"];
const STATE_TEXT = {
  booked: "Booked",
  assigned: "Driver found",
  on_the_way: "Driver on the way",
  with_driver: "With the driver",
  delivered: "Delivered",
  cancelled: "Cancelled",
};
const KIND_TEXT = { return: "Repaired car returned", hire_out: "Hire car delivered" };
const STATE_OF_JOB = {
  pending: "booked",
  assigned: "assigned",
  accepted: "assigned",
  on_hold: "assigned",
  en_route: "on_the_way",
  arrived: "with_driver",
  in_progress: "with_driver",
  completed: "delivered",
  cancelled: "cancelled",
};

// Production runs with autoIndex off. These collections are new and small, so
// their indexes are built on first use, as the money requests' are.
let indexesReady = null;
function ensureIndexes() {
  if (!indexesReady) {
    indexesReady = Promise.all([HireCar.createIndexes(), DealerCarMove.createIndexes()]).catch((err) => {
      indexesReady = null;
      throw err;
    });
  }
  return indexesReady;
}

const plateKeyOf = (plate) => require("./insurerCover").normalizePlate(plate);
const hireAfterHours = (insurer) => Number(insurer.hireCarAfterHours) || 48;

/** What a move's lead and job say now, or null when nothing can be said. */
function stateFrom(lead, job) {
  if (job) return { state: STATE_OF_JOB[job.job_status] || "booked", job_id: job._id, at: job.completed_at || null };
  if (!lead) return null;
  if (lead.status === "lost") return { state: "cancelled", job_id: null, at: null };
  return { state: "booked", job_id: null, at: null };
}

/**
 * Bring this dealership's moves up to date, and act on the ones that ended:
 * a delivered return marks the car returned to its owner; a delivered hire
 * car is out; a cancelled one can be booked again.
 */
async function syncMoves(insurer, now = new Date()) {
  const open = await DealerCarMove.find({
    insurer_id: insurer._id,
    $or: [
      { state: { $in: OPEN_STATES } },
      // Dispatch may still turn a request it had set aside into a job.
      { state: "cancelled", cancelledBy: "office", cancelled_at: { $gte: new Date(now.getTime() - 14 * DAY_MS) } },
    ],
  })
    .limit(1000)
    .lean();
  if (!open.length) return 0;
  const leads = await Lead.find({ _id: { $in: open.map((m) => m.lead_id).filter(Boolean) } }).select("status job_id").lean();
  const leadById = new Map(leads.map((l) => [String(l._id), l]));
  const jobs = await Job.find({ _id: { $in: leads.map((l) => l.job_id).filter(Boolean) } }).select("job_status completed_at").lean();
  const jobById = new Map(jobs.map((j) => [String(j._id), j]));

  let changed = 0;
  for (const move of open) {
    const lead = leadById.get(String(move.lead_id));
    const seen = stateFrom(lead, lead?.job_id ? jobById.get(String(lead.job_id)) : null);
    if (!seen || seen.state === move.state) continue;
    const set = { state: seen.state, job_id: seen.job_id };
    if (seen.state === "delivered") set.delivered_at = seen.at || now;
    if (seen.state === "cancelled") Object.assign(set, { cancelled_at: now, cancelledBy: "office" });
    else Object.assign(set, { cancelled_at: null, cancelledBy: "" });
    // The car's own record first, the move last: a stop in between is done again on the next read.
    await applyEnd(move, seen.state, set.delivered_at || now);
    await DealerCarMove.updateOne({ _id: move._id, state: move.state }, { $set: set });
    changed += 1;
  }
  return changed;
}

async function applyEnd(move, state, at) {
  const tow = "insurer.towDestination";
  if (move.kind === "return" && move.state === "cancelled" && state !== "delivered") {
    // Dispatch took it up after all: the car has its return again.
    await Job.updateOne({ _id: move.case_job_id, [`${tow}.return_id`]: null }, { $set: { [`${tow}.return_id`]: move._id } });
  }
  if (move.kind === "return" && state === "delivered") {
    await Job.updateOne({ _id: move.case_job_id, [`${tow}.returned_at`]: null }, { $set: { [`${tow}.returned_at`]: at } });
  }
  if (move.kind === "return" && state === "cancelled") {
    await Job.updateOne({ _id: move.case_job_id, [`${tow}.return_id`]: move._id }, { $set: { [`${tow}.return_id`]: null } });
  }
  if (move.kind === "hire_out" && state === "delivered") {
    await HireCar.updateOne(
      { _id: move.hire_id, status: "booked" },
      { $set: { status: "out", "out.at": at, "out.by_name": "Sanad driver" } }
    );
  }
  if (move.kind === "hire_out" && state === "cancelled") {
    await HireCar.updateOne({ _id: move.hire_id, status: "booked" }, { $set: { deliveredBy: "own" } });
  }
}

/** The cars Sanad drivers finished moving for this dealership in a month (its statement). */
async function movesOfMonth(insurer, month) {
  const jobs = await Job.find({
    "dealerMove.insurer_id": insurer._id,
    job_status: "completed",
    completed_at: { $gte: month.from, $lte: month.to },
  })
    .select("dealerMove completed_at vehicleMake vehicleModel vehicleYear licensePlate")
    .sort({ completed_at: 1 })
    .limit(5000)
    .lean();
  return jobs.map((j) => ({
    id: String(j._id),
    delivered_at: j.completed_at,
    kind: j.dealerMove.kind,
    kind_text: KIND_TEXT[j.dealerMove.kind] || "Car moved",
    caseNumber: j.dealerMove.caseNumber || "",
    car: [j.vehicleMake, j.vehicleModel, j.vehicleYear].filter(Boolean).join(" "),
    plate: j.licensePlate || "",
  }));
}

/** What the driver reads on the job. */
function driverNote(move, insurerName) {
  const what = move.kind === "return" ? "Repaired car going back to its owner." : "Hire car going to the owner.";
  const parts = [
    what,
    `Take ${[move.car, move.plate].filter(Boolean).join(", ")} from ${move.from || "the service centre"} to ${move.to}.`,
    move.collectHire ? "Bring the hire car back to the service centre." : "",
    `${insurerName} pays: do not charge the owner.`,
    move.note || "",
  ];
  return parts.filter(Boolean).join(" ").slice(0, 500);
}

module.exports = {
  DAY_MS,
  HOUR_MS,
  KIND_TEXT,
  OPEN_STATES,
  STATE_TEXT,
  driverNote,
  ensureIndexes,
  hireAfterHours,
  movesOfMonth,
  plateKeyOf,
  stateFrom,
  syncMoves,
};
