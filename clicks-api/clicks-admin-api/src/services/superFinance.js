/**
 * Head office money: each country's month in its own currency and in US
 * dollars, the group added up in dollars, what needs attention right now,
 * the monthly board pack and the daily digest.
 *
 * The month's revenue, cost and gross profit come from the same sums the
 * country's finance portal uses (moneyForJobs), so head office and the
 * country's finance team read the same figures. Months are the country's own
 * calendar months.
 */
const {
  Job,
  Technician,
  TechnicianEarnings,
  TechnicianSettlement,
  TechnicianEarningEntry,
  SOSRequest,
  CoverageMiss,
  FinanceUser,
} = require("../../../clicks-shared/models");
const { startOfBusinessMonth, startOfBusinessDay, DAY_MS } = require("../../../clicks-shared/utils/businessClock");
const {
  money,
  sumUsd,
  usdRateOf,
  usdRateForMonth,
  countryInMonth,
  usdRateSource,
  round2,
} = require("../../../clicks-shared/services/currencyUsd");
const insights = require("./superInsights");

const { eachCountry, parseOnly, head, pct, round1, change, localDayOf } = insights;

/** "2026-11", or the current month when missing or malformed. */
function parseMonth(raw) {
  const text = String(raw || "");
  if (/^\d{4}-(0[1-9]|1[0-2])$/.test(text)) return text;
  return new Date().toISOString().slice(0, 7);
}

const shiftMonth = (month, by) => {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
};

/** A calendar month in one country: first instant, and first of the next. */
function monthBounds(country, month) {
  const [y, m] = month.split("-").map(Number);
  const anchor = new Date(Date.UTC(y, m - 1, 15, 12));
  return {
    start: startOfBusinessMonth(country.timezone, anchor, 0),
    end: startOfBusinessMonth(country.timezone, anchor, 1),
  };
}

/** Revenue, cost and gross profit of the jobs completed in a window. */
async function jobMoney(start, end) {
  // Loaded here: the finance controller pulls in half the admin API.
  const { moneyForJobs, JOB_MONEY_FIELDS, SCAN_MAX_ROWS } = require("../controllers/financePortalController");
  const jobs = await Job.find({
    job_status: "completed",
    $or: [
      { completed_at: { $gte: start, $lt: end } },
      { completed_at: null, createdAt: { $gte: start, $lt: end } },
    ],
  })
    .select(`${JOB_MONEY_FIELDS} assignedTechnician`)
    .limit(SCAN_MAX_ROWS + 1)
    .lean();
  const truncated = jobs.length > SCAN_MAX_ROWS;
  if (truncated) jobs.pop();
  const figures = await moneyForJobs(jobs);
  const out = {
    jobs: jobs.length,
    truncated,
    audited: 0,
    revenue: 0,
    cost: 0,
    gross_profit: 0,
    refunded: 0,
    waived: 0,
    technicians: new Set(),
    methods: new Map(),
  };
  for (const job of jobs) {
    const f = figures.get(String(job._id));
    if (!f) continue;
    out.revenue += f.revenue;
    out.cost += f.cost;
    out.gross_profit += f.net;
    out.refunded += f.refunded || 0;
    out.waived += f.waived || 0;
    if (f.audited) out.audited += 1;
    if (job.assignedTechnician) out.technicians.add(String(job.assignedTechnician));
    const method = job.payment_method || "not recorded";
    const row = out.methods.get(method) || { jobs: 0, revenue: 0 };
    row.jobs += 1;
    row.revenue += f.revenue;
    out.methods.set(method, row);
  }
  return out;
}

/** What the technicians' settlements closed in a window recorded. */
async function settlementsIn(start, end) {
  const rows = await TechnicianSettlement.find({ status: "closed", closed_at: { $gte: start, $lt: end } })
    .select("totals collected_amount")
    .lean();
  const out = { closed: rows.length, cash_to_collect: 0, received: 0, short: 0, over: 0, running_costs: 0 };
  for (const row of rows) {
    const due = Number(row.totals?.cash_to_collect) || 0;
    const got = Number(row.collected_amount) || 0;
    out.cash_to_collect += due;
    out.received += got;
    if (got < due) out.short += due - got;
    if (got > due) out.over += got - due;
    out.running_costs +=
      (Number(row.totals?.petrol) || 0) +
      (Number(row.totals?.work_expense_cash) || 0) +
      (Number(row.totals?.work_expense_fawran) || 0);
  }
  return out;
}

const PAID_STATUSES = ["paid", "partially_refunded", "refunded"];
const OVERDUE_MS = 14 * DAY_MS;

/**
 * Who holds cash, and since when. Runs inside a country.
 *
 * "Since" is the last settlement finance closed with that technician. For
 * someone who has never settled it is their oldest cash job instead: a
 * technician who started five days ago is not two weeks late (21 Dec 2026:
 * Egypt's only technician, cash from 19 Dec, was flagged on day one).
 * A cash job is what the balance counts as cash: paid, and paid in cash or
 * with no payment method recorded (technicianCredit.collectedCashForJob).
 */
