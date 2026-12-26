/**
 * Head office analytics: operations, customers and maps, country by country.
 *
 * Every function here that takes a `country` runs INSIDE that country
 * (runInCountryScope), so each query only sees its rows; `eachCountry` does
 * the stepping. Days, hours and months are the country's own (its time zone).
 * Money is answered in the country's own currency and in US dollars
 * (services/currencyUsd.js); sums across countries are in dollars only.
 */
const {
  Job,
  Technician,
  TechnicianEarnings,
  SOSRequest,
  ServiceRequest,
  Customer,
  CustomerSubscription,
  Lead,
  Refund,
  ContactUs,
  SupportTicket,
  CoverageMiss,
  Source,
} = require("../../../clicks-shared/models");
const { listCountries, countryMatch } = require("../../../clicks-shared/services/countryRegistry");
const { runInCountryScope, runUnscoped } = require("../../../clicks-shared/utils/countryContext");
const { startOfBusinessDay, DAY_MS } = require("../../../clicks-shared/utils/businessClock");
const { money, sumUsd, round2 } = require("../../../clicks-shared/services/currencyUsd");
const { jobTypeLabel } = require("../../../clicks-shared/constants/jobTypes");

const OPEN_JOB_STATUSES = ["assigned", "accepted", "en_route", "arrived", "in_progress", "on_hold"];
const MAX_DAYS = 366;

const round1 = (n) => (n == null || !Number.isFinite(n) ? null : Math.round(n * 10) / 10);
const pct = (part, whole) => (whole > 0 ? round1((part / whole) * 100) : null);
const ymd = (d) => d.toISOString().slice(0, 10);

/** Runs `fn(country)` inside each country, in code order. `only` narrows it. */
async function eachCountry(fn, { only = null } = {}) {
  const countries = (await runUnscoped(() => listCountries())).filter(
    (c) => !only || only.includes(c.code)
  );
  const out = [];
  for (const country of countries) {
    out.push(await runInCountryScope(country, () => fn(country)));
  }
  return out;
}

/** "QA,EG" from a query string, or null for every country. */
function parseOnly(raw) {
  const codes = String(raw || "")
    .split(",")
    .map((c) => c.trim().toUpperCase())
    .filter((c) => /^[A-Z]{2}$/.test(c));
  return codes.length ? codes : null;
}

const isDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ""));

/** Midnight of a local calendar day ("2026-11-26") in a time zone. */
function localDayStart(timezone, day) {
  const [y, m, d] = day.split("-").map(Number);
  // Noon UTC is the same calendar day in every zone this business works in.
  return startOfBusinessDay(timezone, new Date(Date.UTC(y, m - 1, d, 12)));
}

/** The local calendar day an instant falls on, as "YYYY-MM-DD". */
function localDayOf(timezone, instant) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(instant);
}

function addDays(day, n) {
  const [y, m, d] = day.split("-").map(Number);
  return ymd(new Date(Date.UTC(y, m - 1, d + n)));
}

/**
 * The period asked for, as calendar days. The same days are then read in each
 * country by its own clock. Without one: the last 30 days up to today.
 * @returns {{ from: string, to: string, days: number }}
 */
function parsePeriod(query = {}, { defaultDays = 30 } = {}) {
  const today = ymd(new Date());
  let to = isDay(query.to) ? query.to : today;
  let from = isDay(query.from) ? query.from : addDays(to, -(defaultDays - 1));
  if (from > to) [from, to] = [to, from];
  let days = Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS) + 1;
  if (days > MAX_DAYS) {
    from = addDays(to, -(MAX_DAYS - 1));
    days = MAX_DAYS;
  }
  return { from, to, days };
}

/** The same number of days, straight before. */
function previousPeriod(period) {
  const to = addDays(period.from, -1);
  return { from: addDays(to, -(period.days - 1)), to, days: period.days };
}

/** A period's first and last instants in one country. `end` is exclusive. */
function boundsFor(country, period) {
  return {
    start: localDayStart(country.timezone, period.from),
    end: localDayStart(country.timezone, addDays(period.to, 1)),
  };
}

function dayList(period) {
  const days = [];
  for (let i = 0; i < period.days; i += 1) days.push(addDays(period.from, i));
  return days;
}

const minutesBetween = (later, earlier) => ({
  $divide: [{ $subtract: [later, earlier] }, 60000],
});

// ONE rule for the two timings, used by every head-office page:
//
//   time to assign   from the job being made to a technician being assigned
//   time to arrive   from the technician being assigned to arriving
//
// A time is only counted when both ends exist and the second comes after the
// first: jobs typed in afterwards, or imported, can carry an "assigned" time
// long before they were made. Anything over six hours is a booking for later,
// not a wait, and is left out, or one booking made a week ahead would turn a
// 15-minute average into hours.
//
// A job made with its technician already chosen had no wait at all and
// counts as 0 minutes. Its "assigned" time is stamped a moment BEFORE the job
// is saved, so a minute's leeway keeps it in (it used to be left out, and the
// few jobs that did wait then made up the whole average: 11.9 minutes on
// 21 Dec 2026 when the day's 16 jobs averaged about 3).
const TIMING_CAP_MS = 6 * 60 * 60 * 1000;
const ASSIGN_LEEWAY_MS = 60 * 1000;
const assignedAfterMade = {
  $and: [
    { $ifNull: ["$assigned_at", false] },
    { $gte: ["$assigned_at", { $subtract: ["$createdAt", ASSIGN_LEEWAY_MS] }] },
    { $lte: [{ $subtract: ["$assigned_at", "$createdAt"] }, TIMING_CAP_MS] },
  ],
};
/** Made to assigned, in ms, never below 0 (see the leeway above). */
const assignWaitMs = { $max: [0, { $subtract: ["$assigned_at", "$createdAt"] }] };
const assignMinutes = { $divide: [assignWaitMs, 60000] };

// When a job really happened. The jobs brought over from the old system were
// saved on 31 Jul 2026 but carry their own, earlier date (dateTime); a booking
// made for later keeps the day it was made.
const jobHappened = { $min: ["$createdAt", { $ifNull: ["$dateTime", "$createdAt"] }] };

// A customer is a phone number: most jobs are booked by phone with the office
// and have no app account. Spaces, dashes and "+" are ignored.
const phoneKey = {
  $replaceAll: {
    input: { $replaceAll: { input: { $replaceAll: { input: { $trim: { input: { $toString: "$clientMobileNumber" } } }, find: " ", replacement: "" } }, find: "-", replacement: "" } },
    find: "+",
    replacement: "",
  },
};

/**
 * Every phone number on the country's jobs: when it was first seen, whether
 * it booked in [start, end), and how many of its jobs were completed.
 * One row per customer; runs inside the country.
 */
