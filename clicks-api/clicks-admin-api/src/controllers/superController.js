/**
 * Head office (Super Admin only): the markets side by side.
 *
 *   GET /api/super/comparison?from=&to=
 *
 * One row per market, the same measures in each. Counts, minutes and rates
 * can be compared across rows. Money cannot: each market's revenue is in its
 * own currency and says so, and nothing here adds one market's money to
 * another's or converts it. There is no total row.
 */
const {
  Job,
  SOSRequest,
  Technician,
  Customer,
  CustomerSubscription,
} = require("../../../clicks-shared/models");
const {
  listCountries,
  countryMatch,
  marketFlags,
  countryFlagsFromLaunchFlags,
} = require("../../../clicks-shared/services/countryRegistry");
const {
  runInCountryScope,
  runUnscoped,
} = require("../../../clicks-shared/utils/countryContext");
const { startOfBusinessDay } = require("../../../clicks-shared/utils/businessClock");
const { revenueForDayWindow } = require("../../../clicks-shared/utils/dashboardRevenue");
const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");

const metric = (value, unit, currency = null) => ({ value, unit, currency });

function round(n, places = 1) {
  if (n == null || !Number.isFinite(n)) return null;
  const f = 10 ** places;
  return Math.round(n * f) / f;
}

function median(values) {
  const sorted = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function parseDate(raw) {
  if (raw == null || raw === "") return null;
  const d = new Date(String(raw));
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * One market's row. Runs inside that market, so every query below only sees
 * its rows.
 */
async function rowFor(country, { from, to }) {
  const now = new Date();
  // Without a range: today, by the market's own clock.
  const start = from || startOfBusinessDay(country.timezone, now);
  const end = to || now;
  const created = { createdAt: { $gte: start, $lte: end } };

  const [roster, online, jobs, cancelled, assignedJobs, sosWaiting, revenue, everHadJobs] =
    await Promise.all([
      Technician.countDocuments({ isActive: true, applicationStatus: "Approved" }),
      Technician.countDocuments({ isActive: true, currentStatus: { $in: ["Online", "On Job"] } }),
      Job.countDocuments(created),
      Job.countDocuments({ ...created, job_status: "cancelled" }),
      Job.find({ ...created, assigned_at: { $ne: null } })
        .select("createdAt assigned_at sos_request_id service_request_id")
        .lean(),
      SOSRequest.countDocuments({ status: "pending" }),
      revenueForDayWindow(Job, start, end),
      Job.exists({}),
    ]);

  const minutes = (j) => (new Date(j.assigned_at) - new Date(j.createdAt)) / 60000;
  const fromSos = assignedJobs.filter((j) => j.sos_request_id).map(minutes);
  const booked = assignedJobs.filter((j) => !j.sos_request_id && j.service_request_id).map(minutes);

  // Packages: only where the market sells them.
  const flags = marketFlags(country, serverSwitchesAllOn());
  let attach = null;
  if (flags.customerMembership) {
    const [holders, customers] = await Promise.all([
      CustomerSubscription.distinct("customer_id", { status: "active" }),
      Customer.countDocuments({ ...countryMatch(country.code), deleted_at: null }),
    ]);
    attach = customers > 0 ? round((holders.length / customers) * 100) : null;
  }

  return {
    code: country.code,
    brandName: country.brandName,
    currency: country.currency,
    timezone: country.timezone,
    window: { from: start.toISOString(), to: end.toISOString() },
    // live: open. paused: closed after having worked. launching: not opened yet.
    status: country.active ? "live" : everHadJobs ? "paused" : "launching",
    techs_online: metric(online, "people"),
    techs_roster: metric(roster, "people"),
    jobs: metric(jobs, "count"),
    jobs_per_online_tech: metric(online > 0 ? round(jobs / online, 2) : null, "ratio"),
    median_minutes_to_assign_sos: metric(round(median(fromSos)), "minutes"),
    median_minutes_to_assign_booked: metric(round(median(booked)), "minutes"),
    cancel_rate: metric(jobs > 0 ? round((cancelled / jobs) * 100) : null, "percent"),
    sos_waiting: metric(sosWaiting, "count"),
    // Not measured yet: refused pins are not recorded. Null, never a guess.
    pins_outside_zone_7d: metric(null, "count"),
    // In this market's own currency. Never add this across rows.
    revenue: metric(round(revenue, 2), "money", country.currency),
    membership_attach: metric(attach, "percent"),
  };
}

/**
 * The admin server does not own the launch switches (the customer server
 * does), so a market that follows the server is read from its recorded
 * switches here.
 */
function serverSwitchesAllOn() {
  // Every server-wide switch counted as on: only the market's own decide.
  return countryFlagsFromLaunchFlags({
    publicSos: true,
    publicSignup: true,
    customerMembership: true,
    skipcash: true,
    membershipCard: true,
    membershipAutoRenew: true,
    savedCards: true,
  });
}

// GET /api/super/comparison
async function comparison(req, res) {
  try {
    const from = parseDate(req.query.from);
    const to = parseDate(req.query.to);
    if ((req.query.from && !from) || (req.query.to && !to) || (from && to && from > to)) {
      return res.status(400).json({ message: "from and to must be dates, from before to", code: "INVALID_RANGE" });
    }
    const countries = await runUnscoped(() => listCountries());
    const rows = [];
    for (const country of countries) {
      // One market at a time, each inside its own scope.
      rows.push(await runInCountryScope(country, () => rowFor(country, { from, to })));
    }
    // No totals on purpose: see the note at the top of this file.
    res.json({ countries: rows });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to load the comparison" });
  }
}

module.exports = { comparison };
