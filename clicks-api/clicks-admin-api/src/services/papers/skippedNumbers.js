/**
 * Numbers missing from a technician's job card book. The books are numbered,
 * so when 4823 and 4826 are both used, 4824 and 4825 were skipped: a page
 * was spoiled, a job was free, or a job never reached the system.
 */
const { Job, SkippedJobNumber } = require("../../../../clicks-shared/models");
const { refuse, text } = require("../../../../clicks-shared/services/jobPapers");
const { currentCountryCode } = require("../../../../clicks-shared/utils/countryContext");

/** A longer jump is a new book, not skipped pages. */
const MAX_GAP = 50;
const NUMBER_RE = /^\d{2,9}$/;

const numberOf = (reference) => {
  const value = String(reference || "").trim();
  return NUMBER_RE.test(value) ? Number(value) : null;
};

/** The gaps of every technician since job papers started, newest first. */
async function findSkipped(setting, { technicianId = null } = {}) {
  if (!setting.enabled) return [];
  const jobs = await Job.find({
    assignedTechnician: technicianId || { $ne: null },
    completed_at: { $gte: setting.start_at },
    job_status: { $in: ["completed", "cancelled"] },
    job_reference: { $nin: ["", null] },
  })
    .select("job_reference assignedTechnician completed_at")
    .sort({ completed_at: 1 })
    .limit(50000)
    .lean();
  const byTech = new Map();
  for (const job of jobs) {
    const number = numberOf(job.job_reference);
    if (number === null) continue;
    const key = String(job.assignedTechnician);
    if (!byTech.has(key)) byTech.set(key, new Map());
    byTech.get(key).set(number, job.completed_at);
  }
  const gaps = [];
  for (const [key, used] of byTech) {
    const numbers = [...used.keys()].sort((a, b) => a - b);
    for (let i = 1; i < numbers.length; i += 1) {
      const [before, after] = [numbers[i - 1], numbers[i]];
      if (after - before < 2 || after - before - 1 > MAX_GAP) continue;
      for (let n = before + 1; n < after; n += 1) {
        gaps.push({
          technician_id: key,
          number: n,
          before: { number: before, at: used.get(before) },
          after: { number: after, at: used.get(after) },
        });
      }
    }
  }
  if (!gaps.length) return [];
  // A number used on any other job, whoever did it, was not skipped.
  const [usedElsewhere, rows] = await Promise.all([
    Job.find({ job_reference: { $in: gaps.map((g) => String(g.number)) }, job_status: { $ne: "cancelled" } }).distinct("job_reference"),
    SkippedJobNumber.find(technicianId ? { technician_id: technicianId } : {}).lean(),
  ]);
  const usedSet = new Set(usedElsewhere.map((r) => Number(String(r).trim())));
  const rowOf = new Map(rows.map((r) => [`${r.technician_id}|${r.number}`, r]));
  return gaps
    .filter((g) => !usedSet.has(g.number))
    .map((g) => {
      const row = rowOf.get(`${g.technician_id}|${g.number}`);
      return {
        ...g,
        asked_at: row?.asked_at || null,
        answer: row?.answer || "",
        note: row?.note || "",
        answered_by_technician: Boolean(row?.answered_by_technician),
        answered_at: row?.answered_at || null,
        closed: Boolean(row?.closed),
        closed_by: row?.closed_by || "",
        closed_at: row?.closed_at || null,
      };
    })
    .sort((a, b) => Number(a.closed) - Number(b.closed) || new Date(b.after.at) - new Date(a.after.at) || a.number - b.number);
}

async function ask({ technicianId, number, by }) {
  await SkippedJobNumber.findOneAndUpdate(
    { technician_id: technicianId, number },
    { $set: { asked_at: new Date(), asked_by: by }, $setOnInsert: { countryCode: currentCountryCode() || "QA" } },
    { upsert: true, setDefaultsOnInsert: true, new: true }
  );
}

async function close({ technicianId, number, answer, note, by }) {
  if (!SkippedJobNumber.SKIPPED_NUMBER_ANSWERS.includes(answer)) {
    throw refuse(400, "BAD_ANSWER", "Choose what happened to this number.");
  }
  const now = new Date();
  return SkippedJobNumber.findOneAndUpdate(
    { technician_id: technicianId, number },
    {
      $set: { answer, note: text(note, 300), closed: true, closed_by: by, closed_at: now },
      $setOnInsert: { answered_at: now, answered_by: by, countryCode: currentCountryCode() || "QA" },
    },
    { upsert: true, setDefaultsOnInsert: true, new: true, lean: true }
  );
}

module.exports = { MAX_GAP, findSkipped, ask, close };
