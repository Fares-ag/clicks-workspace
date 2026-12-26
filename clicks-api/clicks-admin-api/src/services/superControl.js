/**
 * Head office lists that ask for action, country by country:
 *
 *   stale jobs       jobs still marked as under way long after anyone touched
 *                    them. They inflate "jobs under way" and the time-to-arrive
 *                    averages until somebody closes them.
 *   cash to chase    which technicians hold cash and since when, and the
 *                    oldest finished jobs nobody has paid for.
 *   launch checklist what a country still needs before (or after) it opens.
 *
 * Read only. Every list walks the countries one at a time inside that
 * country's own scope, so a row can only ever belong to the country it is
 * listed under.
 */
const {
  Job,
  Technician,
  AdminAuditLog,
  FinanceUser,
} = require("../../../clicks-shared/models");
const { DAY_MS } = require("../../../clicks-shared/utils/businessClock");
const { listCountries } = require("../../../clicks-shared/services/countryRegistry");
const { runUnscoped } = require("../../../clicks-shared/utils/countryContext");
const { money, usdRateOf, usdRateSource } = require("../../../clicks-shared/services/currencyUsd");
const {
  eachCountry,
  parseOnly,
  head,
  parsePeriod,
  boundsFor,
  TIMING_CAP_MS,
  assignedAfterMade,
  assignWaitMs,
  arrivedAfterAssigned,
} = require("./superInsights");
const { sumUsd } = require("../../../clicks-shared/services/currencyUsd");

const OPEN_JOB_STATUSES = ["assigned", "accepted", "en_route", "arrived", "in_progress", "on_hold"];
const HOUR_MS = 60 * 60 * 1000;
const technicianName = (t) => (t ? `${t.firstName || ""} ${t.lastName || ""}`.trim() || "Technician" : null);
const wholeDays = (from, now) => Math.max(0, Math.floor((now - new Date(from).getTime()) / DAY_MS));
const clamp = (raw, low, high, fallback) => {
  const n = Number(raw);
  return Number.isFinite(n) ? Math.min(high, Math.max(low, Math.round(n))) : fallback;
};

// ---------------------------------------------------------------------------
// Stale jobs
// ---------------------------------------------------------------------------

const STALE_BUCKETS = [
  { key: "days_3", label: "1 to 3 days", upTo: 3 },
  { key: "days_7", label: "3 to 7 days", upTo: 7 },
  { key: "days_30", label: "7 to 30 days", upTo: 30 },
  { key: "older", label: "Over 30 days", upTo: Infinity },
];

/** Jobs under way that nobody has touched for `hours`. Oldest first. */
async function staleJobs(country, { hours = 24, limit = 100 } = {}) {
  const now = Date.now();
  const filter = { job_status: { $in: OPEN_JOB_STATUSES }, updatedAt: { $lt: new Date(now - hours * HOUR_MS) } };
  const [aged, rows] = await Promise.all([
    Job.aggregate([
      { $match: filter },
      { $project: { job_status: 1, age: { $divide: [{ $subtract: [new Date(now), "$updatedAt"] }, DAY_MS] } } },
      {
        $group: {
          _id: {
            status: "$job_status",
            bucket: {
              $switch: {
                branches: [
                  { case: { $lte: ["$age", 3] }, then: "days_3" },
                  { case: { $lte: ["$age", 7] }, then: "days_7" },
                  { case: { $lte: ["$age", 30] }, then: "days_30" },
                ],
                default: "older",
              },
            },
          },
          jobs: { $sum: 1 },
        },
      },
    ]),
    Job.find(filter)
      .sort({ updatedAt: 1 })
      .limit(limit)
      .select("job_reference clientName jobType job_status assignedTechnician createdAt updatedAt")
      .populate("assignedTechnician", "firstName lastName")
      .lean(),
  ]);
  const total = aged.reduce((n, r) => n + r.jobs, 0);
  const sumWhere = (test) => aged.filter(test).reduce((n, r) => n + r.jobs, 0);
  return {
    ...head(country),
    jobs: total,
    listed: rows.length,
    by_age: STALE_BUCKETS.map((b) => ({ key: b.key, label: b.label, jobs: sumWhere((r) => r._id.bucket === b.key) })),
    by_status: OPEN_JOB_STATUSES.map((status) => ({ status, jobs: sumWhere((r) => r._id.status === status) })).filter(
      (s) => s.jobs > 0
    ),
    rows: rows.map((j) => ({
      id: String(j._id),
      reference: j.job_reference || String(j._id).slice(-8).toUpperCase(),
      customer: j.clientName || "",
      service: j.jobType || "",
      status: j.job_status,
      technician: technicianName(j.assignedTechnician),
      made: j.createdAt,
      last_change: j.updatedAt,
      days: wholeDays(j.updatedAt, now),
    })),
  };
}

