const Job = require("clicks-shared/models/Job");
const Technician = require("clicks-shared/models/Technician");
const SOSRequest = require("clicks-shared/models/SOSRequest");
const Customer = require("clicks-shared/models/Customer");
const Vehicle = require("clicks-shared/models/Vehicle");
const VehicleInsurance = require("clicks-shared/models/VehicleInsurance");
const {
  COMPLETED,
} = require("clicks-shared/utils/dashboardRevenue");
const { cachedCount } = require("clicks-shared/utils/cachedCount");
const { getCachedPayload } = require("clicks-shared/utils/payloadCache");
const {
  getDashboardStatsDoc,
} = require("../services/statsRefresher");
const { startOfQatarDay, endOfQatarDay } = require("../utils/qatarDay");
const { ONGOING_JOB_STATUSES } = require("clicks-shared/constants/jobStatuses");
const Lead = require("clicks-shared/models/Lead");
const ServiceRequest = require("clicks-shared/models/ServiceRequest");
const MoneyRequest = require("clicks-shared/models/MoneyRequest");
const CustomerSubscription = require("clicks-shared/models/CustomerSubscription");
const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");
const { FULL_ACCESS } = require("../middleware/rbac");
const { perMarketState, currentTimezone } = require("clicks-shared/utils/countryContext");
const ONGOING = ONGOING_JOB_STATUSES;

const OPEN_LEAD_STATUSES =
  Lead.OPEN_LEAD_STATUSES || ["new", "contacted", "qualified"];

function pctChange(current, previous) {
  const cur = Number(current) || 0;
  const prev = Number(previous) || 0;
  if (prev === 0) return cur > 0 ? 100 : 0;
  return Number((((cur - prev) / prev) * 100).toFixed(1));
}

// The business runs on Qatar time (UTC+3, no DST) while the container runs UTC,
// so "today" must be a Qatar-local day — see utils/qatarDay.js.
function startOfDay(d = new Date()) {
  return startOfQatarDay(d);
}

function endOfDay(d = new Date()) {
  return endOfQatarDay(d);
}

function completionDateExpr() {
  return { $ifNull: ["$completed_at", "$updatedAt"] };
}

function completedInWindowMatch(startDate) {
  // Prefer the { job_status, completed_at } index. $expr cannot use it.
  return {
    job_status: { $in: COMPLETED },
    completed_at: { $gte: startDate },
  };
}

/**
 * Charts count days and hours on the market's clock (Qatar's by default).
 * $dateToString used UTC, so a job finished at 01:30 Qatar time was drawn on
 * the day before, and the 24-hour chart was three hours out.
 */
function dateBucket(dateFormat) {
  return {
    $dateToString: {
      format: dateFormat,
      date: completionDateExpr(),
      timezone: currentTimezone("Asia/Qatar"),
    },
  };
}

function timeframeWindow(timeframe) {
  const startDate = new Date();
  let dateFormat = "%Y-%m-%d";

  switch (timeframe) {
    case "24hours":
      startDate.setHours(startDate.getHours() - 24);
      dateFormat = "%Y-%m-%d %H:00";
      break;
    case "7days":
      startDate.setDate(startDate.getDate() - 7);
      break;
    case "30days":
      startDate.setDate(startDate.getDate() - 30);
      break;
    case "12months":
    default:
      startDate.setMonth(startDate.getMonth() - 12);
      dateFormat = "%Y-%m";
      break;
  }

  return { startDate, dateFormat };
}

const SERIES_TTL_MS = 60000;
const TECH_PERF_TTL_MS = 60000;

/**
 * The summary and the sidebar badges are refetched by every open admin tab as
 * soon as an SOS, a booking or a job event arrives. They were behind a payload
 * cache that hands out the previous copy past its 20-30 s life (for up to two
 * minutes) and refreshes in the background, so that refetch got the numbers
 * from before the event and the screen caught up only one poll later. Now a
 * one-second memo merges the burst of tabs into one read, and nothing older
 * is ever served. The counts inside use the same short life.
 */
const LIVE_MEMO_MS = 1000;
const LIVE_COUNT_TTL_MS = 1000;
const liveMemoStates = [];

/** Forget the memos (between tests). */
function clearDashboardLiveMemos() {
  for (const state of liveMemoStates) state.clearAll();
}