async function cashHolders(now = Date.now()) {
  const [held, lastClosed, recorded] = await Promise.all([
    TechnicianEarnings.find({ cash_balance: { $gt: 0 } }).select("technician_id cash_balance").lean(),
    TechnicianSettlement.aggregate([
      { $match: { status: "closed" } },
      { $group: { _id: "$technician_id", last: { $max: "$closed_at" } } },
    ]),
    TechnicianSettlement.countDocuments({ status: "closed" }),
  ]);
  const lastBy = new Map(lastClosed.map((r) => [String(r._id), r.last]));
  const never = held.filter((h) => !lastBy.has(String(h.technician_id))).map((h) => h.technician_id);
  const firstCash = never.length
    ? await TechnicianEarningEntry.aggregate([
        { $match: { technician_id: { $in: never } } },
        { $lookup: { from: Job.collection.name, localField: "job_id", foreignField: "_id", as: "job" } },
        { $unwind: "$job" },
        {
          $match: {
            "job.payment_status": { $in: PAID_STATUSES },
            "job.payment_method": { $in: ["cash", null, ""] },
          },
        },
        { $group: { _id: "$technician_id", first: { $min: { $ifNull: ["$created_at", "$job.completed_at"] } } } },
      ])
    : [];
  const firstBy = new Map(firstCash.map((r) => [String(r._id), r.first]));
  const holders = held.map((h) => {
    const id = String(h.technician_id);
    const lastSettled = lastBy.get(id) || null;
    const since = lastSettled || firstBy.get(id) || null;
    return {
      technician_id: h.technician_id,
      cash: Number(h.cash_balance) || 0,
      last_settled: lastSettled,
      since,
      // No date at all: the balance is older than the records, so it is late.
      overdue: !since || now - new Date(since).getTime() > OVERDUE_MS,
    };
  });
  const dates = holders.map((h) => h.since).filter(Boolean).map((d) => new Date(d).getTime());
  return {
    holders,
    settlements_recorded: recorded,
    holding_since: dates.length ? new Date(Math.min(...dates)) : null,
  };
}

/** Cash that is somewhere between a customer's hand and the bank. */
async function cashPosition(country) {
  const { cashTotals } = require("../controllers/financeCashboxController");
  const [box, held] = await Promise.all([cashTotals(), cashHolders()]);
  const withTechnicians = held.holders.reduce((n, h) => n + h.cash, 0);
  const overdue = held.holders.filter((h) => h.overdue);
  return {
    with_technicians: money(withTechnicians, country),
    technicians_holding: held.holders.length,
    overdue_technicians: overdue.length,
    overdue: money(overdue.reduce((n, h) => n + h.cash, 0), country),
    // 0: finance has never closed a settlement in the system, so the figure
    // above is every cash payment since `holding_since`, not what the
    // technicians hold today.
    settlements_recorded: held.settlements_recorded,
    holding_since: held.holding_since,
    in_cash_box: money(box.in_hand, country),
    received: money(box.received, country),
    deposited: money(box.deposited, country),
  };
}

/**
 * Finished jobs with a price that are marked unpaid, sorted into three:
 *  - unpaid: a payment method is recorded and the money is not in;
 *  - not_recorded: no payment method at all, so the system cannot tell if
 *    the customer paid (mostly old office jobs; finance checks them);
 *  - pay_later: paid through the Pay Later provider, which settles later.
 * Only the first is money the customer still owes.
 */
const unpaidKind = {
  $switch: {
    branches: [
      { case: { $in: [{ $ifNull: ["$payment_method", ""] }, ["", "not recorded"]] }, then: "not_recorded" },
      { case: { $eq: ["$payment_method", "pay_later"] }, then: "pay_later" },
    ],
    default: "unpaid",
  },
};

/** Completed jobs nobody has paid for, by how long ago they were finished. */
async function unpaidJobs(country) {
  const now = Date.now();
  const rows = await Job.aggregate([
    { $match: { job_status: "completed", payment_status: "unpaid", price: { $gt: 0 } } },
    {
      $project: {
        price: 1,
        kind: unpaidKind,
        checked: { $cond: [{ $eq: ["$finance_status", "audited"] }, 1, 0] },
        age: { $divide: [{ $subtract: [new Date(now), { $ifNull: ["$completed_at", "$createdAt"] }] }, DAY_MS] },
      },
    },
    {
      $group: {
        _id: {
          kind: "$kind",
          age: { $cond: [{ $lte: ["$age", 7] }, "week", { $cond: [{ $lte: ["$age", 30] }, "month", "older"] }] },
        },
        jobs: { $sum: 1 },
        amount: { $sum: "$price" },
        checked: { $sum: "$checked" },
      },
    },
  ]);
  const of = (kind) => rows.filter((r) => r._id.kind === kind);
  const sum = (list, field) => list.reduce((n, r) => n + (r[field] || 0), 0);
  const bucket = (key, label) => {
    const row = rows.find((r) => r._id.kind === "unpaid" && r._id.age === key) || { jobs: 0, amount: 0 };
    return { key, label, jobs: row.jobs, amount: money(row.amount, country) };
  };
  const buckets = [bucket("week", "Up to 7 days"), bucket("month", "8 to 30 days"), bucket("older", "Over 30 days")];
  const notRecorded = of("not_recorded");
  const payLater = of("pay_later");
  return {
    jobs: buckets.reduce((n, b) => n + b.jobs, 0),
    amount: money(buckets.reduce((n, b) => n + b.amount.amount, 0), country),
    buckets,
    not_recorded: {
      jobs: sum(notRecorded, "jobs"),
      amount: money(sum(notRecorded, "amount"), country),
      not_checked: sum(notRecorded, "jobs") - sum(notRecorded, "checked"),
    },
    pay_later: { jobs: sum(payLater, "jobs"), amount: money(sum(payLater, "amount"), country) },
  };
}