function customerRows(start, end) {
  return Job.aggregate([
    { $match: { clientMobileNumber: { $nin: ["", null] } } },
    {
      $group: {
        _id: phoneKey,
        first: { $min: jobHappened },
        completed: { $sum: { $cond: [{ $eq: ["$job_status", "completed"] }, 1, 0] } },
        booked: {
          $max: { $cond: [{ $and: [{ $gte: ["$createdAt", start] }, { $lt: ["$createdAt", end] }] }, 1, 0] },
        },
      },
    },
    { $match: { _id: { $ne: "" } } },
  ]).allowDiskUse(true);
}
const arrivedAfterAssigned = {
  $and: [
    { $ifNull: ["$arrived_at", false] },
    { $ifNull: ["$assigned_at", false] },
    { $gt: ["$arrived_at", "$assigned_at"] },
    { $lte: [{ $subtract: ["$arrived_at", "$assigned_at"] }, TIMING_CAP_MS] },
  ],
};

const head = (country) => ({
  code: country.code,
  name: country.names?.en || country.code,
  currency: country.currency,
  timezone: country.timezone,
  active: country.active === true,
});

// ---------------------------------------------------------------------------
// Operations
// ---------------------------------------------------------------------------

/** Headline numbers for one country over a period (jobs made in it). */
async function opsTotals(country, period) {
  const { start, end } = boundsFor(country, period);
  const created = { createdAt: { $gte: start, $lt: end } };
  const [row] = await Job.aggregate([
    { $match: created },
    {
      $group: {
        _id: null,
        jobs: { $sum: 1 },
        completed: { $sum: { $cond: [{ $eq: ["$job_status", "completed"] }, 1, 0] } },
        cancelled: { $sum: { $cond: [{ $eq: ["$job_status", "cancelled"] }, 1, 0] } },
        assigned: { $sum: { $cond: [{ $ifNull: ["$assigned_at", false] }, 1, 0] } },
        arrived: { $sum: { $cond: [{ $ifNull: ["$arrived_at", false] }, 1, 0] } },
        // Completed and paid: the last step of "where jobs are lost". A job
        // paid in advance and then cancelled is not a completed, paid job.
        paid: {
          $sum: {
            $cond: [
              { $and: [{ $eq: ["$job_status", "completed"] }, { $in: ["$payment_status", ["paid", "partially_refunded"]] }] },
              1,
              0,
            ],
          },
        },
        revenue: {
          $sum: { $cond: [{ $eq: ["$job_status", "completed"] }, { $ifNull: ["$price", 0] }, 0] },
        },
        assignMinutes: {
          $avg: {
            $cond: [
              assignedAfterMade,
              assignMinutes,
              null,
            ],
          },
        },
        arrivalMinutes: {
          $avg: {
            $cond: [
              arrivedAfterAssigned,
              minutesBetween("$arrived_at", "$assigned_at"),
              null,
            ],
          },
        },
        onSiteMinutes: {
          $avg: {
            $cond: [
              { $and: [{ $ifNull: ["$completed_at", false] }, { $ifNull: ["$started_at", false] }] },
              minutesBetween("$completed_at", "$started_at"),
              null,
            ],
          },
        },
        rated: { $sum: { $cond: [{ $gt: ["$rating", 0] }, 1, 0] } },
        ratingSum: { $sum: { $ifNull: ["$rating", 0] } },
        technicians: { $addToSet: "$assignedTechnician" },
      },
    },
  ]);
  const r = row || {};
  const jobs = r.jobs || 0;
  const completed = r.completed || 0;
  return {
    jobs,
    completed,
    cancelled: r.cancelled || 0,
    assigned: r.assigned || 0,
    arrived: r.arrived || 0,
    paid: r.paid || 0,
    cancel_rate: pct(r.cancelled || 0, jobs),
    completion_rate: pct(completed, jobs),
    revenue: money(r.revenue || 0, country),
    average_job: money(completed ? (r.revenue || 0) / completed : 0, country),
    minutes_to_assign: round1(r.assignMinutes),
    minutes_to_arrive: round1(r.arrivalMinutes),
    minutes_on_site: round1(r.onSiteMinutes),
    rating: r.rated ? Math.round((r.ratingSum / r.rated) * 100) / 100 : null,
    rated: r.rated || 0,
    technicians_with_jobs: (r.technicians || []).filter(Boolean).length,
  };
}

/** One point per local day: jobs, cancellations, revenue, speed, rating, sign-ups. */
async function dailySeries(country, period) {
  const { start, end } = boundsFor(country, period);
  const day = (field) => ({
    $dateToString: { format: "%Y-%m-%d", date: field, timezone: country.timezone },
  });
  const [made, done, signups] = await Promise.all([
    Job.aggregate([
      { $match: { createdAt: { $gte: start, $lt: end } } },
      {
        $group: {
          _id: day("$createdAt"),
          jobs: { $sum: 1 },
          cancelled: { $sum: { $cond: [{ $eq: ["$job_status", "cancelled"] }, 1, 0] } },
          assignMinutes: {
            $avg: {
              $cond: [
                assignedAfterMade,
                assignMinutes,
                null,
              ],
            },
          },
          arrivalMinutes: {
            $avg: {
              $cond: [
                arrivedAfterAssigned,
                minutesBetween("$arrived_at", "$assigned_at"),
                null,
              ],
            },
          },
          technicians: { $addToSet: "$assignedTechnician" },
        },
      },
    ]),
    // Money and ratings are counted with the job, on the day it was made:
    // the same rule as the period's own totals (opsTotals), so the days of a
    // chart always add up to the figure shown beside it.
    Job.aggregate([
      { $match: { job_status: "completed", createdAt: { $gte: start, $lt: end } } },
      {
        $group: {
          _id: day("$createdAt"),
          completed: { $sum: 1 },
          revenue: { $sum: { $ifNull: ["$price", 0] } },
          rated: { $sum: { $cond: [{ $gt: ["$rating", 0] }, 1, 0] } },
          ratingSum: { $sum: { $ifNull: ["$rating", 0] } },
        },
      },
    ]),
    // A new customer is a phone number whose first job in this country
    // falls on that day (most customers book by phone, with no app account).
    Job.aggregate([
      { $match: { clientMobileNumber: { $nin: ["", null] } } },
      { $group: { _id: phoneKey, first: { $min: jobHappened } } },
      { $match: { _id: { $ne: "" }, first: { $gte: start, $lt: end } } },
      { $group: { _id: day("$first"), customers: { $sum: 1 } } },
    ]).allowDiskUse(true),
  ]);
  const madeBy = new Map(made.map((r) => [r._id, r]));
  const doneBy = new Map(done.map((r) => [r._id, r]));
  const signupBy = new Map(signups.map((r) => [r._id, r.customers]));
  return dayList(period).map((key) => {
    const m = madeBy.get(key) || {};
    const d = doneBy.get(key) || {};
    const revenue = money(d.revenue || 0, country);
    return {
      day: key,
      jobs: m.jobs || 0,
      cancelled: m.cancelled || 0,
      cancel_rate: pct(m.cancelled || 0, m.jobs || 0),
      completed: d.completed || 0,
      revenue: revenue.amount,
      revenue_usd: revenue.usd,
      minutes_to_assign: round1(m.assignMinutes),
      minutes_to_arrive: round1(m.arrivalMinutes),
      rating: d.rated ? Math.round((d.ratingSum / d.rated) * 100) / 100 : null,
      technicians_with_jobs: (m.technicians || []).filter(Boolean).length,
      new_customers: signupBy.get(key) || 0,
    };
  });
}