function liveMemo() {
  const state = perMarketState(() => ({ at: 0, value: null, pending: null }));
  liveMemoStates.push(state);
  return function read(load) {
    const memo = state.value;
    if (memo.pending) return memo.pending;
    if (memo.value && Date.now() - memo.at < LIVE_MEMO_MS) return Promise.resolve(memo.value);
    const pending = load().then(
      (value) => {
        if (memo.pending === pending) Object.assign(memo, { at: Date.now(), value, pending: null });
        return value;
      },
      (err) => {
        // Never serve the previous copy in place of a failed read.
        if (memo.pending === pending) Object.assign(memo, { at: 0, value: null, pending: null });
        throw err;
      }
    );
    memo.pending = pending;
    return pending;
  };
}

const readNavBadges = liveMemo();
const readSummary = liveMemo();

const liveCount = (model, query, key) =>
  cachedCount(model, query, { ttlMs: LIVE_COUNT_TTL_MS, key });

// GET /api/dashboard/nav-badges — single payload for sidebar badge counts
async function getNavBadges(req, res) {
  try {
    const payload = await readNavBadges(async () => {
      const [sosPending, sosInCall, servicePending, openLeads, moneyWaiting, fawranWaiting] = await Promise.all([
        liveCount(SOSRequest, { status: "pending" }, "nav_sos_pending"),
        liveCount(SOSRequest, { status: "in_call" }, "nav_sos_in_call"),
        liveCount(ServiceRequest, { status: "pending" }, "nav_sr_pending"),
        liveCount(Lead, { status: { $in: OPEN_LEAD_STATUSES } }, "nav_leads_open"),
        liveCount(MoneyRequest, { status: "waiting" }, "nav_money_waiting"),
        // Packages technicians sold by Fawran, waiting for the money to be confirmed.
        liveCount(
          CustomerSubscription,
          { source: "technician", status: "pending_payment", "sale.method": "fawran", "sale.finance_status": "waiting" },
          "nav_package_fawran_waiting"
        ),
      ]);
      return {
        sos: sosPending + sosInCall,
        serviceRequests: servicePending,
        openLeads,
        moneyRequestsWaiting: moneyWaiting,
        packageSalesFawranWaiting: fawranWaiting,
      };
    });
    // Money requests and package sales are finance's: only full admins see them in the menu.
    if (FULL_ACCESS.has(req.user?.role)) return res.json(payload);
    const { moneyRequestsWaiting, packageSalesFawranWaiting, ...forOps } = payload;
    res.json(forOps);
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to fetch nav badges", error: err.message });
  }
}

/**
 * Money is for full admins. The earnings card was hidden from dispatchers on
 * the website, but the amounts still reached their browser.
 */
function summaryForRole(payload, req) {
  if (FULL_ACCESS.has(req.user?.role)) return payload;
  const rest = { ...payload };
  delete rest.earnings;
  return { ...rest, trends: { completedJobsPct: payload.trends?.completedJobsPct ?? 0 } };
}

// GET /api/dashboard/summary — ops + KPI snapshot for the admin Dashboard
async function getDashboardSummary(req, res) {
  try {
    const payload = await readSummary(buildDashboardSummary);
    res.json(summaryForRole(payload, req));
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({
      message: "Failed to fetch dashboard summary",
      error: err.message,
    });
  }
}