/** One country's month: profit and loss, unit economics, cash, targets. */
async function financials(country, month) {
  const { start, end } = monthBounds(country, month);
  const prev = monthBounds(country, shiftMonth(month, -1));
  const now = new Date();
  const lastYear = monthBounds(country, shiftMonth(month, -12));
  const [jobs, before, yearAgo, settled, overheads, cash, unpaid, hours] = await Promise.all([
    jobMoney(start, end),
    jobMoney(prev.start, prev.end),
    jobMoney(lastYear.start, lastYear.end),
    settlementsIn(start, end),
    // Rent, salaries and the like, written by head office for this month.
    require("./superPeople").costTotal(month),
    cashPosition(country),
    unpaidJobs(country),
    TechnicianEarnings.aggregate([
      { $unwind: "$weekly_earnings" },
      { $match: { "weekly_earnings.week_start": { $gte: new Date(start.getTime() - 6 * DAY_MS), $lt: end } } },
      { $group: { _id: null, hours: { $sum: { $ifNull: ["$weekly_earnings.hours_online", 0] } } } },
    ]),
  ]);
  // This month's figures at this month's dollar rate.
  const m = (amount) => money(amount, countryInMonth(country, month));
  // Running costs: what technicians spent in the field (from their closed
  // settlements) plus the costs head office wrote for the month.
  const runningCosts = settled.running_costs + overheads;
  const profit = jobs.gross_profit - runningCosts;
  const technicians = jobs.technicians.size;
  const onlineHours = hours[0]?.hours || 0;
  const per = (amount, by) => m(by > 0 ? amount / by : 0);

  // Where the month is heading, when it is still running.
  const running = now >= start && now < end;
  const daysInMonth = Math.round((end - start) / DAY_MS);
  const elapsed = running ? Math.max(1, Math.ceil((now - start) / DAY_MS)) : daysInMonth;
  const forecast = (actual) => (running ? (actual / elapsed) * daysInMonth : actual);
  const target = country.targets || {};
  const against = (actual, goal) => (goal > 0 ? round1((actual / goal) * 100) : null);

  return {
    ...head(country),
    month,
    usd_rate: usdRateForMonth(country, month),
    usd_rate_source: usdRateSource(country),
    jobs: jobs.jobs,
    truncated: jobs.truncated,
    revenue: m(jobs.revenue),
    cost: m(jobs.cost),
    gross_profit: m(jobs.gross_profit),
    margin: pct(jobs.gross_profit, jobs.revenue),
    refunded: m(jobs.refunded),
    waived: m(jobs.waived),
    running_costs: m(runningCosts),
    field_costs: m(settled.running_costs),
    overheads: m(overheads),
    profit: m(profit),
    // The same month last year, at that month's own dollar rate.
    year_ago: {
      month: shiftMonth(month, -12),
      jobs: yearAgo.jobs,
      revenue: money(yearAgo.revenue, countryInMonth(country, shiftMonth(month, -12))),
      revenue_change: yearAgo.revenue ? change(jobs.revenue, yearAgo.revenue) : null,
      jobs_change: yearAgo.jobs ? change(jobs.jobs, yearAgo.jobs) : null,
    },
    // What the country owes head office for the month, when a fee is set.
    head_office_fee:
      country.headOfficeFeePercent != null
        ? { percent: country.headOfficeFeePercent, due: m((jobs.revenue * country.headOfficeFeePercent) / 100) }
        : null,
    // Prices include the tax: this is the part of revenue that is tax.
    tax:
      country.tax?.ratePercent != null && country.tax.ratePercent > 0
        ? {
            name: country.tax.name || "VAT",
            percent: country.tax.ratePercent,
            registration_number: country.tax.registrationNumber || "",
            within_revenue: m(jobs.revenue - jobs.revenue / (1 + country.tax.ratePercent / 100)),
            revenue_before_tax: m(jobs.revenue / (1 + country.tax.ratePercent / 100)),
          }
        : null,
    previous: {
      month: shiftMonth(month, -1),
      jobs: before.jobs,
      revenue: m(before.revenue),
      gross_profit: m(before.gross_profit),
    },
    changes: {
      revenue: change(jobs.revenue, before.revenue),
      gross_profit: change(jobs.gross_profit, before.gross_profit),
      jobs: change(jobs.jobs, before.jobs),
    },
    per_job: {
      revenue: per(jobs.revenue, jobs.jobs),
      cost: per(jobs.cost, jobs.jobs),
      gross_profit: per(jobs.gross_profit, jobs.jobs),
    },
    per_technician: {
      technicians,
      revenue: per(jobs.revenue, technicians),
      gross_profit: per(jobs.gross_profit, technicians),
      jobs: technicians ? round1(jobs.jobs / technicians) : null,
    },
    per_online_hour: {
      hours: round1(onlineHours),
      revenue: per(jobs.revenue, onlineHours),
      gross_profit: per(jobs.gross_profit, onlineHours),
    },
    payment_methods: [...jobs.methods.entries()]
      .map(([method, row]) => ({
        method,
        jobs: row.jobs,
        share: pct(row.jobs, jobs.jobs),
        revenue: m(row.revenue),
      }))
      .sort((a, b) => b.jobs - a.jobs),
    audit: {
      audited: jobs.audited,
      not_audited: jobs.jobs - jobs.audited,
      share: pct(jobs.audited, jobs.jobs),
    },
    settlements: {
      closed: settled.closed,
      cash_to_collect: m(settled.cash_to_collect),
      received: m(settled.received),
      short: m(settled.short),
      over: m(settled.over),
    },
    cash,
    unpaid,
    target: {
      monthly_revenue: target.monthlyRevenue != null ? m(target.monthlyRevenue) : null,
      monthly_jobs: target.monthlyJobs ?? null,
      revenue_reached: against(jobs.revenue, target.monthlyRevenue),
      jobs_reached: against(jobs.jobs, target.monthlyJobs),
      running,
      days_elapsed: elapsed,
      days_in_month: daysInMonth,
      forecast_revenue: m(forecast(jobs.revenue)),
      forecast_jobs: Math.round(forecast(jobs.jobs)),
      forecast_reached: against(forecast(jobs.revenue), target.monthlyRevenue),
    },
  };
}