async function staleJobsAnswer(query = {}) {
  const hours = clamp(query.hours, 1, 24 * 90, 24);
  const limit = clamp(query.limit, 1, 500, 100);
  const countries = await eachCountry((country) => staleJobs(country, { hours, limit }), {
    only: parseOnly(query.countries),
  });
  return { at: new Date().toISOString(), hours, total: { jobs: countries.reduce((n, c) => n + c.jobs, 0) }, countries };
}

// ---------------------------------------------------------------------------
// Cash to chase
// ---------------------------------------------------------------------------

/** Who holds cash and since when, and the oldest finished jobs not paid. */
async function cashChase(country, { limit = 50 } = {}) {
  const now = Date.now();
  // The same rules as the Financials page and the alerts (superFinance).
  const finance = require("./superFinance");
  const notRecorded = { payment_method: { $in: [null, "", "not recorded"] } };
  const [held, unpaid, unrecorded] = await Promise.all([
    finance.cashHolders(now),
    // Money a customer still owes: a payment method is recorded (Pay Later is
    // a provider that settles later; no method at all is for finance to check).
    Job.find({
      job_status: "completed",
      payment_status: "unpaid",
      price: { $gt: 0 },
      payment_method: { $nin: [null, "", "not recorded", "pay_later"] },
    })
      .sort({ completed_at: 1 })
      .limit(limit)
      .select("job_reference clientName jobType price completed_at createdAt assignedTechnician")
      .populate("assignedTechnician", "firstName lastName")
      .lean(),
    Job.aggregate([
      { $match: { job_status: "completed", payment_status: "unpaid", price: { $gt: 0 }, ...notRecorded } },
      { $group: { _id: null, jobs: { $sum: 1 }, amount: { $sum: "$price" } } },
    ]),
  ]);
  const people = held.holders.length
    ? await Technician.find({ _id: { $in: held.holders.map((h) => h.technician_id) } })
        .select("firstName lastName isActive")
        .lean()
    : [];
  const personBy = new Map(people.map((t) => [String(t._id), t]));
  const technicians = held.holders
    .map((h) => {
      const person = personBy.get(String(h.technician_id));
      const last = h.last_settled;
      return {
        id: String(h.technician_id),
        name: technicianName(person) || "Technician",
        active: person ? person.isActive !== false : false,
        cash: money(h.cash, country),
        last_settled: last,
        days_since: last ? wholeDays(last, now) : null,
        // Last settlement, or for someone who never settled, their oldest cash job.
        holding_since: h.since,
        days_holding: h.since ? wholeDays(h.since, now) : null,
        overdue: h.overdue,
      };
    })
    // Overdue first, then the longest wait, then the most cash.
    .sort(
      (a, b) =>
        (b.overdue ? 1 : 0) - (a.overdue ? 1 : 0) ||
        (b.days_holding ?? Infinity) - (a.days_holding ?? Infinity) ||
        b.cash.amount - a.cash.amount
    );
  const r = unrecorded[0] || { jobs: 0, amount: 0 };
  return {
    ...head(country),
    with_technicians: money(technicians.reduce((n, t) => n + t.cash.amount, 0), country),
    technicians: technicians.slice(0, limit),
    technicians_holding: technicians.length,
    settlements_recorded: held.settlements_recorded,
    holding_since: held.holding_since,
    payment_not_recorded: { jobs: r.jobs, amount: money(r.amount, country) },
    unpaid_jobs: unpaid.map((j) => {
      const finished = j.completed_at || j.createdAt;
      return {
        id: String(j._id),
        reference: j.job_reference || String(j._id).slice(-8).toUpperCase(),
        customer: j.clientName || "",
        service: j.jobType || "",
        technician: technicianName(j.assignedTechnician),
        amount: money(Number(j.price) || 0, country),
        finished,
        days: wholeDays(finished, now),
      };
    }),
  };
}