async function buildDashboardSummary() {
    const todayStart = startOfDay();
    const todayEnd = endOfDay();
    const yesterdayStart = startOfDay(new Date(Date.now() - 86400000));
    const yesterdayEnd = endOfDay(new Date(Date.now() - 86400000));

    // Never run full-collection revenue/source aggregations on the request path.
    // statsRefresher materializes them in the background.
    const statsDoc = await getDashboardStatsDoc();
    const materialized = statsDoc?.value || {};
    const statsComputedAt = statsDoc?.computed_at;

    const [
      jobsTotal,
      jobsCompleted,
      jobsOngoing,
      jobsOnHold,
      jobsPending,
      jobsCancelled,
      jobsEnRoute,
      jobsArrived,
      jobsInProgress,
      jobsAtGarage,
      jobsReturning,
      completedToday,
      completedYesterday,
      techsActive,
      techsOnline,
      techsOnJob,
      techsOffline,
      sosPending,
      sosInCall,
      pendingJobs,
      waitingSos,
      vehiclesTotal,
      clientsTotal,
      insuredTotal,
    ] = await Promise.all([
      cachedCount(Job, {}, { ttlMs: LIVE_COUNT_TTL_MS, key: "jobs_total" }),
      cachedCount(Job, { job_status: { $in: COMPLETED } }, { ttlMs: LIVE_COUNT_TTL_MS, key: "jobs_completed" }),
      cachedCount(Job, { job_status: { $in: ONGOING } }, { ttlMs: LIVE_COUNT_TTL_MS, key: "jobs_ongoing" }),
      cachedCount(Job, { job_status: "on_hold" }, { ttlMs: LIVE_COUNT_TTL_MS, key: "jobs_on_hold" }),
      cachedCount(Job, { job_status: "pending" }, { ttlMs: LIVE_COUNT_TTL_MS, key: "jobs_pending" }),
      cachedCount(Job, { job_status: "cancelled" }, { ttlMs: LIVE_COUNT_TTL_MS, key: "jobs_cancelled" }),
      cachedCount(Job, { job_status: "en_route" }, { ttlMs: LIVE_COUNT_TTL_MS, key: "jobs_en_route" }),
      cachedCount(Job, { job_status: "arrived" }, { ttlMs: LIVE_COUNT_TTL_MS, key: "jobs_arrived" }),
      cachedCount(Job, { job_status: "in_progress" }, { ttlMs: LIVE_COUNT_TTL_MS, key: "jobs_in_progress" }),
      cachedCount(
        Job,
        { "garage.phase": "at_garage" },
        { ttlMs: LIVE_COUNT_TTL_MS, key: "jobs_at_garage" }
      ),
      cachedCount(
        Job,
        { "garage.phase": "returning" },
        { ttlMs: LIVE_COUNT_TTL_MS, key: "jobs_returning" }
      ),
      cachedCount(
        Job,
        { job_status: { $in: COMPLETED }, completed_at: { $gte: todayStart, $lte: todayEnd } },
        { ttlMs: LIVE_COUNT_TTL_MS, key: "completed_today" }
      ),
      cachedCount(
        Job,
        {
          job_status: { $in: COMPLETED },
          completed_at: { $gte: yesterdayStart, $lte: yesterdayEnd },
        },
        { ttlMs: LIVE_COUNT_TTL_MS, key: "completed_yesterday" }
      ),
      // "Total Active Technicians": approved and switched on, not applicants.
      cachedCount(
        Technician,
        { isActive: true, applicationStatus: "Approved" },
        { ttlMs: LIVE_COUNT_TTL_MS, key: "techs_active_approved" }
      ),
      cachedCount(
        Technician,
        { isActive: true, currentStatus: "Online" },
        { ttlMs: LIVE_COUNT_TTL_MS, key: "techs_online" }
      ),
      cachedCount(
        Technician,
        { isActive: true, currentStatus: "On Job" },
        { ttlMs: LIVE_COUNT_TTL_MS, key: "techs_on_job" }
      ),
      cachedCount(
        Technician,
        {
          isActive: true,
          $or: [{ currentStatus: "Offline" }, { currentStatus: { $exists: false } }],
        },
        { ttlMs: LIVE_COUNT_TTL_MS, key: "techs_offline" }
      ),
      cachedCount(SOSRequest, { status: "pending" }, { ttlMs: LIVE_COUNT_TTL_MS, key: "sos_pending" }),
      cachedCount(SOSRequest, { status: "in_call" }, { ttlMs: LIVE_COUNT_TTL_MS, key: "sos_in_call" }),
      Job.find({ job_status: "pending" })
        .sort({ dateTime: 1 })
        .limit(5)
        .select(
          "clientName clientMobileNumber issue jobType location dateTime price business_id businessName created_by_technician createdByTechnicianName"
        )
        .lean(),
      SOSRequest.find({ status: { $in: ["pending", "in_call"] } })
        .sort({ createdAt: 1 })
        .limit(5)
        .populate("customer_id", "first_name last_name phone_number")
        .select("status createdAt location customer_id")
        .lean(),
      cachedCount(Vehicle, {}, { ttlMs: 30000, key: "fleet_vehicles" }),
      cachedCount(Customer, {}, { ttlMs: 30000, key: "fleet_clients" }),
      cachedCount(VehicleInsurance, {}, { ttlMs: 30000, key: "fleet_insured" }),
    ]);

    const topSourcesRaw = Array.isArray(materialized?.topSources)
      ? materialized.topSources
      : [];
    const topSubSourcesRaw = Array.isArray(materialized?.topSubSources)
      ? materialized.topSubSources
      : [];

    const topSources = topSourcesRaw.map((row) => ({
      ...row,
      percentage:
        jobsTotal > 0 ? Math.round((row.count / jobsTotal) * 100) : 0,
    }));

    const topSubSources = topSubSourcesRaw.map((row) => ({
      ...row,
      percentage:
        jobsTotal > 0 ? Math.round((row.count / jobsTotal) * 100) : 0,
    }));

    const earningsAllTime = Number(materialized.earnings?.totalAllTime) || 0;
    const earningsToday = Number(materialized.earnings?.today) || 0;
    const earningsYesterday = Number(materialized.earnings?.yesterday) || 0;

    const sosWaitingList = waitingSos.map((s) => {
      const c = s.customer_id;
      const name = c
        ? `${c.first_name || ""} ${c.last_name || ""}`.trim()
        : "Customer";
      return {
        _id: s._id,
        status: s.status,
        createdAt: s.createdAt,
        customerName: name || "Customer",
        customerPhone: c?.phone_number || "",
      };
    });

    const currency = require("../../../clicks-shared/utils/countryContext").currentCurrency("QAR");
    const payload = {
      generatedAt: new Date().toISOString(),
      // The market's currency, for every role (the amounts below are full admins').
      currency,
      stats_computed_at: statsComputedAt ? new Date(statsComputedAt).toISOString() : null,
      jobs: {
        total: jobsTotal,
        completed: jobsCompleted,
        ongoing: jobsOngoing,
        onHold: jobsOnHold,
        pending: jobsPending,
        cancelled: jobsCancelled,
        enRoute: jobsEnRoute,
        arrived: jobsArrived,
        inProgress: jobsInProgress,
        atGarage: jobsAtGarage,
        returning: jobsReturning,
        completedToday,
        completedYesterday,
        pendingList: pendingJobs,
      },
      technicians: {
        active: techsActive,
        online: techsOnline,
        onJob: techsOnJob,
        offline: techsOffline,
      },
      sos: {
        pending: sosPending,
        inCall: sosInCall,
        open: sosPending + sosInCall,
        waitingList: sosWaitingList,
      },
      earnings: {
        totalAllTime: earningsAllTime,
        today: earningsToday,
        yesterday: earningsYesterday,
        currency,
      },
      fleet: {
        vehicles: vehiclesTotal,
        clients: clientsTotal,
        insuredVehicles: insuredTotal,
      },
      trends: {
        completedJobsPct: pctChange(completedToday, completedYesterday),
        earningsPct: pctChange(earningsToday, earningsYesterday),
      },
      sources: {
        top: topSources,
        subSources: topSubSources,
      },
    };
    return payload;
}