/** The group: every country's month added up, in US dollars only. */
function groupMoney(rows) {
  const total = (pick) => sumUsd(rows.map(pick));
  const revenue = total((r) => r.revenue);
  const gross = total((r) => r.gross_profit);
  const cost = total((r) => r.cost);
  const running = total((r) => r.running_costs);
  const profit = total((r) => r.profit);
  const before = total((r) => r.previous.revenue);
  const jobs = rows.reduce((n, r) => n + r.jobs, 0);
  return {
    // false when a country with money has no dollar rate and is left out.
    complete: [revenue, gross, cost, running, profit].every((t) => t.complete),
    missing_rate: rows.filter((r) => r.usd_rate == null).map((r) => r.code),
    jobs,
    revenue_usd: revenue.usd,
    cost_usd: cost.usd,
    gross_profit_usd: gross.usd,
    margin: pct(gross.usd, revenue.usd),
    running_costs_usd: running.usd,
    profit_usd: profit.usd,
    previous_revenue_usd: before.usd,
    revenue_change: change(revenue.usd, before.usd),
    refunded_usd: total((r) => r.refunded).usd,
    unpaid_usd: total((r) => r.unpaid.amount).usd,
    not_recorded_usd: total((r) => r.unpaid.not_recorded.amount).usd,
    not_recorded_jobs: rows.reduce((n, r) => n + r.unpaid.not_recorded.jobs, 0),
    settlements_recorded: rows.reduce((n, r) => n + (r.cash.settlements_recorded || 0), 0),
    cash_with_technicians_usd: total((r) => r.cash.with_technicians).usd,
    cash_in_boxes_usd: total((r) => r.cash.in_cash_box).usd,
    forecast_revenue_usd: total((r) => r.target.forecast_revenue).usd,
    target_revenue_usd: sumUsd(rows.map((r) => r.target.monthly_revenue).filter(Boolean)).usd,
    revenue_per_job_usd: jobs ? round2(revenue.usd / jobs) : 0,
    share_of_revenue: rows.map((r) => ({
      code: r.code,
      name: r.name,
      usd: r.revenue.usd,
      share: pct(r.revenue.usd || 0, revenue.usd),
    })),
  };
}

async function financialsAnswer(query = {}) {
  const month = parseMonth(query.month);
  const countries = await eachCountry((country) => financials(country, month), {
    only: parseOnly(query.countries),
  });
  const total = groupMoney(countries);
  const extras = require("./superExtras");
  const budget = extras.budgetProgress((await extras.settings()).budget, total, month);
  return { month, total, budget, countries };
}

/** Month by month for the last `months`: revenue and gross profit, both currencies. */
async function financeTrend(query = {}) {
  const last = parseMonth(query.month);
  const count = Math.min(12, Math.max(2, Number(query.months) || 6));
  const months = Array.from({ length: count }, (_, i) => shiftMonth(last, i - (count - 1)));
  const countries = await eachCountry(
    async (country) => {
      const points = [];
      for (const month of months) {
        const { start, end } = monthBounds(country, month);
        const j = await jobMoney(start, end);
        points.push({
          month,
          jobs: j.jobs,
          revenue: money(j.revenue, countryInMonth(country, month)),
          gross_profit: money(j.gross_profit, countryInMonth(country, month)),
        });
      }
      return { ...head(country), points };
    },
    { only: parseOnly(query.countries) }
  );
  return {
    months,
    total: months.map((month, i) => ({
      month,
      jobs: countries.reduce((n, c) => n + c.points[i].jobs, 0),
      revenue_usd: sumUsd(countries.map((c) => c.points[i].revenue)).usd,
      gross_profit_usd: sumUsd(countries.map((c) => c.points[i].gross_profit)).usd,
    })),
    countries,
  };
}

// ---------------------------------------------------------------------------
// What needs attention
// ---------------------------------------------------------------------------

const SEVERITY_ORDER = { urgent: 0, warning: 1, note: 2 };

/**
 * Today's times to assign and to arrive, as the MIDDLE job's time (median),
 * with the same rules as every page (superInsights: assignedAfterMade,
 * arrivedAfterAssigned). The middle, not the average: on 21 Dec 2026 one job
 * of 243 minutes turned a day of about 30-minute arrivals into "50 minutes,
 * urgent". Runs inside the country.
 */