async function cashChaseAnswer(query = {}) {
  const limit = clamp(query.limit, 1, 200, 50);
  const countries = await eachCountry((country) => cashChase(country, { limit }), { only: parseOnly(query.countries) });
  return { at: new Date().toISOString(), countries };
}

// ---------------------------------------------------------------------------
// Launch checklist
// ---------------------------------------------------------------------------

/**
 * What a country needs to run. `where` says where the step is done: a
 * head-office page ("super:/zones") or a page of the country's own admin
 * ("ops:/technicians").
 */
async function launchChecklist(country) {
  // Qatar's number may come from the server's own setting, as it always has.
  const fallbackPhone =
    country.code === "QA"
      ? await require("../../../clicks-shared/services/opsSettings")
          .getSupportPhone()
          .catch(() => "")
      : "";
  const phone = country.supportPhone || fallbackPhone || "";
  const [team, finance, technicians, finishedJob] = await Promise.all([
    // Everyone who works here, by their role here (some also work elsewhere).
    require("./superStaff").adminsWorkingIn(country.code),
    // Inside the country's scope: includes finance people who work here from another home.
    FinanceUser.countDocuments({ isActive: { $ne: false } }),
    Technician.countDocuments({ isActive: { $ne: false } }),
    Job.exists({ job_status: "completed" }),
  ]);
  const gms = team.filter((a) => a.roleHere === "Country GM").length;
  const admins = team.filter((a) => a.roleHere === "Admin").length;
  const published = (country.zones || []).filter((z) => z.published).length;
  const rate = usdRateOf(country);
  const isHome = country.code === "QA";
  const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const steps = [
    {
      key: "zone",
      label: "A zone is published",
      done: published > 0 || isHome,
      detail: published
        ? count(published, "zone published", "zones published")
        : isHome
          ? "Covered by the areas in App Settings"
          : "Customers cannot be served until a zone is drawn and published",
      where: "super:/zones",
    },
    {
      key: "usd_rate",
      label: "The dollar rate is set",
      done: rate != null,
      detail:
        rate != null
          ? `${rate} ${country.currency} to one US dollar${usdRateSource(country) === "peg" ? " (pegged)" : ""}`
          : `${country.currency} amounts are left out of the dollar totals until it is set`,
      where: "super:/countries",
    },
    {
      key: "gm",
      label: "A Country GM is named",
      done: gms > 0,
      detail: gms ? count(gms, "GM", "GMs") : "Nobody is named as running this country",
      where: "super:/countries",
    },
    {
      key: "admin",
      label: "The country has its own admin",
      done: admins + gms > 0,
      detail: admins ? count(admins, "admin", "admins") : gms ? "The GM can do this work" : "Nobody can run its daily work yet",
      where: "super:/countries",
    },
    {
      key: "finance",
      label: "A finance user keeps its books",
      done: finance > 0,
      detail: finance ? count(finance, "finance user", "finance users") : "Nobody keeps this country's books yet",
      where: "super:/countries",
    },
    {
      key: "support",
      label: "A support number is set",
      done: Boolean(phone),
      detail: phone || "Customers have no number to call",
      where: "super:/countries",
    },
    {
      key: "technicians",
      label: "Technicians are signed up",
      done: technicians > 0,
      detail: technicians ? count(technicians, "technician", "technicians") : "Nobody can be sent to a job yet",
      where: "ops:/technicians",
    },
    {
      key: "first_job",
      label: "A job has been finished",
      done: Boolean(finishedJob),
      detail: finishedJob ? "At least one job has been completed" : "Run one job from request to receipt before opening",
      where: "ops:/jobs",
    },
    {
      key: "target",
      label: "A monthly target is set",
      done: Boolean(country.targets?.monthlyRevenue || country.targets?.monthlyJobs),
      detail:
        country.targets?.monthlyRevenue || country.targets?.monthlyJobs
          ? "Shown on the Financials page"
          : "The Financials page then shows progress and a forecast",
      where: "super:/countries",
      optional: true,
    },
    {
      key: "open",
      label: "The country is open",
      done: Boolean(country.active),
      detail: country.active ? "Customers there can use the app" : "Closed: customers there cannot use the app yet",
      where: "super:/countries",
    },
  ];
  const needed = steps.filter((s) => !s.optional);
  return {
    ...head(country),
    active: Boolean(country.active),
    done: needed.filter((s) => s.done).length,
    total: needed.length,
    next: needed.find((s) => !s.done)?.label || null,
    steps,
  };
}