// GET /api/dashboard/earnings?timeframe=12months|30days|7days|24hours
async function getEarningsData(req, res) {
  try {
    const { timeframe = "12months" } = req.query;
    const payload = await getCachedPayload(
      `clicks:admin:payload:earnings:${timeframe}`,
      SERIES_TTL_MS,
      async () => {
      const { startDate, dateFormat } = timeframeWindow(timeframe);
      const earningsData = await Job.aggregate([
        {
          $match: completedInWindowMatch(startDate),
        },
        {
          $group: {
            _id: dateBucket(dateFormat),
            totalEarnings: { $sum: { $ifNull: ["$price", 0] } },
            jobCount: { $sum: 1 },
          },
        },
        { $sort: { _id: 1 } },
      ]);
      const formattedData = earningsData.map((item) => ({
        date: item._id,
        earnings: item.totalEarnings,
        jobs: item.jobCount,
      }));
      const totalEarnings = formattedData.reduce((sum, item) => sum + item.earnings, 0);
      return {
        timeframe,
        data: formattedData,
        totalEarnings,
        currency: require("../../../clicks-shared/utils/countryContext").currentCurrency("QAR"),
      };
    });
    res.json(payload);
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to fetch earnings data", error: err.message });
  }
}

// GET /api/dashboard/job-completion?timeframe=12months|30days|7days|24hours
async function getJobCompletionData(req, res) {
  try {
    const { timeframe = "12months" } = req.query;
    const payload = await getCachedPayload(
      `clicks:admin:payload:jobs:${timeframe}`,
      SERIES_TTL_MS,
      async () => {
      const { startDate, dateFormat } = timeframeWindow(timeframe);
      const jobData = await Job.aggregate([
        {
          $match: completedInWindowMatch(startDate),
        },
        {
          $group: {
            _id: dateBucket(dateFormat),
            totalJobs: { $sum: 1 },
          },
        },
        { $sort: { _id: 1 } },
      ]);
      return {
        timeframe,
        data: jobData.map((item) => ({
          date: item._id,
          jobs: item.totalJobs,
        })),
      };
    });
    res.json(payload);
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to fetch job completion data", error: err.message });
  }
}