async function todayTimings(country, day) {
  const start = insights.localDayStart(country.timezone, day);
  const rows = await Job.find({ createdAt: { $gte: start, $lt: new Date(start.getTime() + DAY_MS) } })
    .select("createdAt assigned_at arrived_at")
    .lean();
  const cap = insights.TIMING_CAP_MS;
  const leeway = insights.ASSIGN_LEEWAY_MS;
  const assign = [];
  const arrive = [];
  for (const j of rows) {
    const made = j.createdAt ? new Date(j.createdAt).getTime() : null;
    const assigned = j.assigned_at ? new Date(j.assigned_at).getTime() : null;
    const arrived = j.arrived_at ? new Date(j.arrived_at).getTime() : null;
    if (made != null && assigned != null && assigned >= made - leeway && assigned - made <= cap) {
      assign.push(Math.max(0, assigned - made) / 60000);
    }
    if (assigned != null && arrived != null && arrived > assigned && arrived - assigned <= cap) {
      arrive.push((arrived - assigned) / 60000);
    }
  }
  const middle = (list) => {
    if (!list.length) return null;
    const sorted = [...list].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    const value = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
    return round1(value);
  };
  return {
    assign: { minutes: middle(assign), jobs: assign.length },
    arrive: { minutes: middle(arrive), jobs: arrive.length },
  };
}

async function alertsFor(country) {
  const now = new Date();
  const today = startOfBusinessDay(country.timezone, now);
  const weekAgo = new Date(now.getTime() - 7 * DAY_MS);
  const out = [];
  const add = (severity, kind, title, detail, open = null) =>
    out.push({ severity, kind, country: country.code, country_name: country.names?.en || country.code, title, detail, open });

  const [oldestSos, sosWaiting, online, jobsToday, cancelledToday, refused, oldUnpaid, gms, finance, cash] =
    await Promise.all([
      SOSRequest.findOne({ status: "pending" }).sort({ createdAt: 1 }).select("createdAt").lean(),
      SOSRequest.countDocuments({ status: "pending" }),
      Technician.countDocuments({ isActive: true, currentStatus: { $in: ["Online", "On Job"] } }),
      Job.countDocuments({ createdAt: { $gte: today } }),
      Job.countDocuments({ createdAt: { $gte: today }, job_status: "cancelled" }),
      CoverageMiss.countDocuments({ countryCode: country.code, at: { $gte: weekAgo } }),
      Job.aggregate([
        {
          $match: {
            job_status: "completed",
            payment_status: "unpaid",
            price: { $gt: 0 },
            completed_at: { $lt: new Date(now.getTime() - 30 * DAY_MS) },
          },
        },
        {
          $group: {
            _id: unpaidKind,
            jobs: { $sum: 1 },
            amount: { $sum: "$price" },
            checked: { $sum: { $cond: [{ $eq: ["$finance_status", "audited"] }, 1, 0] } },
          },
        },
      ]),
      // Everyone who runs this country as its GM, also from another home country.
      require("./superStaff")
        .adminsWorkingIn(country.code)
        .then((team) => team.filter((a) => a.roleHere === "Country GM").length),
      // Inside the country's scope: includes finance people who work here from another home.
      FinanceUser.countDocuments({ isActive: { $ne: false } }),
      cashPosition(country),
    ]);

  // Service targets: today's jobs against the minutes head office set. Three
  // jobs at least, so one slow job early in the day does not raise an alarm.
  const assignTarget = Number(country.targets?.assignMinutes) || 0;
  const arriveTarget = Number(country.targets?.arriveMinutes) || 0;
  if (country.active && (assignTarget || arriveTarget)) {
    const day = localDayOf(country.timezone, now);
    const todays = await todayTimings(country, day);
    const late = (label, kind, actual, target, counted) => {
      if (!target || actual == null || counted < 3 || actual <= target) return;
      add(
        actual > target * 2 ? "urgent" : "warning",
        kind,
        `Taking ${actual} minutes ${label} today; the target is ${target}`,
        `The middle time of today's ${counted} jobs that got that far: half took longer, half less.`,
        "/jobs"
      );
    };
    late("to assign a technician", "slow_assign", todays.assign.minutes, assignTarget, todays.assign.jobs);
    late("to arrive", "slow_arrive", todays.arrive.minutes, arriveTarget, todays.arrive.jobs);
  }

  const waited = oldestSos ? Math.round((now - new Date(oldestSos.createdAt)) / 60000) : 0;
  if (sosWaiting && waited >= 5) {
    add(
      waited >= 15 ? "urgent" : "warning",
      "sos_waiting",
      `${sosWaiting} SOS waiting, the oldest for ${waited} minutes`,
      "Nobody has taken these requests yet.",
      "/sos"
    );
  }
  if (country.active && online === 0) {
    add("urgent", "no_technicians", "No technician is online", "The country is open and nobody can be sent.", "/live-map");
  }
  if (jobsToday >= 8 && cancelledToday / jobsToday >= 0.25) {
    add(
      "warning",
      "cancellations",
      `${Math.round((cancelledToday / jobsToday) * 100)}% of today's jobs were cancelled`,
      `${cancelledToday} of ${jobsToday} jobs made today.`,
      "/jobs"
    );
  }
  if (refused >= 10) {
    add(
      "note",
      "outside_zone",
      `${refused} requests were refused outside the zones this week`,
      "People are asking from places the zones do not cover.",
      null
    );
  }
  // Only jobs with a payment method recorded are money a customer owes. Pay
  // Later is a provider that settles later, and a job with no method at all is
  // one the system cannot judge: finance checks it.
  const unpaid = oldUnpaid.find((r) => r._id === "unpaid");
  const unrecorded = oldUnpaid.find((r) => r._id === "not_recorded");
  if (unrecorded?.jobs) {
    const amount = money(unrecorded.amount, country);
    const unchecked = unrecorded.jobs - (unrecorded.checked || 0);
    add(
      "note",
      "payment_not_recorded",
      unrecorded.jobs === 1
        ? "1 finished job has no payment recorded"
        : `${unrecorded.jobs} finished jobs have no payment recorded`,
      `${amount.currency} ${amount.amount.toLocaleString("en")}${amount.usd != null ? ` ($${amount.usd.toLocaleString("en")})` : ""}. ` +
        "Finished over 30 days ago with no payment method, so the system cannot tell if they were paid" +
        (unchecked > 0 ? `; finance has not checked ${unchecked === unrecorded.jobs ? "any of them" : `${unchecked} of them`}.` : "."),
      "/jobs"
    );
  }
  if (unpaid?.jobs) {
    const amount = money(unpaid.amount, country);
    add(
      "warning",
      "unpaid",
      unpaid.jobs === 1
        ? "1 finished job unpaid for over 30 days"
        : `${unpaid.jobs} finished jobs unpaid for over 30 days`,
      `${amount.currency} ${amount.amount.toLocaleString("en")}${amount.usd != null ? ` ($${amount.usd.toLocaleString("en")})` : ""}`,
      "/jobs"
    );
  }
  if (cash.overdue_technicians > 0 && cash.settlements_recorded === 0) {
    // Finance has never closed a settlement here, so the balance only grows:
    // it is every cash payment since the first one, not cash in hand today.
    const all = cash.with_technicians;
    const since = cash.holding_since
      ? new Date(cash.holding_since).toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: country.timezone || "UTC" })
      : null;
    add(
      "note",
      "cash_no_settlements",
      "No cash settlements are recorded",
      `${all.currency} ${all.amount.toLocaleString("en")}${all.usd != null ? ` ($${all.usd.toLocaleString("en")})` : ""} in cash payments` +
        `${since ? ` since ${since}` : ""}, with ${cash.technicians_holding} ${cash.technicians_holding === 1 ? "technician" : "technicians"}. ` +
        "This only comes down when finance closes settlements in the finance portal.",
      null
    );
  } else if (cash.overdue_technicians > 0) {
    add(
      "warning",
      "cash_not_settled",
      cash.overdue_technicians === 1
        ? "1 technician holds cash and has not settled for two weeks"
        : `${cash.overdue_technicians} technicians hold cash and have not settled for two weeks`,
      `${cash.overdue.currency} ${cash.overdue.amount.toLocaleString("en")}${cash.overdue.usd != null ? ` ($${cash.overdue.usd.toLocaleString("en")})` : ""}`,
      null
    );
  }
  if (usdRateOf(country) == null) {
    add("warning", "no_usd_rate", "No dollar rate is set", `${country.currency} amounts cannot be shown in dollars or added to the group total.`, null);
  }
  if (country.active && gms === 0) {
    add("note", "no_gm", "No Country GM", "Nobody is named as running this country.", null);
  }
  if (country.active && finance === 0) {
    add("note", "no_finance", "No finance user", "Nobody keeps this country's books yet.", null);
  }
  const drafts = (country.zones || []).filter(
    (z) => z.draft && JSON.stringify(z.draft) !== JSON.stringify(z.published)
  );
  if (drafts.length) {
    add("note", "zone_draft", `${drafts.length} zone ${drafts.length === 1 ? "draft is" : "drafts are"} not published`, drafts.map((z) => z.name).join(", "), null);
  }
  if (country.active && !(country.zones || []).some((z) => z.published) && country.code !== "QA") {
    add("warning", "no_zone", "Open with no published zone", "Customers are covered by App Settings areas only.", null);
  }
  return out;
}