/** Where jobs are lost on the way from made to paid, and what the app sent. */
async function funnel(country, period, totals) {
  const { start, end } = boundsFor(country, period);
  const created = { createdAt: { $gte: start, $lt: end } };
  const [sos, sosToJob, bookings, bookingsToJob] = await Promise.all([
    SOSRequest.countDocuments(created),
    SOSRequest.countDocuments({ ...created, job_id: { $ne: null } }),
    ServiceRequest.countDocuments(created),
    ServiceRequest.countDocuments({ ...created, job_id: { $ne: null } }),
  ]);
  const t = totals || (await opsTotals(country, period));
  const stage = (key, label, value) => ({ key, label, value, share: pct(value, t.jobs) });
  return {
    stages: [
      stage("jobs", "Jobs made", t.jobs),
      stage("assigned", "Technician assigned", t.assigned),
      stage("arrived", "Technician arrived", t.arrived),
      stage("completed", "Completed", t.completed),
      stage("paid", "Paid", t.paid),
    ],
    app_requests: {
      sos: { count: sos, became_jobs: sosToJob, share: pct(sosToJob, sos) },
      bookings: { count: bookings, became_jobs: bookingsToJob, share: pct(bookingsToJob, bookings) },
    },
  };
}

/** Jobs by weekday and hour of the country's own clock: 7 rows of 24. */
async function busyHours(country, period) {
  const { start, end } = boundsFor(country, period);
  const rows = await Job.aggregate([
    { $match: { createdAt: { $gte: start, $lt: end } } },
    {
      $group: {
        _id: {
          weekday: { $dayOfWeek: { date: "$createdAt", timezone: country.timezone } },
          hour: { $hour: { date: "$createdAt", timezone: country.timezone } },
        },
        jobs: { $sum: 1 },
      },
    },
  ]);
  // Sunday first, as the week runs here.
  const matrix = Array.from({ length: 7 }, () => Array(24).fill(0));
  let busiest = null;
  for (const row of rows) {
    const weekday = row._id.weekday - 1;
    matrix[weekday][row._id.hour] = row.jobs;
    if (!busiest || row.jobs > busiest.jobs) busiest = { weekday, hour: row._id.hour, jobs: row.jobs };
  }
  return { matrix, busiest };
}

async function serviceMix(country, period) {
  const { start, end } = boundsFor(country, period);
  const rows = await Job.aggregate([
    { $match: { createdAt: { $gte: start, $lt: end } } },
    {
      $group: {
        _id: "$jobType",
        jobs: { $sum: 1 },
        completed: { $sum: { $cond: [{ $eq: ["$job_status", "completed"] }, 1, 0] } },
        revenue: {
          $sum: { $cond: [{ $eq: ["$job_status", "completed"] }, { $ifNull: ["$price", 0] }, 0] },
        },
      },
    },
    { $sort: { jobs: -1 } },
  ]);
  const total = rows.reduce((n, r) => n + r.jobs, 0);
  return rows.map((r) => ({
    service: r._id || "Other",
    jobs: r.jobs,
    share: pct(r.jobs, total),
    completed: r.completed,
    revenue: money(r.revenue, country),
  }));
}

async function cancellations(country, period) {
  const { start, end } = boundsFor(country, period);
  const match = { createdAt: { $gte: start, $lt: end }, job_status: "cancelled" };
  const [byWho, reasons] = await Promise.all([
    Job.aggregate([{ $match: match }, { $group: { _id: "$cancelled_by", jobs: { $sum: 1 } } }]),
    Job.aggregate([
      { $match: match },
      { $group: { _id: { $ifNull: ["$cancellation_reason", ""] }, jobs: { $sum: 1 } } },
      { $sort: { jobs: -1 } },
      { $limit: 8 },
    ]),
  ]);
  const total = byWho.reduce((n, r) => n + r.jobs, 0);
  const who = { customer: 0, technician: 0, admin: 0, unknown: 0 };
  for (const r of byWho) who[who[r._id] === undefined ? "unknown" : r._id] += r.jobs;
  return {
    total,
    by: Object.entries(who).map(([key, jobs]) => ({ key, jobs, share: pct(jobs, total) })),
    reasons: reasons.map((r) => ({
      reason: String(r._id || "").trim() || "No reason given",
      jobs: r.jobs,
      share: pct(r.jobs, total),
    })),
  };
}

async function quality(country, period, totals) {
  const { start, end } = boundsFor(country, period);
  const range = { $gte: start, $lt: end };
  const [stars, contact, tickets, refunds] = await Promise.all([
    Job.aggregate([
      { $match: { rated_at: range, rating: { $gt: 0 } } },
      { $group: { _id: "$rating", count: { $sum: 1 } } },
    ]),
    ContactUs.countDocuments({ createdAt: range }),
    SupportTicket.countDocuments({ created_at: range }),
    Refund.aggregate([
      { $match: { createdAt: range, status: { $in: ["requested", "processing", "succeeded"] } } },
      {
        $group: {
          _id: null,
          count: { $sum: 1 },
          amount: { $sum: { $ifNull: ["$amount", 0] } },
          jobs: { $addToSet: "$job_id" },
        },
      },
    ]),
  ]);
  const rated = stars.reduce((n, r) => n + r.count, 0);
  const sum = stars.reduce((n, r) => n + r._id * r.count, 0);
  const t = totals || (await opsTotals(country, period));
  const complaints = contact + tickets;
  const refund = refunds[0] || { count: 0, amount: 0, jobs: [] };
  return {
    rating: rated ? Math.round((sum / rated) * 100) / 100 : null,
    rated,
    stars: [5, 4, 3, 2, 1].map((n) => {
      const count = stars.find((r) => r._id === n)?.count || 0;
      return { stars: n, count, share: pct(count, rated) };
    }),
    low_ratings: stars.filter((r) => r._id <= 2).reduce((n, r) => n + r.count, 0),
    complaints,
    complaints_per_100_jobs: t.jobs ? round1((complaints / t.jobs) * 100) : null,
    refunds: refund.count,
    refunded: money(refund.amount, country),
    refund_rate: pct((refund.jobs || []).filter(Boolean).length, t.completed),
  };
}

