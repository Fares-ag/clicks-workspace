/**
 * Who allowed a tow, and whether the police released the car (22 Dec 2026).
 *
 * Qatar's Traffic Law 19 of 2026 (in force 19 Dec 2026): no vehicle is towed
 * without a permit from its owner or the Licensing Authority (Article 91),
 * and after an accident with injuries the car is not moved without police
 * permission (Article 73). Sanad's tows are done by another company, but
 * Sanad's office arranges them, so the office asks and the job keeps the
 * answer: who said yes, was anyone hurt, did the police release the car.
 *
 *   - Only for tows: job types Towing and Accident.
 *   - The office answers when it makes the job, or later on the job's page.
 *   - "Not yet" (to either question) lets the job go out, but the technician
 *     cannot start it until the office changes the answer.
 *   - A job without any answer (made by an older screen or an app) is only
 *     flagged on its page; it is not stopped.
 *   - Injuries: yes or no, never who or how. The record is `select: false` on
 *     the job, so no portal, app or export gets it unless it asks.
 */
const TOW_JOB_TYPES = ["Towing", "Accident"];
const ALLOWED_BY = ["owner", "driver", "authority"];

class TowPermissionError extends Error {
  constructor(message) {
    super(message);
    this.status = 400;
    this.code = "TOW_PERMISSION_INVALID";
  }
}

const appliesTo = (jobType) => TOW_JOB_TYPES.includes(String(jobType || ""));

/**
 * The office's answers, checked and stamped. null when nothing was sent.
 *   { allowed: bool, allowed_by: "owner"|"driver"|"authority", name,
 *     hurt: bool, police_released: bool }
 * `before` is the record already on the job: a time is kept while its answer
 * stays the same.
 */
function cleanAnswers(raw, { before = null, adminId = null, now = new Date() } = {}) {
  if (raw == null) return null;
  if (typeof raw !== "object" || Array.isArray(raw)) throw new TowPermissionError("The towing answers are not readable");
  if (typeof raw.allowed !== "boolean") throw new TowPermissionError("Say whether the owner agreed to the tow");
  if (typeof raw.hurt !== "boolean") throw new TowPermissionError("Say whether anyone was hurt");
  if (raw.hurt && typeof raw.police_released !== "boolean") {
    throw new TowPermissionError("Someone was hurt: say whether the police released the car");
  }
  if (raw.allowed && !ALLOWED_BY.includes(raw.allowed_by)) throw new TowPermissionError("Choose who allowed the tow");
  const released = raw.hurt && raw.police_released === true;
  const name = raw.allowed ? String(raw.name == null ? "" : raw.name).replace(/\s+/g, " ").trim().slice(0, 80) : "";
  const allowedBy = raw.allowed ? raw.allowed_by : "";
  const sameYes = before?.allowed && before.allowed_by === allowedBy && (before.name || "") === name;
  return {
    allowed: raw.allowed,
    allowed_by: allowedBy,
    name,
    allowed_at: raw.allowed ? (sameYes && before.allowed_at) || now : null,
    hurt: raw.hurt,
    police_released: released,
    police_released_at: released ? (before?.police_released && before.police_released_at) || now : null,
    recorded_at: now,
    recorded_by: adminId || null,
  };
}

/** Why this tow must not start yet, in words for the technician; "" when it may. */
function towStopReason(job) {
  const p = job && job.towPermission;
  if (!p || !appliesTo(job.jobType)) return "";
  if (p.hurt && !p.police_released) {
    return "Do not move this car yet. Someone was hurt and the police have not released the car. Call the office.";
  }
  if (!p.allowed) return "Do not tow this car yet. The owner has not agreed to the tow. Call the office.";
  return "";
}

/** The same, read fresh from the database (the record is not loaded by default). */
async function towStopReasonFor(job) {
  if (!job || !appliesTo(job.jobType)) return "";
  const Job = require("../models/Job");
  const row = await Job.findById(job._id).select("+towPermission").select("jobType towPermission").lean();
  return towStopReason(row);
}

module.exports = { TOW_JOB_TYPES, ALLOWED_BY, TowPermissionError, appliesTo, cleanAnswers, towStopReason, towStopReasonFor };