async function alertsAnswer(query = {}) {
  const perCountry = await eachCountry((country) => alertsFor(country), { only: parseOnly(query.countries) });
  const alerts = perCountry.flat().sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
  const count = (severity) => alerts.filter((a) => a.severity === severity).length;
  return {
    at: new Date().toISOString(),
    counts: { urgent: count("urgent"), warning: count("warning"), note: count("note"), total: alerts.length },
    alerts,
  };
}

// ---------------------------------------------------------------------------
// Board pack and digest
// ---------------------------------------------------------------------------

/** The month as sheets of rows, for the Excel board pack. */
async function boardPack(query = {}) {
  const month = parseMonth(query.month);
  const [finance, operations, people] = await Promise.all([
    financialsAnswer({ month, countries: query.countries }),
    insights.operations({ from: `${month}-01`, to: monthEnd(month), countries: query.countries }),
    insights.customersAnswer({ from: `${month}-01`, to: monthEnd(month), countries: query.countries }),
  ]);
  const usd = (v) => (v == null ? "" : v);
  const t = finance.total;
  const sheets = {
    Summary: [
      ["Sanad RSA: head office board pack", month],
      ["Money is in each country's own currency and in US dollars. Totals are in US dollars."],
      [],
      ["Group, US dollars", ""],
      ["Completed jobs", t.jobs],
      ["Revenue", t.revenue_usd],
      ["Job costs", t.cost_usd],
      ["Gross profit", t.gross_profit_usd],
      ["Gross margin %", usd(t.margin)],
      ["Running costs", t.running_costs_usd],
      ["Profit after running costs", t.profit_usd],
      ["Revenue last month", t.previous_revenue_usd],
      ["Change on last month %", usd(t.revenue_change)],
      ["Unpaid finished jobs (payment method recorded)", t.unpaid_usd],
      ["Finished jobs with no payment recorded", t.not_recorded_usd],
      [t.settlements_recorded ? "Cash with technicians" : "Cash payments with technicians (no settlements recorded)", t.cash_with_technicians_usd],
      ["Cash in the cash boxes", t.cash_in_boxes_usd],
      ...(t.complete ? [] : [["Left out of the dollar totals (no rate set)", t.missing_rate.join(", ")]]),
    ],
    "Profit and loss": [
      ["Country", "Currency", "USD rate", "Jobs", "Revenue", "Revenue USD", "Job costs", "Job costs USD", "Gross profit", "Gross profit USD", "Margin %", "Running costs", "Running costs USD", "Profit", "Profit USD", "Refunded", "Revenue last month", "Change %"],
      ...finance.countries.map((c) => [
        c.name, c.currency, usd(c.usd_rate), c.jobs,
        c.revenue.amount, usd(c.revenue.usd), c.cost.amount, usd(c.cost.usd),
        c.gross_profit.amount, usd(c.gross_profit.usd), usd(c.margin),
        c.running_costs.amount, usd(c.running_costs.usd), c.profit.amount, usd(c.profit.usd),
        c.refunded.amount, c.previous.revenue.amount, usd(c.changes.revenue),
      ]),
      ["Group", "USD", "", t.jobs, "", t.revenue_usd, "", t.cost_usd, "", t.gross_profit_usd, usd(t.margin), "", t.running_costs_usd, "", t.profit_usd, "", "", usd(t.revenue_change)],
    ],
    "Cash and unpaid": [
      ["Country", "Currency", "Cash with technicians", "USD", "Technicians holding cash", "Not settled for 2 weeks", "Settlements recorded", "Cash in the cash box", "USD", "Unpaid finished jobs", "Unpaid amount", "USD", "Unpaid over 30 days", "No payment recorded (jobs)", "No payment recorded (amount)", "USD"],
      ...finance.countries.map((c) => [
        c.name, c.currency, c.cash.with_technicians.amount, usd(c.cash.with_technicians.usd),
        c.cash.technicians_holding, c.cash.overdue_technicians, c.cash.settlements_recorded, c.cash.in_cash_box.amount, usd(c.cash.in_cash_box.usd),
        c.unpaid.jobs, c.unpaid.amount.amount, usd(c.unpaid.amount.usd),
        c.unpaid.buckets.find((b) => b.key === "older")?.amount.amount || 0,
        c.unpaid.not_recorded.jobs, c.unpaid.not_recorded.amount.amount, usd(c.unpaid.not_recorded.amount.usd),
      ]),
      [],
      ["With no settlements recorded, \"cash with technicians\" is every cash payment since the first one: it only comes down when finance closes settlements in the finance portal."],
      ["\"No payment recorded\": finished jobs with no payment method, so the system cannot tell if they were paid. Finance checks them."],
    ],
    Targets: [
      ["Country", "Currency", "Revenue target", "Revenue so far", "Reached %", "Forecast for the month", "Forecast against target %", "Jobs target", "Jobs so far", "Forecast jobs"],
      ...finance.countries.map((c) => [
        c.name, c.currency, c.target.monthly_revenue?.amount ?? "", c.revenue.amount, usd(c.target.revenue_reached),
        c.target.forecast_revenue.amount, usd(c.target.forecast_reached), c.target.monthly_jobs ?? "", c.jobs, c.target.forecast_jobs,
      ]),
    ],
    Operations: [
      ["Country", "Jobs made", "Completed", "Cancelled", "Cancelled %", "Minutes to assign", "Minutes to arrive", "Rating", "Complaints per 100 jobs", "Technicians with jobs", "Jobs per technician", "Online time on jobs %"],
      ...operations.countries.map((c) => [
        c.name, c.totals.jobs, c.totals.completed, c.totals.cancelled, usd(c.totals.cancel_rate),
        usd(c.totals.minutes_to_assign), usd(c.totals.minutes_to_arrive), usd(c.totals.rating),
        usd(c.quality.complaints_per_100_jobs), c.technicians.active, usd(c.technicians.jobs_per_technician), usd(c.technicians.utilisation),
      ]),
    ],
    Customers: [
      ["Country", "Customers", "New this month", "Active this month", "Repeat customers %", "New who booked %", "Packages active", "Packages sold", "Package revenue", "Package revenue USD", "Leads", "Leads converted %"],
      ...people.countries.map((c) => [
        c.name, c.customers.total, c.customers.new, c.customers.active, usd(c.customers.repeat_rate),
        usd(c.customers.signup_to_first_job), c.packages.active, c.packages.sold, c.packages.revenue.amount,
        usd(c.packages.revenue.usd), c.leads.total, usd(c.leads.conversion),
      ]),
    ],
  };
  // The budget, running costs, prices and marketing, as their pages show them.
  const extras = require("./superExtras");
  const span = { from: `${month}-01`, to: monthEnd(month), countries: query.countries };
  const [prices, marketing, costs] = await Promise.all([
    extras.pricesAnswer(span),
    extras.marketingAnswer(span),
    require("./superPeople").costs({ month, countries: query.countries }),
  ]);
  const b = finance.budget;
  sheets.Budget = [
    ["Group budget, US dollars", month],
    [],
    ["", "Budget", "Actual", "Reached %", "Heading for", "Heading for %"],
    ...[
      ["Revenue", b?.revenue],
      ["Profit after running costs", b?.profit],
      ["Completed jobs", b?.jobs],
    ].map(([label, line]) =>
      line ? [label, line.target, line.actual, line.reached, line.forecast, line.forecast_reached] : [label, "No budget set"]
    ),
    [],
    ["Country", "Head-office fee %", "Fee due", "Fee due, USD", "Tax", "Tax %", "Tax inside revenue", "Tax inside revenue, USD", "Revenue, same month last year", "Change %"],
    ...finance.countries.map((c) => [
      c.name,
      c.head_office_fee ? c.head_office_fee.percent : "",
      c.head_office_fee ? c.head_office_fee.due.amount : "",
      c.head_office_fee ? usd(c.head_office_fee.due.usd) : "",
      c.tax ? c.tax.name : "",
      c.tax ? c.tax.percent : "",
      c.tax ? c.tax.within_revenue.amount : "",
      c.tax ? usd(c.tax.within_revenue.usd) : "",
      c.year_ago.revenue.amount,
      c.year_ago.revenue_change == null ? "" : c.year_ago.revenue_change,
    ]),
  ];
  sheets["Running costs"] = [
    ["Running costs written by head office", month],
    [],
    ["Country", "What for", "Amount", "Currency", "USD", "Note", "Added by"],
    ...costs.countries.flatMap((c) => c.rows.map((r) => [c.name, r.category, r.amount.amount, r.amount.currency, usd(r.amount.usd), r.note, r.added_by])),
  ];
  sheets.Prices = [
    ["What customers paid per service, on average", month],
    [],
    ["Service", "Jobs", ...prices.countries.flatMap((c) => [`${c.name}, ${c.currency}`, `${c.name}, USD`, `${c.name}, jobs`]), "Gap between countries, USD"],
    ...prices.services.map((s) => [
      s.service,
      s.jobs,
      ...prices.countries.flatMap((c) => {
        const cell = s.cells[c.code];
        return cell ? [cell.average.amount, usd(cell.average.usd), cell.jobs] : ["", "", ""];
      }),
      s.spread_usd == null ? "" : s.spread_usd,
    ]),
  ];
  sheets.Marketing = [
    ["Marketing: leads, jobs won and revenue per source", month],
    [],
    ["Country", "Source", "Leads", "Became jobs", "Became jobs %", "Lost", "Revenue", "Currency", "Revenue, USD"],
    ...marketing.countries.flatMap((c) => [
      ...c.sources.map((s) => [c.name, s.source, s.leads, s.converted, s.conversion, s.lost, s.revenue.amount, s.revenue.currency, usd(s.revenue.usd)]),
      [c.name, "All sources", c.leads, c.converted, c.conversion, "", c.revenue.amount, c.revenue.currency, usd(c.revenue.usd)],
      [c.name, "Marketing cost", "", "", "", "", c.spend.amount, c.spend.currency, usd(c.spend.usd)],
    ]),
  ];
  return { month, sheets };
}