/** Who did the work, and how much of their online time was spent on it. */
async function technicianProductivity(country, period) {
  const { start, end } = boundsFor(country, period);
  const [rows, hours, roster] = await Promise.all([
    Job.aggregate([
      {
        $match: {
          assignedTechnician: { $ne: null },
          createdAt: { $gte: start, $lt: end },
        },
      },
      {
        $group: {
          _id: "$assignedTechnician",
          jobs: { $sum: 1 },
          completed: { $sum: { $cond: [{ $eq: ["$job_status", "completed"] }, 1, 0] } },
          cancelled: { $sum: { $cond: [{ $eq: ["$job_status", "cancelled"] }, 1, 0] } },
          revenue: {
            $sum: { $cond: [{ $eq: ["$job_status", "completed"] }, { $ifNull: ["$price", 0] }, 0] },
          },
          rated: { $sum: { $cond: [{ $gt: ["$rating", 0] }, 1, 0] } },
          ratingSum: { $sum: { $ifNull: ["$rating", 0] } },
          onJobMinutes: {
            $sum: {
              $cond: [
                { $and: [{ $ifNull: ["$completed_at", false] }, { $ifNull: ["$started_at", false] }] },
                minutesBetween("$completed_at", "$started_at"),
                0,
              ],
            },
          },
        },
      },
      { $sort: { completed: -1 } },
    ]),
    // Online hours are kept per week; a week counts when it starts in the period.
    TechnicianEarnings.aggregate([
      { $unwind: "$weekly_earnings" },
      { $match: { "weekly_earnings.week_start": { $gte: new Date(start.getTime() - 6 * DAY_MS), $lt: end } } },
      { $group: { _id: "$technician_id", hours: { $sum: { $ifNull: ["$weekly_earnings.hours_online", 0] } } } },
    ]),
    Technician.countDocuments({ isActive: true, applicationStatus: "Approved" }),
  ]);
  const names = new Map(
    (
      await Technician.find({ _id: { $in: rows.map((r) => r._id) } })
        .select("firstName lastName")
        .lean()
    ).map((t) => [String(t._id), `${t.firstName || ""} ${t.lastName || ""}`.trim() || "Technician"])
  );
  const hoursBy = new Map(hours.map((h) => [String(h._id), h.hours]));
  const people = rows.map((r) => {
    const online = hoursBy.get(String(r._id)) || 0;
    return {
      id: String(r._id),
      name: names.get(String(r._id)) || "Technician",
      jobs: r.jobs,
      completed: r.completed,
      cancelled: r.cancelled,
      revenue: money(r.revenue, country),
      rating: r.rated ? Math.round((r.ratingSum / r.rated) * 100) / 100 : null,
      hours_online: round1(online),
      jobs_per_online_hour: online > 0 ? Math.round((r.completed / online) * 100) / 100 : null,
    };
  });
  const totalOnline = hours.reduce((n, h) => n + h.hours, 0);
  const onJobHours = rows.reduce((n, r) => n + r.onJobMinutes, 0) / 60;
  const completed = rows.reduce((n, r) => n + r.completed, 0);
  return {
    roster,
    active: people.length,
    jobs_per_technician: people.length ? round1(completed / people.length) : null,
    hours_online: round1(totalOnline),
    hours_on_jobs: round1(onJobHours),
    // Share of online time spent working on a job.
    utilisation: totalOnline > 0 ? pct(Math.min(onJobHours, totalOnline), totalOnline) : null,
    top: people.slice(0, 5),
    bottom: people.length > 5 ? people.slice(-5).reverse() : [],
  };
}

/** Jobs week by week since the country's first job, to compare launches. */
async function launchCurve(country, { weeks = 26 } = {}) {
  // Counted on the day each job happened: the old system's jobs were all saved
  // on 31 Jul 2026 and used to pile up in one week (12,046 in "week 2").
  const [first] = await Job.aggregate([
    { $group: { _id: null, at: { $min: jobHappened } } },
  ]);
  if (!first?.at) return { first_job: null, weeks: [] };
  const start = startOfBusinessDay(country.timezone, first.at);
  const end = new Date(start.getTime() + weeks * 7 * DAY_MS);
  const rows = await Job.aggregate([
    { $project: { at: jobHappened } },
    { $match: { at: { $gte: start, $lt: end } } },
    {
      $group: {
        _id: { $floor: { $divide: [{ $subtract: ["$at", start] }, 7 * DAY_MS] } },
        jobs: { $sum: 1 },
      },
    },
  ]);
  const by = new Map(rows.map((r) => [r._id, r.jobs]));
  const elapsed = Math.min(weeks, Math.ceil((Date.now() - start.getTime()) / (7 * DAY_MS)));
  return {
    first_job: localDayOf(country.timezone, first.at),
    weeks: Array.from({ length: Math.max(elapsed, 0) }, (_, i) => ({ week: i + 1, jobs: by.get(i) || 0 })),
  };
}

// ---------------------------------------------------------------------------
// Customers
// ---------------------------------------------------------------------------

async function customers(country, period) {
  const { start, end } = boundsFor(country, period);
  const range = { $gte: start, $lt: end };
  const own = { ...countryMatch(country.code), deleted_at: null };
  // Customers are phone numbers on the country's jobs (most book by phone
  // with the office). App accounts are counted apart, as sign-ups.
  const [rows, appAccounts, fresh] = await Promise.all([
    customerRows(start, end),
    Customer.countDocuments(own),
    Customer.find({ ...own, createdAt: range }).select("_id").limit(20000).lean(),
  ]);
  let total = 0;
  let fresher = 0;
  let active = 0;
  let served = 0;
  let repeat = 0;
  for (const r of rows) {
    total += 1;
    if (r.first >= start && r.first < end) fresher += 1;
    if (r.booked) active += 1;
    if (r.completed >= 1) served += 1;
    if (r.completed >= 2) repeat += 1;
  }
  const freshIds = fresh.map((c) => c._id);
  const booked = freshIds.length
    ? (await Job.distinct("customer_id", { customer_id: { $in: freshIds } })).length
    : 0;
  return {
    total,
    new: fresher,
    active,
    served_ever: served,
    repeat_customers: repeat,
    repeat_rate: pct(repeat, served),
    // The customer app: accounts, sign-ups in the period, and how many of
    // those sign-ups have booked a job.
    app_accounts: appAccounts,
    app_signups: freshIds.length,
    new_who_booked: booked,
    signup_to_first_job: pct(booked, freshIds.length),
  };
}