async function launchAnswer(query = {}) {
  const countries = await eachCountry((country) => launchChecklist(country), { only: parseOnly(query.countries) });
  return { at: new Date().toISOString(), countries };
}

// ---------------------------------------------------------------------------
// Technician league
// ---------------------------------------------------------------------------

/** One country's technicians over a period, by the jobs they were given. */
async function leagueOf(country, period) {
  const { start, end } = boundsFor(country, period);
  const rows = await Job.aggregate([
    { $match: { createdAt: { $gte: start, $lt: end }, assignedTechnician: { $ne: null } } },
    {
      $group: {
        _id: "$assignedTechnician",
        given: { $sum: 1 },
        completed: { $sum: { $cond: [{ $eq: ["$job_status", "completed"] }, 1, 0] } },
        cancelled: { $sum: { $cond: [{ $eq: ["$job_status", "cancelled"] }, 1, 0] } },
        revenue: { $sum: { $cond: [{ $eq: ["$job_status", "completed"] }, { $ifNull: ["$price", 0] }, 0] } },
        rated: { $sum: { $cond: [{ $gt: ["$rating", 0] }, 1, 0] } },
        ratingSum: { $sum: { $ifNull: ["$rating", 0] } },
        // The same rule as every page (superInsights: arrivedAfterAssigned).
        arrivals: { $sum: { $cond: [arrivedAfterAssigned, 1, 0] } },
        arriveMs: { $sum: { $cond: [arrivedAfterAssigned, { $subtract: ["$arrived_at", "$assigned_at"] }, 0] } },
      },
    },
  ]);
  if (!rows.length) return [];
  const people = await Technician.find({ _id: { $in: rows.map((r) => r._id) } })
    .select("firstName lastName isActive")
    .lean();
  const personBy = new Map(people.map((t) => [String(t._id), t]));
  return rows.map((r) => {
    const person = personBy.get(String(r._id));
    return {
      id: String(r._id),
      name: technicianName(person) || "Technician",
      active: person ? person.isActive !== false : false,
      country: country.code,
      country_name: country.names?.en || country.code,
      given: r.given,
      completed: r.completed,
      cancelled: r.cancelled,
      completion_rate: r.given ? Math.round((r.completed / r.given) * 1000) / 10 : null,
      revenue: money(r.revenue || 0, country),
      rating: r.rated ? Math.round((r.ratingSum / r.rated) * 100) / 100 : null,
      rated: r.rated,
      minutes_to_arrive: r.arrivals ? Math.round(r.arriveMs / r.arrivals / 6000) / 10 : null,
    };
  });
}

/** Every country's technicians in one table, most jobs completed first. */
async function leagueAnswer(query = {}) {
  const period = parsePeriod(query);
  const limit = clamp(query.limit, 1, 200, 30);
  const perCountry = await eachCountry((country) => leagueOf(country, period), { only: parseOnly(query.countries) });
  const everyone = perCountry
    .flat()
    .sort((a, b) => b.completed - a.completed || (b.rating || 0) - (a.rating || 0) || a.name.localeCompare(b.name));
  const revenue = sumUsd(everyone.map((t) => t.revenue));
  return {
    period,
    technicians: everyone.length,
    total: { completed: everyone.reduce((n, t) => n + t.completed, 0), revenue_usd: revenue.usd, complete: revenue.complete },
    rows: everyone.slice(0, limit).map((t, i) => ({ rank: i + 1, ...t })),
  };
}

// ---------------------------------------------------------------------------
// Sensitive actions
// ---------------------------------------------------------------------------

// What staff did that moves money, removes work, changes who can get in, or
// changes how a country runs. Each is already written to the audit log by
// the page that does it; this only reads them, in every country.
const SENSITIVE = {
  money: [
    "refund.request",
    "refund.approve",
    "refund.reject",
    "refund.approve_failed",
    "job.inspection_fee.waive",
    "membership.grant",
    "membership.extend",
    "membership.usage_adjust",
    "membership.refund_request",
    "country.cost.add",
    "country.cost.remove",
  ],
  jobs: ["job.delete", "job.cancel"],
  access: [
    "admin.new_password.ask",
    "admin.new_password.cancel",
    "admin.new_password.ask_set_up_accounts",
    "admin.two_step.reset",
    "admin_country_enter",
  ],
  settings: [
    "ops_settings.update",
    "membership_plan.create",
    "membership_plan.update",
    "country.create",
    "country.update",
    "country.open",
    "country.pause",
    "zone.publish",
    "zone.unpublish",
    "zone.restore",
    "outbox.replay",
  ],
};
const GROUP_OF = Object.fromEntries(Object.entries(SENSITIVE).flatMap(([group, actions]) => actions.map((a) => [a, group])));
const NOTE_KEYS = ["amount", "price", "reason", "category", "month", "name", "zone_name", "status", "refund_amount", "asked"];

