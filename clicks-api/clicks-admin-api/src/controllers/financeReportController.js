/**
 * Monthly report: one page that answers "how did the month go?" from the
 * same figures the rest of the finance portal shows.
 */
const Job = require("../models/Job");
const {
  Technician,
  Vendor,
  VendorPurchase,
  TechnicianSettlement,
} = require("../../../clicks-shared/models");
const { str } = require("../../../clicks-shared/utils/coerce");
const { moneyForJobs, JOB_MONEY_FIELDS, SCAN_MAX_ROWS } = require("./financePortalController");
const { cashTotals } = require("./financeCashboxController");
const { feeReport } = require("../../../clicks-shared/services/inspectionFeeReport");
const { feeSetting } = require("../../../clicks-shared/services/inspectionFee");
const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");

const QATAR_UTC_OFFSET_MS = 3 * 60 * 60 * 1000;
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

function roundMoney(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function qatarMonth() {
  return new Date(Date.now() + QATAR_UTC_OFFSET_MS).toISOString().slice(0, 7);
}

function monthBounds(month) {
  const [year, m] = month.split("-").map(Number);
  const lastDay = new Date(Date.UTC(year, m, 0)).getUTCDate();
  const from = `${month}-01`;
  const to = `${month}-${String(lastDay).padStart(2, "0")}`;
  return {
    from,
    to,
    range: {
      $gte: new Date(`${from}T00:00:00.000+03:00`),
      $lte: new Date(`${to}T23:59:59.999+03:00`),
    },
  };
}

const METHOD_ORDER = ["cash", "fawran", "card", "wallet", "pay_later", "membership", "waived", ""];

async function monthlyReport(req, res) {
  try {
    const month = str(req.query.month).trim() || qatarMonth();
    if (!MONTH_RE.test(month)) {
      return res.status(400).json({ message: "Month must look like 2026-09" });
    }
    const { from, to, range } = monthBounds(month);

    const completedQuery = {
      job_status: "completed",
      $or: [{ completed_at: range }, { completed_at: null, createdAt: range }],
    };
    const [completedCount, jobs, cancelled, cancelFeeDue, closedSettlements, cash, fees] =
      await Promise.all([
        Job.countDocuments(completedQuery),
        Job.find(completedQuery)
          .select(`${JOB_MONEY_FIELDS} assignedTechnician legacyTechnicianName`)
          .sort({ completed_at: -1, createdAt: -1 })
          .limit(SCAN_MAX_ROWS)
          .lean(),
        Job.countDocuments({ job_status: "cancelled", cancelled_at: range }),
        Job.countDocuments({ job_status: "cancelled", cancelled_at: range, cancel_fee_due: true }),
        TechnicianSettlement.find({ status: "closed", closed_at: range })
          .select("totals collected_amount")
          .lean(),
        cashTotals({ from, to }),
        feeReport({ range }),
      ]);

    const money = await moneyForJobs(jobs);
    const totals = { revenue: 0, cost: 0, gross_profit: 0, refunded: 0, waived: 0, audited: 0 };
    const byMethod = new Map();
    const byTechnician = new Map();
    for (const job of jobs) {
      const figures = money.get(String(job._id));
      totals.revenue += figures.revenue;
      totals.cost += figures.cost;
      totals.gross_profit += figures.net;
      totals.refunded += figures.refunded;
      totals.waived += figures.waived;
      if (figures.audited) totals.audited += 1;

      const method = job.payment_method || "";
      const methodRow = byMethod.get(method) || { method, jobs: 0, revenue: 0 };
      methodRow.jobs += 1;
      methodRow.revenue += figures.revenue;
      byMethod.set(method, methodRow);

      const techKey = job.assignedTechnician ? String(job.assignedTechnician) : "";
      const techRow =
        byTechnician.get(techKey) ||
        { technician_id: techKey || null, name: "", jobs: 0, revenue: 0, cost: 0, gross_profit: 0 };
      techRow.jobs += 1;
      techRow.revenue += figures.revenue;
      techRow.cost += figures.cost;
      techRow.gross_profit += figures.net;
      if (!techKey && !techRow.name) techRow.name = job.legacyTechnicianName || "No technician";
      byTechnician.set(techKey, techRow);
    }

    const jobIds = jobs.map((job) => job._id);
    const techIds = [...byTechnician.keys()].filter(Boolean);
    const [techs, vendorSpend] = await Promise.all([
      techIds.length
        ? Technician.find({ _id: { $in: techIds } }).select("firstName lastName").lean()
        : [],
      jobIds.length
        ? VendorPurchase.aggregate([
            { $match: { job_id: { $in: jobIds }, is_void: false } },
            {
              $group: {
                _id: "$vendor_id",
                spend: { $sum: "$total_cost" },
                discount: { $sum: { $ifNull: ["$discount", 0] } },
                lines: { $sum: 1 },
              },
            },
            { $sort: { spend: -1 } },
            { $limit: 50 },
          ])
        : [],
    ]);
    for (const tech of techs) {
      const row = byTechnician.get(String(tech._id));
      if (row) row.name = `${tech.firstName || ""} ${tech.lastName || ""}`.trim() || "Technician";
    }
    const vendorIds = vendorSpend.map((row) => row._id).filter(Boolean);
    const vendors = vendorIds.length
      ? await Vendor.find({ _id: { $in: vendorIds } }).select("name").lean()
      : [];
    const vendorName = new Map(vendors.map((vendor) => [String(vendor._id), vendor.name]));

    // What the technicians' settlements closed this month recorded.
    const settled = {
      closed: closedSettlements.length,
      cash_to_collect: 0,
      received: 0,
      short: 0,
      over: 0,
      petrol: 0,
      work_expenses: 0,
      battery_restock: 0,
    };
    for (const row of closedSettlements) {
      const due = Number(row.totals?.cash_to_collect) || 0;
      const got = Number(row.collected_amount) || 0;
      settled.cash_to_collect += due;
      settled.received += got;
      if (got < due) settled.short += due - got;
      if (got > due) settled.over += got - due;
      settled.petrol += Number(row.totals?.petrol) || 0;
      settled.work_expenses +=
        (Number(row.totals?.work_expense_cash) || 0) + (Number(row.totals?.work_expense_fawran) || 0);
      settled.battery_restock +=
        (Number(row.totals?.battery_restock_cash) || 0) +
        (Number(row.totals?.battery_restock_fawran) || 0);
    }
    for (const key of Object.keys(settled)) {
      if (key !== "closed") settled[key] = roundMoney(settled[key]);
    }

    const grossProfit = roundMoney(totals.gross_profit);
    const runningCosts = roundMoney(settled.petrol + settled.work_expenses);

    res.json({
      month,
      from,
      to,
      jobs: {
        completed: completedCount,
        // More jobs than were added up (see SCAN_MAX_ROWS).
        truncated: completedCount > jobs.length,
        audited: totals.audited,
        not_audited: jobs.length - totals.audited,
        revenue: roundMoney(totals.revenue),
        cost: roundMoney(totals.cost),
        gross_profit: grossProfit,
        refunded: roundMoney(totals.refunded),
        waived: roundMoney(totals.waived),
      },
      // Petrol and work expenses come from settlements closed in the month:
      // they are costs of running the vans, not of any one job.
      running_costs: runningCosts,
      // Inspection fees paid by card are income on top of the jobs (a fee is
      // kept even when its job was cancelled), so they are added here and
      // never to a job's revenue. Zero while the fee is off.
      profit_after_running_costs: roundMoney(grossProfit + fees.net - runningCosts),
      inspection_fees: { enabled: feeSetting().enabled, ...fees },
      by_method: [...byMethod.values()]
        .map((row) => ({ ...row, revenue: roundMoney(row.revenue) }))
        .sort((a, b) => METHOD_ORDER.indexOf(a.method) - METHOD_ORDER.indexOf(b.method)),
      by_technician: [...byTechnician.values()]
        .map((row) => ({
          ...row,
          revenue: roundMoney(row.revenue),
          cost: roundMoney(row.cost),
          gross_profit: roundMoney(row.gross_profit),
        }))
        .sort((a, b) => b.revenue - a.revenue),
      by_vendor: vendorSpend.map((row) => ({
        vendor_id: row._id,
        name: vendorName.get(String(row._id)) || "Unknown vendor",
        spend: roundMoney(row.spend),
        discount: roundMoney(row.discount),
        lines: row.lines,
      })),
      settlements: settled,
      cash: cash,
      cancelled: { count: cancelled, fee_due: cancelFeeDue },
    });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to build the monthly report", error: err.message });
  }
}

module.exports = { monthlyReport };