// GET /api/dashboard/technician-performance
async function getTechnicianPerformance(req, res) {
  try {
    const payload = await getCachedPayload(
      "clicks:admin:payload:tech-performance",
      TECH_PERF_TTL_MS,
      async () => {
    const technicians = await Technician.find({ isActive: true })
      .select("_id firstName")
      .lean();
    const techById = new Map(technicians.map((t) => [String(t._id), t.firstName]));
    const techIds = technicians.map((t) => t._id);

    const grouped = await Job.aggregate([
      {
        $match: techIds.length
          ? { assignedTechnician: { $in: techIds } }
          : { assignedTechnician: { $ne: null } },
      },
      {
        $group: {
          _id: { tech: "$assignedTechnician", status: "$job_status" },
          count: { $sum: 1 },
        },
      },
    ]);

    const statsByTech = new Map();
    for (const row of grouped) {
      const techId = String(row._id.tech);
      if (!techById.has(techId)) continue;
      if (!statsByTech.has(techId)) {
        statsByTech.set(techId, { completed: 0, inProgress: 0, cancelled: 0 });
      }
      const bucket = statsByTech.get(techId);
      const status = row._id.status;
      if (COMPLETED.includes(status)) bucket.completed += row.count;
      else if (ONGOING.includes(status)) bucket.inProgress += row.count;
      else if (status === "cancelled") bucket.cancelled += row.count;
    }

    const performanceData = [...statsByTech.entries()].map(([techId, counts]) => ({
      technicianId: techId,
      name: techById.get(techId),
      ...counts,
      total: counts.completed + counts.inProgress + counts.cancelled,
    }));

    performanceData.sort((a, b) => b.completed - a.completed || b.total - a.total);

    return { data: performanceData.slice(0, 6) };
      }
    );
    res.json(payload);
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to fetch technician performance data", error: err.message });
  }
}

// GET /api/dashboard/earnings-by-date?date=2025-11-20
async function getEarningsByDate(req, res) {
  try {
    const { date } = req.query;

    if (!date) {
      return res.status(400).json({ message: "Date parameter is required" });
    }

    const parsed = new Date(date);
    if (Number.isNaN(parsed.getTime())) {
      return res.status(400).json({ message: "Invalid date parameter" });
    }

    // Qatar-local day, not UTC — otherwise this reported 03:00..02:59 Qatar.
    const startDate = startOfDay(parsed);
    const endDate = endOfDay(parsed);

    const earningsAgg = await Job.aggregate([
      {
        $match: {
          job_status: { $in: COMPLETED },
          $or: [
            { completed_at: { $gte: startDate, $lte: endDate } },
            {
              $and: [
                { $or: [{ completed_at: null }, { completed_at: { $exists: false } }] },
                { updatedAt: { $gte: startDate, $lte: endDate } },
              ],
            },
          ],
        },
      },
      {
        $group: {
          _id: null,
          totalEarnings: { $sum: { $ifNull: ["$price", 0] } },
          jobCount: { $sum: 1 },
        },
      },
    ]);

    const row = earningsAgg[0] || {};
    const totalEarnings = Number(row.totalEarnings) || 0;
    const jobCount = row.jobCount || 0;

    res.json({
      date,
      totalEarnings,
      jobCount,
      currency: require("../../../clicks-shared/utils/countryContext").currentCurrency("QAR"),
    });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to fetch earnings by date", error: err.message });
  }
}

module.exports = {
  getNavBadges,
  getDashboardSummary,
  getEarningsData,
  getEarningsByDate,
  getJobCompletionData,
  getTechnicianPerformance,
  clearDashboardLiveMemos,
};