/** A few plain facts about the action, never the whole record. */
function noteOf(changes) {
  if (!changes || typeof changes !== "object") return [];
  const out = [];
  for (const key of NOTE_KEYS) {
    const value = changes[key];
    if (value === undefined || value === null || value === "") continue;
    if (typeof value === "object") {
      if (value.to !== undefined && typeof value.to !== "object") {
        out.push({ key, from: value.from ?? null, to: value.to });
      }
      continue;
    }
    out.push({ key, to: typeof value === "string" ? value.slice(0, 120) : value });
  }
  return out.slice(0, 4);
}

/**
 * The country an action was done to. A row is filed under the country its
 * author works in, which for head office is not the country acted on:
 * publishing Egypt's zone is about Egypt.
 */
function actedOn(row, filedUnder, lookup) {
  const c = row.changes || {};
  const named = c.country?.to || (typeof c.code === "string" ? c.code : c.code?.to) || null;
  if (named && lookup.byCode.has(named)) return lookup.byCode.get(named);
  if (row.entity_type === "Country" || /^(country|zone)\./.test(row.action)) {
    const byId = lookup.byId.get(String(row.entity_id));
    if (byId) return byId;
  }
  return filedUnder;
}

async function sensitiveOf(country, since, limit, lookup) {
  const rows = await AdminAuditLog.find({ at: { $gte: since }, action: { $in: Object.keys(GROUP_OF) } })
    .sort({ at: -1 })
    .limit(limit)
    .populate("admin_id", "firstName lastName")
    .lean();
  return rows.map((row) => {
    const about = actedOn(row, country, lookup);
    return sensitiveRow(row, about);
  });
}

function sensitiveRow(row, country) {
  return {
    id: String(row._id),
    at: row.at,
    country: country.code,
    country_name: country.names?.en || country.code,
    group: GROUP_OF[row.action],
    action: row.action,
    who: row.admin_id ? `${row.admin_id.firstName || ""} ${row.admin_id.lastName || ""}`.trim() : "Someone no longer here",
    role: row.admin_role || "",
    about: row.entity_type || "",
    about_id: row.entity_id ? String(row.entity_id) : null,
    note: noteOf(row.changes),
  };
}

async function sensitiveAnswer(query = {}) {
  const days = clamp(query.days, 1, 90, 7);
  const limit = clamp(query.limit, 1, 500, 200);
  const since = new Date(Date.now() - days * DAY_MS);
  const everyCountry = await runUnscoped(() => listCountries());
  const lookup = {
    byCode: new Map(everyCountry.map((c) => [c.code, c])),
    byId: new Map(everyCountry.map((c) => [String(c._id), c])),
  };
  // Every country is read, then each row is put under the country it is
  // about; asking for one country filters after that.
  const only = parseOnly(query.countries);
  const perCountry = await eachCountry((country) => sensitiveOf(country, since, limit, lookup));
  const all = perCountry
    .flat()
    .filter((row) => !only || only.includes(row.country))
    .sort((a, b) => new Date(b.at) - new Date(a.at));
  const count = (group) => all.filter((r) => r.group === group).length;
  return {
    days,
    counts: { all: all.length, money: count("money"), jobs: count("jobs"), access: count("access"), settings: count("settings") },
    // Each country was read up to the limit, so a very busy week may hold more.
    truncated: perCountry.some((rows) => rows.length >= limit),
    rows: all.slice(0, limit),
  };
}

// ---------------------------------------------------------------------------
// Shift cover
// ---------------------------------------------------------------------------

// The same rule and the same six-hour limit as every other page.
const ASSIGN_CAP_MS = TIMING_CAP_MS;