function monthEnd(month) {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

/** Yesterday in each country, in a few lines, for a morning email. */
async function digest() {
  const yesterday = insights.addDays(new Date().toISOString().slice(0, 10), -1);
  const [day, alerts] = await Promise.all([
    insights.overview({ from: yesterday, to: yesterday }),
    alertsAnswer(),
  ]);
  const usd = (n) => `$${Number(n || 0).toLocaleString("en", { maximumFractionDigits: 0 })}`;
  const lines = [
    `Sanad RSA head office, ${yesterday}`,
    "",
    `All countries: ${day.total.jobs} jobs, ${day.total.completed} completed, ${usd(day.total.revenue_usd)} revenue.`,
    "",
    ...day.countries.map(
      (c) =>
        `${c.name}: ${c.jobs} jobs, ${c.completed} completed, ${c.cancelled} cancelled, ` +
        `${c.revenue.currency} ${c.revenue.amount.toLocaleString("en")}` +
        `${c.revenue.usd != null ? ` (${usd(c.revenue.usd)})` : ""}, ${c.customers.new} new customers.`
    ),
  ];
  if (alerts.alerts.length) {
    lines.push("", "Needs attention:");
    for (const a of alerts.alerts.slice(0, 12)) lines.push(`- ${a.country_name}: ${a.title}`);
  }
  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return {
    day: yesterday,
    subject: `Sanad RSA head office: ${yesterday}`,
    text: lines.join("\n"),
    html: `<div style="font:15px/1.5 Arial,sans-serif;color:#101828">${lines.map((l) => (l ? `<p style="margin:0 0 6px">${esc(l)}</p>` : "<br>")).join("")}</div>`,
    alerts: alerts.counts,
    // The group's day in numbers, for the morning push on the phone app.
    total: { jobs: day.total.jobs, completed: day.total.completed, revenue_usd: day.total.revenue_usd },
  };
}

module.exports = {
  parseMonth,
  shiftMonth,
  monthBounds,
  monthEnd,
  jobMoney,
  cashPosition,
  cashHolders,
  unpaidJobs,
  todayTimings,
  financials,
  groupMoney,
  financialsAnswer,
  financeTrend,
  alertsFor,
  alertsAnswer,
  boardPack,
  digest,
  localDayOf,
};