async function packages(country, period) {
  const { start, end } = boundsFor(country, period);
  const range = { $gte: start, $lt: end };
  const now = new Date();
  const [active, sold, ended, holders, usage, customersTotal] = await Promise.all([
    CustomerSubscription.countDocuments({ status: "active", endDate: { $gt: now } }),
    CustomerSubscription.aggregate([
      { $match: { status: { $in: ["active", "expired", "cancelled"] }, comp: { $ne: true }, paid_at: range } },
      { $group: { _id: "$planName", count: { $sum: 1 }, revenue: { $sum: { $ifNull: ["$priceQar", 0] } } } },
      { $sort: { count: -1 } },
    ]),
    CustomerSubscription.countDocuments({
      $or: [
        { status: "cancelled", cancelled_at: range },
        { status: { $in: ["active", "expired"] }, endDate: range },
      ],
    }),
    CustomerSubscription.distinct("customer_id", { status: "active", endDate: { $gt: now } }),
    CustomerSubscription.aggregate([
      { $match: { status: "active", endDate: { $gt: now } } },
      { $unwind: "$usage" },
      { $group: { _id: null, used: { $sum: { $ifNull: ["$usage.used", 0] } } } },
    ]),
    Customer.countDocuments({ ...countryMatch(country.code), deleted_at: null }),
  ]);
  const soldCount = sold.reduce((n, s) => n + s.count, 0);
  const soldRevenue = sold.reduce((n, s) => n + s.revenue, 0);
  return {
    active,
    holders: holders.length,
    attach_rate: pct(holders.length, customersTotal),
    sold: soldCount,
    revenue: money(soldRevenue, country),
    ended,
    services_used: usage[0]?.used || 0,
    plans: sold.map((s) => ({ plan: s._id || "Package", sold: s.count, revenue: money(s.revenue, country) })),
  };
}

async function leads(country, period) {
  const { start, end } = boundsFor(country, period);
  const match = { createdAt: { $gte: start, $lt: end } };
  const [byStatus, bySource] = await Promise.all([
    Lead.aggregate([{ $match: match }, { $group: { _id: "$status", leads: { $sum: 1 } } }]),
    Lead.aggregate([
      { $match: match },
      {
        $group: {
          _id: "$source",
          leads: { $sum: 1 },
          converted: { $sum: { $cond: [{ $eq: ["$status", "converted"] }, 1, 0] } },
        },
      },
      { $sort: { leads: -1 } },
      { $limit: 8 },
    ]),
  ]);
  const names = new Map(
    (
      await Source.find({ _id: { $in: bySource.map((s) => s._id).filter(Boolean) } })
        .select("mainSourceName")
        .lean()
    ).map((s) => [String(s._id), s.mainSourceName])
  );
  const count = (status) => byStatus.find((r) => r._id === status)?.leads || 0;
  const total = byStatus.reduce((n, r) => n + r.leads, 0);
  return {
    total,
    per_day: round1(total / period.days),
    converted: count("converted"),
    lost: count("lost"),
    open: count("new") + count("contacted") + count("qualified"),
    conversion: pct(count("converted"), total),
    sources: bySource.map((s) => ({
      source: names.get(String(s._id)) || "Other",
      leads: s.leads,
      converted: s.converted,
      conversion: pct(s.converted, s.leads),
    })),
  };
}

/** Customers with jobs in more than one country (one account, used abroad). */
async function crossCountryCustomers() {
  const rows = await runUnscoped(() =>
    Job.aggregate([
      { $match: { customer_id: { $ne: null } } },
      { $group: { _id: "$customer_id", countries: { $addToSet: { $ifNull: ["$countryCode", "QA"] } } } },
      { $match: { "countries.1": { $exists: true } } },
      { $project: { countries: { $sortArray: { input: "$countries", sortBy: 1 } } } },
      { $group: { _id: "$countries", customers: { $sum: 1 } } },
      { $sort: { customers: -1 } },
    ]).catch(() => null)
  );
  // $sortArray needs MongoDB 5.2. On an older server, sort the sets here.
  if (rows) {
    return {
      customers: rows.reduce((n, r) => n + r.customers, 0),
      pairs: rows.map((r) => ({ countries: r._id, customers: r.customers })),
    };
  }
  const raw = await runUnscoped(() =>
    Job.aggregate([
      { $match: { customer_id: { $ne: null } } },
      { $group: { _id: "$customer_id", countries: { $addToSet: { $ifNull: ["$countryCode", "QA"] } } } },
      { $match: { "countries.1": { $exists: true } } },
    ])
  );
  const by = new Map();
  for (const r of raw) {
    const key = [...r.countries].sort().join(",");
    by.set(key, (by.get(key) || 0) + 1);
  }
  return {
    customers: raw.length,
    pairs: [...by.entries()]
      .map(([key, n]) => ({ countries: key.split(","), customers: n }))
      .sort((a, b) => b.customers - a.customers),
  };
}

// ---------------------------------------------------------------------------
// Maps
// ---------------------------------------------------------------------------

const hasFix = (coordinates) =>
  Array.isArray(coordinates) &&
  coordinates.length === 2 &&
  Number.isFinite(coordinates[0]) &&
  Number.isFinite(coordinates[1]) &&
  !(coordinates[0] === 0 && coordinates[1] === 0);

const STALE_MS = 5 * 60 * 1000;

function zonesOf(country) {
  return (country.zones || [])
    .filter((z) => z.published)
    .map((z) => ({ id: z.id, name: z.name, shape: z.published }));
}

/** Who and what is on the road in one country, right now. */
async function liveMap(country) {
  const now = Date.now();
  const [technicians, sos, jobs] = await Promise.all([
    Technician.find({ isActive: { $ne: false }, currentStatus: { $in: ["Online", "On Job"] } })
      .select("firstName lastName currentStatus currentLocation lastLocationAt lastHeartbeatAt")
      .limit(2000)
      .lean(),
    SOSRequest.find({ status: { $in: ["pending", "in_call"] } })
      .select("status location createdAt service_type")
      .sort({ createdAt: 1 })
      .limit(500)
      .lean(),
    Job.find({ job_status: { $in: OPEN_JOB_STATUSES } })
      .select("job_status jobType locationCoordinates createdAt")
      .limit(1000)
      .lean(),
  ]);
  const techPoints = technicians
    .filter((t) => hasFix(t.currentLocation?.coordinates))
    .map((t) => {
      const seen = t.lastHeartbeatAt || t.lastLocationAt;
      return {
        id: String(t._id),
        name: `${t.firstName || ""} ${t.lastName || ""}`.trim() || "Technician",
        status: t.currentStatus,
        lat: t.currentLocation.coordinates[1],
        lng: t.currentLocation.coordinates[0],
        stale: !seen || now - new Date(seen).getTime() > STALE_MS,
      };
    });
  return {
    ...head(country),
    center: { lat: country.mapCenter?.lat, lng: country.mapCenter?.lng },
    zones: zonesOf(country),
    counts: {
      online: technicians.filter((t) => t.currentStatus === "Online").length,
      on_job: technicians.filter((t) => t.currentStatus === "On Job").length,
      without_position: technicians.length - techPoints.length,
      sos_waiting: sos.length,
      jobs_under_way: jobs.length,
    },
    technicians: techPoints,
    sos: sos
      .filter((s) => hasFix(s.location?.coordinates))
      .map((s) => ({
        id: String(s._id),
        status: s.status,
        lat: s.location.coordinates[1],
        lng: s.location.coordinates[0],
        waiting_minutes: Math.max(0, Math.round((now - new Date(s.createdAt).getTime()) / 60000)),
      })),
    jobs: jobs
      .filter((j) => hasFix(j.locationCoordinates?.coordinates))
      .map((j) => ({
        id: String(j._id),
        status: j.job_status,
        service: j.jobType,
        lat: j.locationCoordinates.coordinates[1],
        lng: j.locationCoordinates.coordinates[0],
      })),
  };
}

