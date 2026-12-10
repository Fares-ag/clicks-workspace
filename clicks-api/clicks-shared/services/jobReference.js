/**
 * The Job ID: the number in the technician's paper book, typed when the job is
 * completed (Job.job_reference). One number is one job, so a technician cannot
 * use the same number on two of their jobs (owner, 8 Dec 2026). Finance can
 * correct a Job ID from the audit page (owner, 9 Dec 2026) under the same rule.
 */
const Job = require("../models/Job");
const { escapeRegex } = require("../utils/escapeRegex");

const JOB_REFERENCE_MAX = 64;

/** As stored and searched: trimmed, with Arabic and Persian digits as Western ones. */
function cleanJobReference(raw) {
  if (typeof raw !== "string" && typeof raw !== "number") return "";
  return String(raw)
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .trim();
}

/**
 * Another job of the same technician (not cancelled) that already has this
 * Job ID: the whole value, any letter case. Null when there is none, or when
 * the job has no technician to compare within.
 */
async function findJobReferenceRepeat({ jobId, technicianId, reference, select = "_id" }) {
  const wanted = cleanJobReference(reference);
  if (!wanted || !technicianId) return null;
  return Job.findOne({
    _id: { $ne: jobId },
    assignedTechnician: technicianId,
    job_status: { $ne: "cancelled" },
    job_reference: { $regex: `^${escapeRegex(wanted)}$`, $options: "i" },
  })
    .select(select)
    .lean();
}

module.exports = { JOB_REFERENCE_MAX, cleanJobReference, findJobReferenceRepeat };