/** By weekday and hour of the country's own clock: jobs, minutes to assign, technicians used. */
async function shiftCover(country, period) {
  const { start, end } = boundsFor(country, period);
  const waited = assignWaitMs;
  const timed = assignedAfterMade;
  // From assigned to arrived: nearly every job has both times, also the
  // ones dispatch makes with a technician already chosen.
  const reached = { $subtract: ["$arrived_at", "$assigned_at"] };
  const arrived = arrivedAfterAssigned;
  const rows = await Job.aggregate([
    { $match: { createdAt: { $gte: start, $lt: end } } },
    {
      $group: {
        _id: {
          weekday: { $dayOfWeek: { date: "$createdAt", timezone: country.timezone } },
          hour: { $hour: { date: "$createdAt", timezone: country.timezone } },
        },
        jobs: { $sum: 1 },
        timed: { $sum: { $cond: [timed, 1, 0] } },
        waitMs: { $sum: { $cond: [timed, waited, 0] } },
        arrivals: { $sum: { $cond: [arrived, 1, 0] } },
        arriveMs: { $sum: { $cond: [arrived, reached, 0] } },
        technicians: { $addToSet: "$assignedTechnician" },
      },
    },
  ]);
  const grid = () => Array.from({ length: 7 }, () => Array(24).fill(null));
  const jobs = Array.from({ length: 7 }, () => Array(24).fill(0));
  const minutesGrid = grid();
  const arriveGrid = grid();
  const technicians = Array.from({ length: 7 }, () => Array(24).fill(0));
  const cells = [];
  let timedJobs = 0;
  let waitMs = 0;
  let arrivedJobs = 0;
  let arriveMs = 0;
  for (const row of rows) {
    const weekday = row._id.weekday - 1; // Sunday first
    const hour = row._id.hour;
    const used = row.technicians.filter(Boolean).length;
    const minutes = row.timed ? Math.round(row.waitMs / row.timed / 6000) / 10 : null;
    const toArrive = row.arrivals ? Math.round(row.arriveMs / row.arrivals / 6000) / 10 : null;
    jobs[weekday][hour] = row.jobs;
    minutesGrid[weekday][hour] = minutes;
    arriveGrid[weekday][hour] = toArrive;
    technicians[weekday][hour] = used;
    timedJobs += row.timed;
    waitMs += row.waitMs;
    arrivedJobs += row.arrivals;
    arriveMs += row.arriveMs;
    cells.push({ weekday, hour, jobs: row.jobs, minutes, arrive_minutes: toArrive, technicians: used, timed: row.timed, arrivals: row.arrivals });
  }
  const slowestArrivals = cells
    .filter((c) => c.arrivals >= 3 && c.arrive_minutes !== null)
    .sort((a, b) => b.arrive_minutes - a.arrive_minutes || b.jobs - a.jobs)
    .slice(0, 5)
    .map((c) => ({ weekday: c.weekday, hour: c.hour, jobs: c.jobs, minutes: c.arrive_minutes, technicians: c.technicians }));
  // Slowest hours that are not a one-off: at least three jobs timed there.
  const slowest = cells
    .filter((c) => c.timed >= 3 && c.minutes !== null)
    .sort((a, b) => b.minutes - a.minutes || b.jobs - a.jobs)
    .slice(0, 5)
    .map((c) => ({ weekday: c.weekday, hour: c.hour, jobs: c.jobs, minutes: c.minutes, technicians: c.technicians }));
  return {
    ...head(country),
    jobs,
    minutes: minutesGrid,
    technicians,
    overall_minutes: timedJobs ? Math.round(waitMs / timedJobs / 6000) / 10 : null,
    timed_jobs: timedJobs,
    slowest,
    // The same by time to arrive.
    arrive_minutes: arriveGrid,
    overall_arrive_minutes: arrivedJobs ? Math.round(arriveMs / arrivedJobs / 6000) / 10 : null,
    arrived_jobs: arrivedJobs,
    slowest_arrivals: slowestArrivals,
  };
}

async function shiftCoverAnswer(query = {}) {
  const period = parsePeriod(query);
  const countries = await eachCountry((country) => shiftCover(country, period), { only: parseOnly(query.countries) });
  return { period, cap_hours: ASSIGN_CAP_MS / HOUR_MS, countries };
}

module.exports = {
  SENSITIVE,
  sensitiveAnswer,
  shiftCover,
  shiftCoverAnswer,
  leagueOf,
  leagueAnswer,
  OPEN_JOB_STATUSES,
  staleJobs,
  staleJobsAnswer,
  cashChase,
  cashChaseAnswer,
  launchChecklist,
  launchAnswer,
};