const HEAT_LAYERS = ["demand", "response", "arrival", "lost"];

/**
 * A country's jobs on a grid, for the heat layers.
 *   demand    jobs made
 *   response  average minutes from made to a technician assigned
 *   arrival   average minutes from assigned to arrived
 *   lost      cancelled jobs
 * Also: its published zones, and the pins that were refused outside them.
 */
async function heatMap(country, period, { layer = "demand", service = null, hourFrom = null, hourTo = null, grid = 0.01 } = {}) {
  const { start, end } = boundsFor(country, period);
  const size = Math.min(0.05, Math.max(0.002, Number(grid) || 0.01));
  const match = {
    createdAt: { $gte: start, $lt: end },
    "locationCoordinates.coordinates.0": { $exists: true },
  };
  if (service) match.jobType = service;
  if (layer === "lost") match.job_status = "cancelled";
  if (layer === "response") match.assigned_at = { $ne: null };
  if (layer === "arrival") {
    match.assigned_at = { $ne: null };
    match.arrived_at = { $ne: null };
  }
  const pipeline = [{ $match: match }];
  if (layer === "response") pipeline.push({ $match: { $expr: assignedAfterMade } });
  if (layer === "arrival") pipeline.push({ $match: { $expr: arrivedAfterAssigned } });
  const from = Number(hourFrom);
  const to = Number(hourTo);
  if (hourFrom !== null && hourTo !== null && Number.isInteger(from) && Number.isInteger(to)) {
    const hour = { $hour: { date: "$createdAt", timezone: country.timezone } };
    pipeline.push({
      $match: {
        $expr:
          from <= to
            ? { $and: [{ $gte: [hour, from] }, { $lte: [hour, to] }] }
            : { $or: [{ $gte: [hour, from] }, { $lte: [hour, to] }] },
      },
    });
  }
  const lng = { $arrayElemAt: ["$locationCoordinates.coordinates", 0] };
  const lat = { $arrayElemAt: ["$locationCoordinates.coordinates", 1] };
  const minutes =
    layer === "response"
      ? assignMinutes
      : layer === "arrival"
        ? minutesBetween("$arrived_at", "$assigned_at")
        : null;
  pipeline.push(
    { $match: { $expr: { $and: [{ $ne: [lat, 0] }, { $ne: [lng, 0] }] } } },
    {
      $group: {
        _id: { gx: { $floor: { $divide: [lat, size] } }, gy: { $floor: { $divide: [lng, size] } } },
        jobs: { $sum: 1 },
        lat: { $avg: lat },
        lng: { $avg: lng },
        ...(minutes ? { minutes: { $avg: minutes } } : {}),
      },
    },
    { $sort: { jobs: -1 } },
    { $limit: 4000 }
  );
  const [cells, refused, idle] = await Promise.all([
    Job.aggregate(pipeline),
    CoverageMiss.find({ countryCode: country.code, at: { $gte: start, $lt: end } })
      .select("location kind at")
      .limit(2000)
      .lean(),
    Technician.find({ isActive: { $ne: false }, currentStatus: "Online" })
      .select("currentLocation")
      .limit(2000)
      .lean(),
  ]);
  const points = cells.map((c) => ({
    lat: c.lat,
    lng: c.lng,
    jobs: c.jobs,
    minutes: minutes ? round1(c.minutes) : undefined,
    // What the layer is drawn with: jobs, or minutes for the two speed layers.
    weight: minutes ? round1(c.minutes) : c.jobs,
  }));
  const jobs = points.reduce((n, p) => n + p.jobs, 0);
  const busiest = points.slice(0, 5).map((p) => ({ lat: p.lat, lng: p.lng, jobs: p.jobs, minutes: p.minutes }));
  const slowest = minutes
    ? [...points]
        .filter((p) => p.jobs >= 3)
        .sort((a, b) => b.minutes - a.minutes)
        .slice(0, 5)
    : [];
  return {
    ...head(country),
    center: { lat: country.mapCenter?.lat, lng: country.mapCenter?.lng },
    layer,
    grid: size,
    jobs,
    points,
    busiest,
    slowest,
    zones: zonesOf(country),
    refused_pins: refused
      .filter((r) => hasFix(r.location?.coordinates))
      .map((r) => ({ lat: r.location.coordinates[1], lng: r.location.coordinates[0], kind: r.kind })),
    idle_technicians: idle
      .filter((t) => hasFix(t.currentLocation?.coordinates))
      .map((t) => ({ lat: t.currentLocation.coordinates[1], lng: t.currentLocation.coordinates[0] })),
  };
}

// ---------------------------------------------------------------------------
// The wall screen
// ---------------------------------------------------------------------------

/** The four kinds of work the wall colours its stars by. */
const WALL_FAMILIES = ["rescue", "repair", "wash", "inspection"];
const REPAIR_TYPES = new Set(["Electrical", "Mechanical", "Gear Box", "Body Work", "Engines", "Gearbox"]);

/** Which of the wall's four kinds a job type is. Everything on the road is rescue. */
function familyOf(jobType) {
  const label = jobTypeLabel(jobType || "");
  if (label === "Car Wash") return "wash";
  if (label === "Inspection") return "inspection";
  if (REPAIR_TYPES.has(jobType) || REPAIR_TYPES.has(label)) return "repair";
  return "rescue";
}

/**
 * A customer's words, fit for a screen visitors can read: no phone numbers,
 * email addresses or links, and short. Names cannot be told from other words,
 * so the wall shows no name it was given and keeps only what was written.
 */
function cleanReview(text, max = 140) {
  let words = String(text || "")
    .replace(/https?:\/\/\S+|www\.\S+/gi, " ")
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, " ")
    .replace(/(?:\+|00)?[\d٠-٩][\d٠-٩\s-]{5,}[\d٠-٩]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (words.length > max) {
    const cut = words.slice(0, max);
    const space = cut.lastIndexOf(" ");
    words = `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,.;:-]+$/, "")}…`;
  }
  return words.length >= 8 ? words : "";
}

