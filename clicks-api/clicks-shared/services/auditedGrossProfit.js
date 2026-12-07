/**
 * A technician's gross profit as finance signed it off.
 *
 * Only jobs finance has audited count. For each, the figure is the gross
 * profit finance saved at the audit (price minus the job's costs), with a
 * later refund or a waived amount taken off, exactly as the finance portal
 * shows it. A job that is done but not audited yet adds nothing until it is.
 *
 * Owner, 7 Dec 2026: every earnings figure the technician sees is this one.
 * A technician with 100 finished jobs and none audited sees 0.
 */
const Job = require("../models/Job");
const { revenueAdjustments } = require("../utils/revenueAdjustments");
const { DAY_MS } = require("../utils/qatarCalendar");

const AUDITED_FIELDS =
  "finance_revenue finance_net_profit refunded_amount payment_method paid_amount completed_at finance_audited_at";

function roundMoney(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function auditedFilter(technicianId, extra = {}) {
  return {
    assignedTechnician: technicianId,
    finance_status: "audited",
    job_status: { $ne: "cancelled" },
    ...extra,
  };
}

/** One audited job's gross profit, less a refund or a waived amount. */
function auditedProfitOf(job) {
  const adjustments = revenueAdjustments(job, job.finance_revenue);
  return (Number(job.finance_net_profit) || 0) - adjustments.total;
}

/**
 * @returns {Promise<{ total: number, jobs: number, awaiting: number }>}
 *   total: gross profit of the audited jobs; jobs: how many are audited;
 *   awaiting: completed jobs finance has not audited yet.
 */
async function auditedGrossProfitForTechnician(technicianId) {
  const [audited, awaiting] = await Promise.all([
    Job.find(auditedFilter(technicianId)).select(AUDITED_FIELDS).lean(),
    Job.countDocuments({
      assignedTechnician: technicianId,
      job_status: "completed",
      finance_status: { $ne: "audited" },
    }),
  ]);
  let total = 0;
  for (const job of audited) total += auditedProfitOf(job);
  return { total: roundMoney(total), jobs: audited.length, awaiting };
}

/**
 * The week's audited gross profit, one entry a day for the 7 days from
 * `weekStart`. A job sits on the day it was done (completed_at; the audit
 * time when that is missing), and shows there once finance audits it.
 */
async function auditedGrossProfitByDay(technicianId, weekStart) {
  const weekEnd = new Date(weekStart.getTime() + 7 * DAY_MS);
  const inWeek = { $gte: weekStart, $lt: weekEnd };
  const days = Array.from({ length: 7 }, (_, i) => ({
    date: new Date(weekStart.getTime() + i * DAY_MS).toISOString(),
    amount: 0,
    dayIndex: i,
  }));
  const jobs = await Job.find(
    auditedFilter(technicianId, {
      $or: [{ completed_at: inWeek }, { completed_at: null, finance_audited_at: inWeek }],
    })
  )
    .select(AUDITED_FIELDS)
    .lean();
  for (const job of jobs) {
    const at = job.completed_at || job.finance_audited_at;
    if (!at) continue;
    const idx = Math.floor((new Date(at).getTime() - weekStart.getTime()) / DAY_MS);
    if (idx >= 0 && idx < 7) days[idx].amount += auditedProfitOf(job);
  }
  for (const day of days) day.amount = roundMoney(day.amount);
  return days;
}

module.exports = { auditedGrossProfitForTechnician, auditedGrossProfitByDay, auditedProfitOf };