const WALL_GRID = 0.01;
const WALL_LIVE_HOURS = 6;
const WALL_REVIEW_DAYS = 14;
const WALL_DONE_MINUTES = 15;

/**
 * What the wall draws that the maps do not carry, for one country:
 *   cells     the period's jobs on the map grid, by month and by kind of work
 *             (the year told again in order, and the stars coloured by kind)
 *   live      open jobs made in the last few hours: which technician has each,
 *             how long ago it was made (the comets, and the jobs still waiting)
 *   reviews   recent five-star words, cleaned of anything that names or reaches
 *             a person
 * No names, phone numbers or addresses.
 */
async function wallFeed(country, period, { withCells = true } = {}) {
  const { start, end } = boundsFor(country, period);
  const now = Date.now();
  const lng = { $arrayElemAt: ["$locationCoordinates.coordinates", 0] };
  const lat = { $arrayElemAt: ["$locationCoordinates.coordinates", 1] };
  const [rows, open, finished, rated, everJobs, everCustomers, busiestDays] = await Promise.all([
    !withCells ? [] : Job.aggregate([
      { $match: { createdAt: { $gte: start, $lt: end }, "locationCoordinates.coordinates.0": { $exists: true } } },
      { $match: { $expr: { $and: [{ $ne: [lat, 0] }, { $ne: [lng, 0] }] } } },
      {
        $group: {
          _id: {
            gx: { $floor: { $divide: [lat, WALL_GRID] } },
            gy: { $floor: { $divide: [lng, WALL_GRID] } },
            month: { $dateToString: { format: "%Y-%m", date: "$createdAt", timezone: country.timezone } },
            type: "$jobType",
          },
          jobs: { $sum: 1 },
          lat: { $avg: lat },
          lng: { $avg: lng },
        },
      },
      { $limit: 60000 },
    ]),
    Job.find({
      job_status: { $in: ["pending", ...OPEN_JOB_STATUSES] },
      createdAt: { $gte: new Date(now - WALL_LIVE_HOURS * 3600000) },
    })
      .select("job_status jobType locationCoordinates createdAt dateTime assignedTechnician")
      .sort({ createdAt: -1 })
      .limit(500)
      .lean(),
    // Finished in the last quarter of an hour: the wall marks each with a flare.
    Job.find({ job_status: "completed", completed_at: { $gte: new Date(now - WALL_DONE_MINUTES * 60000) } })
      .select("job_status jobType locationCoordinates createdAt assignedTechnician")
      .sort({ completed_at: -1 })
      .limit(200)
      .lean(),
    Job.find({
      rating: 5,
      rated_at: { $gte: new Date(now - WALL_REVIEW_DAYS * DAY_MS) },
      rating_description: { $nin: [null, ""] },
    })
      .select("rating_description rated_at jobType")
      .sort({ rated_at: -1 })
      .limit(40)
      .lean(),
    // For the milestones: every job and customer there has ever been, and the busiest days.
    Job.countDocuments({}),
    Customer.countDocuments({ ...countryMatch(country.code), deleted_at: null }),
    Job.aggregate([
      { $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt", timezone: country.timezone } }, jobs: { $sum: 1 } } },
      { $sort: { jobs: -1 } },
      { $limit: 3 },
    ]),
  ]);
  const today = localDayOf(country.timezone, new Date(now));
  const before = busiestDays.find((d) => d._id !== today);

  // One cell per grid square: where it is, its months, its kinds of work.
  const byCell = new Map();
  const months = new Set();
  for (const r of rows) {
    const key = `${r._id.gx}:${r._id.gy}`;
    let cell = byCell.get(key);
    if (!cell) {
      cell = { lat: 0, lng: 0, jobs: 0, months: {}, kinds: {} };
      byCell.set(key, cell);
    }
    cell.lat += r.lat * r.jobs;
    cell.lng += r.lng * r.jobs;
    cell.jobs += r.jobs;
    cell.months[r._id.month] = (cell.months[r._id.month] || 0) + r.jobs;
    const kind = familyOf(r._id.type);
    cell.kinds[kind] = (cell.kinds[kind] || 0) + r.jobs;
    months.add(r._id.month);
  }
  const cells = [...byCell.values()]
    .map((c) => ({ ...c, lat: c.lat / c.jobs, lng: c.lng / c.jobs }))
    .sort((a, b) => b.jobs - a.jobs);
  const kinds = Object.fromEntries(WALL_FAMILIES.map((k) => [k, cells.reduce((n, c) => n + (c.kinds[k] || 0), 0)]));

  const reviews = [];
  for (const r of rated) {
    const words = cleanReview(r.rating_description);
    if (words) reviews.push({ words, kind: familyOf(r.jobType), at: r.rated_at });
    if (reviews.length >= 12) break;
  }

  return {
    ...head(country),
    center: { lat: country.mapCenter?.lat, lng: country.mapCenter?.lng },
    grid: WALL_GRID,
    months: [...months].sort(),
    kinds,
    cells,
    ever: {
      jobs: everJobs,
      customers: everCustomers,
      // The busiest day before today, which a record day has to beat.
      record_day: before ? { day: before._id, jobs: before.jobs } : null,
    },
    live: [...open, ...finished]
      .filter((j) => hasFix(j.locationCoordinates?.coordinates))
      // A booking for later is not a customer waiting now.
      .filter((j) => !(j.job_status === "pending" && j.dateTime && new Date(j.dateTime).getTime() > now + 30 * 60000))
      .map((j) => ({
        id: String(j._id),
        status: j.job_status,
        kind: familyOf(j.jobType),
        technician: j.assignedTechnician ? String(j.assignedTechnician) : null,
        lat: j.locationCoordinates.coordinates[1],
        lng: j.locationCoordinates.coordinates[0],
        made_minutes_ago: Math.max(0, Math.round((now - new Date(j.createdAt).getTime()) / 60000)),
      })),
    reviews,
  };
}

async function wallAnswer(query = {}) {
  const period = parsePeriod(query);
  const countries = await eachCountry((country) => wallFeed(country, period), { only: parseOnly(query.countries) });
  return { period, families: WALL_FAMILIES, live_hours: WALL_LIVE_HOURS, countries };
}

/** The wall's live part only (no year of cells), light enough to ask for every few seconds. */
async function wallLiveAnswer(query = {}) {
  const period = parsePeriod(query);
  const countries = await eachCountry((country) => wallFeed(country, period, { withCells: false }), { only: parseOnly(query.countries) });
  return { at: new Date().toISOString(), families: WALL_FAMILIES, live_hours: WALL_LIVE_HOURS, done_minutes: WALL_DONE_MINUTES, countries };
}

// ---------------------------------------------------------------------------
// Whole answers
// ---------------------------------------------------------------------------

/** Sums the countable parts of `opsTotals` across countries; money in dollars. */
function groupTotals(rows) {
  const sum = (key) => rows.reduce((n, r) => n + (r[key] || 0), 0);
  const jobs = sum("jobs");
  const revenue = sumUsd(rows.map((r) => r.revenue));
  return {
    countries: rows.length,
    jobs,
    completed: sum("completed"),
    cancelled: sum("cancelled"),
    cancel_rate: pct(sum("cancelled"), jobs),
    revenue_usd: revenue.usd,
    revenue_usd_complete: revenue.complete,
    technicians_with_jobs: sum("technicians_with_jobs"),
  };
}

const change = (now, before) =>
  before > 0 && Number.isFinite(now) ? round1(((now - before) / before) * 100) : null;

async function overview(query) {
  const period = parsePeriod(query);
  const before = previousPeriod(period);
  const only = parseOnly(query.countries);
  const rows = await eachCountry(
    async (country) => {
      const [now, prev, series, people] = await Promise.all([
        opsTotals(country, period),
        opsTotals(country, before),
        dailySeries(country, period),
        customers(country, period),
      ]);
      return { ...head(country), ...now, previous: prev, series, customers: people };
    },
    { only }
  );
  const total = groupTotals(rows);
  const prevTotal = groupTotals(rows.map((r) => r.previous));
  // The group's days: each country's own days side by side, money in dollars.
  const daily = dayList(period).map((day, i) => {
    const parts = rows.map((r) => r.series[i]);
    return {
      day,
      jobs: parts.reduce((n, p) => n + p.jobs, 0),
      revenue_usd: round2(parts.reduce((n, p) => n + (p.revenue_usd || 0), 0)),
      new_customers: parts.reduce((n, p) => n + p.new_customers, 0),
    };
  });
  return {
    period,
    previous_period: before,
    total: {
      ...total,
      new_customers: rows.reduce((n, r) => n + r.customers.new, 0),
      customers: rows.reduce((n, r) => n + r.customers.total, 0),
      changes: {
        jobs: change(total.jobs, prevTotal.jobs),
        revenue_usd: change(total.revenue_usd, prevTotal.revenue_usd),
        completed: change(total.completed, prevTotal.completed),
      },
      daily,
    },
    countries: rows.map((r) => ({
      ...r,
      changes: {
        jobs: change(r.jobs, r.previous.jobs),
        revenue: change(r.revenue.amount, r.previous.revenue.amount),
        completed: change(r.completed, r.previous.completed),
        cancel_rate:
          r.cancel_rate != null && r.previous.cancel_rate != null
            ? round1(r.cancel_rate - r.previous.cancel_rate)
            : null,
      },
    })),
  };
}

async function operations(query) {
  const period = parsePeriod(query);
  const only = parseOnly(query.countries);
  const countries = await eachCountry(
    async (country) => {
      const totals = await opsTotals(country, period);
      const [series, steps, busy, services, cancelled, service, people, launch] = await Promise.all([
        dailySeries(country, period),
        funnel(country, period, totals),
        busyHours(country, period),
        serviceMix(country, period),
        cancellations(country, period),
        quality(country, period, totals),
        technicianProductivity(country, period),
        launchCurve(country),
      ]);
      return {
        ...head(country),
        totals,
        series,
        funnel: steps,
        busy_hours: busy,
        services,
        cancellations: cancelled,
        quality: service,
        technicians: people,
        launch,
      };
    },
    { only }
  );
  return { period, countries };
}

async function customersAnswer(query) {
  const period = parsePeriod(query);
  const only = parseOnly(query.countries);
  const [countries, abroad] = await Promise.all([
    eachCountry(
      async (country) => {
        const [people, packs, incoming, series] = await Promise.all([
          customers(country, period),
          packages(country, period),
          leads(country, period),
          dailySeries(country, period),
        ]);
        return {
          ...head(country),
          customers: people,
          packages: packs,
          leads: incoming,
          new_per_day: series.map((d) => ({ day: d.day, new_customers: d.new_customers })),
        };
      },
      { only }
    ),
    crossCountryCustomers(),
  ]);
  const packageRevenue = sumUsd(countries.map((c) => c.packages.revenue));
  return {
    period,
    total: {
      customers: countries.reduce((n, c) => n + c.customers.total, 0),
      new: countries.reduce((n, c) => n + c.customers.new, 0),
      active: countries.reduce((n, c) => n + c.customers.active, 0),
      packages_active: countries.reduce((n, c) => n + c.packages.active, 0),
      packages_revenue_usd: packageRevenue.usd,
      leads: countries.reduce((n, c) => n + c.leads.total, 0),
    },
    countries,
    in_more_than_one_country: abroad,
  };
}

async function liveMapAnswer(query = {}) {
  const countries = await eachCountry((country) => liveMap(country), { only: parseOnly(query.countries) });
  const sum = (key) => countries.reduce((n, c) => n + c.counts[key], 0);
  return {
    at: new Date().toISOString(),
    total: {
      online: sum("online"),
      on_job: sum("on_job"),
      sos_waiting: sum("sos_waiting"),
      jobs_under_way: sum("jobs_under_way"),
    },
    countries,
  };
}

async function heatMapAnswer(query = {}) {
  const period = parsePeriod(query);
  const layer = HEAT_LAYERS.includes(query.layer) ? query.layer : "demand";
  const hour = (raw) => (raw === undefined || raw === "" ? null : Number(raw));
  const countries = await eachCountry(
    (country) =>
      heatMap(country, period, {
        layer,
        service: query.service ? String(query.service) : null,
        hourFrom: hour(query.hourFrom),
        hourTo: hour(query.hourTo),
        grid: query.grid,
      }),
    { only: parseOnly(query.countries) }
  );
  return { period, layer, countries };
}

module.exports = {
  // the one rule for timings
  TIMING_CAP_MS,
  assignedAfterMade,
  assignWaitMs,
  arrivedAfterAssigned,
  ASSIGN_LEEWAY_MS,
  // helpers shared with the finance side
  eachCountry,
  parseOnly,
  parsePeriod,
  previousPeriod,
  boundsFor,
  dayList,
  addDays,
  localDayOf,
  localDayStart,
  head,
  pct,
  round1,
  change,
  // one country at a time
  opsTotals,
  dailySeries,
  funnel,
  busyHours,
  serviceMix,
  cancellations,
  quality,
  technicianProductivity,
  launchCurve,
  customers,
  packages,
  leads,
  crossCountryCustomers,
  liveMap,
  heatMap,
  wallFeed,
  familyOf,
  cleanReview,
  WALL_FAMILIES,
  // whole answers
  overview,
  operations,
  customersAnswer,
  liveMapAnswer,
  heatMapAnswer,
  wallAnswer,
  wallLiveAnswer,
  HEAT_LAYERS,
  OPEN_JOB_STATUSES,
};
