// Audit of head office's figures on the live system. Read only: it signs in and asks; it never writes.
//
// Three kinds of check:
//   SUM     the arithmetic inside one answer adds up (totals, shares, dollars)
//   AGREE   two head-office pages that show the same thing show the same number
//   ADMIN   head office agrees with the country admin's own, separately written counts
//
//   node audit.mjs <outFile.json>      env: HO_EMAIL, HO_PASS
import fs from "node:fs";

const A = "https://clicks-admin-api-production.up.railway.app/api";
const H = { "Content-Type": "application/json", Origin: "https://super.clicks.qa" };
const login = await fetch(`${A}/auth/login`, { method: "POST", headers: H, body: JSON.stringify({ email: process.env.HO_EMAIL, password: process.env.HO_PASS }) }).then((r) => r.json());
if (!login.accessToken) {
  console.log("sign-in did not give a token:", JSON.stringify(login).slice(0, 200));
  process.exit(1);
}
const auth = { ...H, Authorization: `Bearer ${login.accessToken}` };
const get = async (path) => {
  const r = await fetch(`${A}/${path}`, { headers: auth });
  if (!r.ok) return { __status: r.status };
  return r.json();
};

const results = [];
const near = (a, b, tolerance = 0.011) => a != null && b != null && Math.abs(Number(a) - Number(b)) <= tolerance + Math.abs(Number(b)) * 1e-9;
function check(kind, page, what, actual, expected, { tolerance = 0.011, note = "" } = {}) {
  const ok = typeof expected === "boolean" || typeof expected === "string" ? actual === expected : near(actual, expected, tolerance);
  results.push({ ok, kind, page, what, actual, expected, note });
}
const note = (page, what, detail) => results.push({ ok: null, kind: "NOTE", page, what, note: detail });
const sum = (rows, f) => rows.reduce((n, r) => n + (Number(f(r)) || 0), 0);
const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const pct = (part, whole) => (whole ? Math.round((part / whole) * 1000) / 10 : null);
const moneyOk = (page, what, m, rate) => {
  if (!m) return;
  if (rate == null) return check("SUM", page, `${what}: no dollar figure without a rate`, m.usd === null, true);
  check("SUM", page, `${what}: dollars = amount / rate`, m.usd, round2(m.amount / rate), { tolerance: 0.011 });
};

const today = new Date().toISOString().slice(0, 10);
const month = today.slice(0, 7);
const [overview, operations, customers, financials, trend, live, alerts, stale, cash, league, shift, prices, marketing, sensitive, access, countriesList, todayView] = await Promise.all([
  get("super/insights/overview"),
  get("super/insights/operations"),
  get("super/insights/customers"),
  get(`super/insights/financials?month=${month}`),
  get(`super/insights/financials/trend?month=${month}`),
  get("super/insights/map/live"),
  get("super/insights/alerts"),
  get("super/insights/stale-jobs"),
  get("super/insights/cash-chase?limit=200"),
  get("super/insights/league?limit=200"),
  get("super/insights/shift-cover"),
  get("super/insights/prices"),
  get("super/insights/marketing"),
  get("super/insights/sensitive?days=7"),
  get("super/access"),
  get("countries"),
  get(`super/insights/overview?from=${today}&to=${today}`),
]);
const rateOf = new Map((countriesList.countries || []).map((c) => [c.code, c.usdRateInForce]));

// ---------------------------------------------------------------- Overview
{
  const P = "Overview";
  const cs = overview.countries;
  check("SUM", P, "group jobs = sum of countries", overview.total.jobs, sum(cs, (c) => c.jobs));
  check("SUM", P, "group completed = sum of countries", overview.total.completed, sum(cs, (c) => c.completed));
  check("SUM", P, "group cancelled = sum of countries", overview.total.cancelled, sum(cs, (c) => c.cancelled));
  check("SUM", P, "group revenue in dollars = sum of countries' dollars", overview.total.revenue_usd, round2(sum(cs, (c) => c.revenue.usd)), { tolerance: 0.02 });
  check("SUM", P, "group cancelled % = cancelled / jobs", overview.total.cancel_rate, pct(overview.total.cancelled, overview.total.jobs), { tolerance: 0.051 });
  check("SUM", P, "the group's days add up to the group's jobs", sum(overview.total.daily, (d) => d.jobs), overview.total.jobs);
  check("SUM", P, "'left out' flag is right", overview.total.revenue_usd_complete, cs.every((c) => c.revenue.usd != null || c.revenue.amount === 0));
  for (const c of cs) {
    const Q = `${P}, ${c.name}`;
    moneyOk(Q, "revenue", c.revenue, rateOf.get(c.code));
    check("SUM", Q, "cancelled % = cancelled / jobs", c.cancel_rate ?? 0, pct(c.cancelled, c.jobs) ?? 0, { tolerance: 0.051 });
    check("SUM", Q, "completed % = completed / jobs", c.completion_rate ?? 0, pct(c.completed, c.jobs) ?? 0, { tolerance: 0.051 });
    check("SUM", Q, "days add up to the period's jobs", sum(c.series, (d) => d.jobs), c.jobs);
    check("SUM", Q, "days add up to the period's revenue", round2(sum(c.series, (d) => d.revenue)), c.revenue.amount, { tolerance: 0.05 });
    check("SUM", Q, "average job = revenue / completed", c.average_job.amount, c.completed ? round2(c.revenue.amount / c.completed) : 0, { tolerance: 0.011 });
    check("SUM", Q, "completed + cancelled is not more than jobs", c.completed + c.cancelled <= c.jobs, true);
    check("SUM", Q, "series has one point per day", c.series.length, overview.period.days);
  }
}

// -------------------------------------------------------------- Operations
{
  const P = "Operations";
  for (const c of operations.countries) {
    const Q = `${P}, ${c.name}`;
    const o = overview.countries.find((x) => x.code === c.code);
    check("AGREE", Q, "jobs = Overview's jobs", c.totals.jobs, o.jobs);
    check("AGREE", Q, "completed = Overview's completed", c.totals.completed, o.completed);
    check("AGREE", Q, "revenue = Overview's revenue", c.totals.revenue.amount, o.revenue.amount);
    check("AGREE", Q, "minutes to arrive = Overview's", c.totals.minutes_to_arrive ?? -1, o.minutes_to_arrive ?? -1);
    const stage = (key) => c.funnel.stages.find((s) => s.key === key)?.value;
    check("SUM", Q, "funnel 'made' = jobs", stage("jobs"), c.totals.jobs);
    check("SUM", Q, "funnel 'completed' = completed", stage("completed") ?? -1, c.totals.completed);
    const stages = c.funnel.stages.map((s) => s.value);
    check("SUM", Q, "funnel never grows from one step to the next", stages.every((n, i) => i === 0 || n <= stages[i - 1]), true, { note: stages.join(" > ") });
    check("SUM", Q, "busy hours add up to jobs", sum(c.busy_hours.matrix.flat(), (n) => n), c.totals.jobs);
    check("SUM", Q, "services add up to jobs", sum(c.services, (s) => s.jobs), c.totals.jobs, { note: "a job with no service recorded would be missing" });
    check("SUM", Q, "who cancelled adds up to cancelled", sum(c.cancellations.by, (b) => b.jobs ?? b.count ?? 0), c.totals.cancelled);
    check("SUM", Q, "cancellations total = cancelled", c.cancellations.total, c.totals.cancelled);
    check("SUM", Q, "stars add up to rated jobs", sum(c.quality.stars, (s) => s.jobs ?? s.count ?? 0), c.quality.rated);
    check("SUM", Q, "days add up to jobs", sum(c.series, (d) => d.jobs), c.totals.jobs);
    if (c.technicians.hours_online > 0) check("SUM", Q, "share of online time on jobs = on jobs / online", c.technicians.utilisation, pct(c.technicians.hours_on_jobs, c.technicians.hours_online), { tolerance: 0.11 });
  }
}

// --------------------------------------------------------------- Customers
{
  const P = "Customers";
  check("SUM", P, "group customers = sum of countries", customers.total.customers, sum(customers.countries, (c) => c.customers.total ?? c.customers.customers ?? 0));
  check("SUM", P, "group new = sum of countries", customers.total.new, sum(customers.countries, (c) => c.customers.new ?? 0));
  check("SUM", P, "group leads = sum of countries", customers.total.leads, sum(customers.countries, (c) => c.leads.total ?? 0));
  for (const c of customers.countries) {
    const Q = `${P}, ${c.name}`;
    check("SUM", Q, "new per day adds up to new", sum(c.new_per_day, (d) => d.new_customers ?? 0), c.customers.new ?? 0);
    check("SUM", Q, "leads: converted + lost + open = total", (c.leads.converted || 0) + (c.leads.lost || 0) + (c.leads.open || 0), c.leads.total, { note: "a lead in another state would be missing" });
    check("SUM", Q, "leads' sources are not more than leads", sum(c.leads.sources, (s) => s.leads) <= c.leads.total, true);
    const o = overview.countries.find((x) => x.code === c.code);
    check("AGREE", Q, "new customers = Overview's", c.customers.new ?? 0, o.customers?.new ?? 0);
    if (marketing.countries) {
      const m = marketing.countries.find((x) => x.code === c.code);
      check("AGREE", Q, "leads = Marketing's leads", c.leads.total, m.leads);
      check("AGREE", Q, "leads that became jobs = Marketing's", c.leads.converted, m.converted);
    }
  }
}

// -------------------------------------------------------------- Financials
{
  const P = "Financials";
  const cs = financials.countries;
  const t = financials.total;
  check("SUM", P, "group jobs = sum of countries", t.jobs, sum(cs, (c) => c.jobs));
  check("SUM", P, "group revenue in dollars = sum", t.revenue_usd, round2(sum(cs, (c) => c.revenue.usd)), { tolerance: 0.02 });
  check("SUM", P, "group gross profit in dollars = sum", t.gross_profit_usd, round2(sum(cs, (c) => c.gross_profit.usd)), { tolerance: 0.02 });
  check("SUM", P, "group profit in dollars = sum", t.profit_usd, round2(sum(cs, (c) => c.profit.usd)), { tolerance: 0.02 });
  check("SUM", P, "group unpaid in dollars = sum", t.unpaid_usd, round2(sum(cs, (c) => c.unpaid.amount.usd)), { tolerance: 0.02 });
  check("SUM", P, "group margin = gross profit / revenue", t.margin, pct(t.gross_profit_usd, t.revenue_usd), { tolerance: 0.051 });
  check("SUM", P, "shares of revenue add up to 100", t.revenue_usd ? round2(sum(t.share_of_revenue, (s) => s.share)) : 100, 100, { tolerance: 0.21 });
  const moneyNoRate = cs.filter((c) => c.usd_rate == null && c.revenue.amount > 0).map((c) => c.code);
  check("SUM", P, "the dollar total is marked incomplete exactly when a country with money has no rate", t.complete, moneyNoRate.length === 0);
  check("SUM", P, "every country with money and no rate is named as left out", moneyNoRate.every((code) => t.missing_rate.includes(code)), true);
  for (const c of cs) {
    const Q = `${P}, ${c.name}`;
    for (const key of ["revenue", "cost", "gross_profit", "running_costs", "profit", "refunded"]) moneyOk(Q, key, c[key], c.usd_rate);
    check("SUM", Q, "gross profit = revenue - job costs", c.gross_profit.amount, round2(c.revenue.amount - c.cost.amount), { tolerance: 0.02 });
    check("SUM", Q, "running costs = field costs + head-office costs", c.running_costs.amount, round2(c.field_costs.amount + c.overheads.amount), { tolerance: 0.02 });
    check("SUM", Q, "profit = gross profit - running costs", c.profit.amount, round2(c.gross_profit.amount - c.running_costs.amount), { tolerance: 0.02 });
    check("SUM", Q, "margin = gross profit / revenue", c.margin ?? 0, pct(c.gross_profit.amount, c.revenue.amount) ?? 0, { tolerance: 0.051 });
    check("SUM", Q, "revenue per job = revenue / jobs", c.per_job.revenue.amount, c.jobs ? round2(c.revenue.amount / c.jobs) : 0, { tolerance: 0.011 });
    check("SUM", Q, "unpaid: the three ages add up to the total", c.unpaid.jobs, sum(c.unpaid.buckets, (b) => b.jobs));
    check("SUM", Q, "unpaid: the three amounts add up", c.unpaid.amount.amount, round2(sum(c.unpaid.buckets, (b) => b.amount.amount)), { tolerance: 0.02 });
    check("SUM", Q, "how customers paid adds up to 100%", c.payment_methods.length ? round2(sum(c.payment_methods, (m) => m.share)) : 100, 100, { tolerance: 0.31 });
    check("SUM", Q, "audited + not audited = jobs", c.audit.audited + c.audit.not_audited, c.jobs);
    check("SUM", Q, "against last month = change in revenue", c.changes.revenue ?? 0, c.previous.revenue.amount ? Math.round(((c.revenue.amount - c.previous.revenue.amount) / c.previous.revenue.amount) * 1000) / 10 : 0, { tolerance: 0.051 });
    const last = trend.countries.find((x) => x.code === c.code).points.at(-1);
    check("AGREE", Q, "revenue = the trend chart's last bar", last.revenue.amount, c.revenue.amount, { tolerance: 0.011 });
    check("AGREE", Q, "jobs = the trend chart's last bar", last.jobs, c.jobs);
    if (cash.countries) {
      const k = cash.countries.find((x) => x.code === c.code);
      check("AGREE", Q, "cash with technicians = the cash-to-chase list's total", k.with_technicians.amount, c.cash.with_technicians.amount, { tolerance: 0.02 });
      check("AGREE", Q, "technicians holding cash = the list's count", k.technicians_holding, c.cash.technicians_holding);
      check("AGREE", Q, "technicians overdue = the list's overdue rows", k.technicians.filter((x) => x.overdue).length, c.cash.overdue_technicians);
      check("SUM", Q, "the cash list's rows add up to its total", round2(sum(k.technicians, (x) => x.cash.amount)), k.with_technicians.amount, { tolerance: 0.02 });
    }
    if (c.tax) check("SUM", Q, "tax + revenue before tax = revenue", round2(c.tax.within_revenue.amount + c.tax.revenue_before_tax.amount), c.revenue.amount, { tolerance: 0.02 });
    if (c.head_office_fee) check("SUM", Q, "head-office fee = revenue x percent", c.head_office_fee.due.amount, round2((c.revenue.amount * c.head_office_fee.percent) / 100), { tolerance: 0.011 });
  }
  if (financials.budget?.revenue) check("AGREE", P, "budget's actual revenue = the group's revenue", financials.budget.revenue.actual, t.revenue_usd, { tolerance: 0.011 });
}

// ------------------------------------------------------------ Map and live
{
  const P = "Live map";
  check("SUM", P, "group online = sum of countries", live.total.online, sum(live.countries, (c) => c.counts.online));
  check("SUM", P, "group on a job = sum", live.total.on_job, sum(live.countries, (c) => c.counts.on_job));
  check("SUM", P, "group jobs under way = sum", live.total.jobs_under_way, sum(live.countries, (c) => c.counts.jobs_under_way));
  for (const c of live.countries) {
    const Q = `${P}, ${c.name}`;
    check("SUM", Q, "markers drawn are not more than technicians counted", c.technicians.length <= c.counts.online + c.counts.on_job, true);
    check("SUM", Q, "SOS markers = SOS waiting", c.sos.length, c.counts.sos_waiting, { note: "an SOS with no position would not be drawn" });
    if (stale.countries) {
      const s = stale.countries.find((x) => x.code === c.code);
      check("AGREE", Q, "jobs left under way are not more than jobs under way", s.jobs <= c.counts.jobs_under_way, true, { note: `${s.jobs} stale of ${c.counts.jobs_under_way} under way` });
      check("SUM", Q, "stale jobs: ages add up", sum(s.by_age, (b) => b.jobs), s.jobs);
      check("SUM", Q, "stale jobs: states add up", sum(s.by_status, (b) => b.jobs), s.jobs);
    }
  }
}

// ------------------------------------------------- League, shift cover, prices
for (const c of overview.countries) {
  if (league.rows) {
    const mine = league.rows.filter((r) => r.country === c.code);
    check("AGREE", `Technician league, ${c.name}`, "completed by listed technicians is not more than the country's completed", sum(mine, (r) => r.completed) <= c.completed, true, { note: `${sum(mine, (r) => r.completed)} of ${c.completed}; the rest had no technician recorded` });
    check("SUM", `Technician league, ${c.name}`, "nobody completed more than they were given", mine.every((r) => r.completed + r.cancelled <= r.given), true);
  }
  if (shift.countries) {
    const s = shift.countries.find((x) => x.code === c.code);
    check("AGREE", `Shift cover, ${c.name}`, "the grid's jobs add up to the country's jobs", sum(s.jobs.flat(), (n) => n), c.jobs);
    const busy = operations.countries.find((x) => x.code === c.code).busy_hours.matrix;
    check("AGREE", `Shift cover, ${c.name}`, "same grid as Busy hours", JSON.stringify(s.jobs), JSON.stringify(busy), { note: "compared cell by cell" });
  }
  if (prices.services) {
    const sold = sum(prices.services, (s) => s.cells[c.code]?.jobs || 0);
    check("AGREE", `Prices, ${c.name}`, "priced jobs are not more than completed jobs", sold <= c.completed, true, { note: `${sold} priced of ${c.completed} completed` });
    for (const s of prices.services) {
      const cell = s.cells[c.code];
      if (cell) check("SUM", `Prices, ${c.name}`, `${s.service}: average is between lowest and highest`, cell.average.amount >= cell.low.amount - 0.01 && cell.average.amount <= cell.high.amount + 0.01, true);
    }
  }
}
if (league.rows) check("SUM", "Technician league", "group completed = sum of rows", league.total.completed, sum(league.rows, (r) => r.completed), { note: league.technicians > league.rows.length ? "more technicians than rows listed" : "" });

// ------------------------------------------------------------------ Alerts
{
  const P = "Alerts";
  check("SUM", P, "the three counts add up to the list", (alerts.counts.urgent || 0) + (alerts.counts.warning || 0) + (alerts.counts.note || 0), alerts.alerts.length);
  for (const a of alerts.alerts) {
    const f = financials.countries.find((c) => c.code === a.country);
    if (a.kind === "unpaid" && f) {
      const old = f.unpaid.buckets.find((b) => b.key === "older");
      check("AGREE", `${P}, ${a.country_name}`, "unpaid over 30 days = Financials' 'Over 30 days'", Number(a.title.match(/^(\d+)/)?.[1]), old.jobs, { note: a.title });
    }
    if (a.kind === "cash_not_settled" && f) check("AGREE", `${P}, ${a.country_name}`, "technicians not settled = Financials' count", Number(a.title.match(/^(\d+)/)?.[1]), f.cash.overdue_technicians, { note: a.title });
    if (a.kind === "sos_waiting") {
      const l = live.countries.find((c) => c.code === a.country);
      check("AGREE", `${P}, ${a.country_name}`, "SOS waiting = the live map's", Number(a.title.match(/^(\d+)/)?.[1]), l.counts.sos_waiting, { note: "may differ by one if an SOS was taken between the two questions" });
    }
  }
}

// ------------------------------------------- People, sensitive, marketing sums
if (access.counts) {
  const everyone = [...access.head_office, ...access.countries.flatMap((c) => c.people)];
  check("SUM", "People", "'can sign in' = accounts switched on", access.counts.active, everyone.filter((p) => p.active).length);
  check("SUM", "People", "accounts in all = rows listed", access.counts.people, everyone.length);
}
if (sensitive.counts) check("SUM", "Activity, sensitive actions", "the four kinds add up to everything", sensitive.counts.money + sensitive.counts.jobs + sensitive.counts.access + sensitive.counts.settings, sensitive.counts.all);
if (marketing.total) {
  check("SUM", "Marketing", "group leads = sum of countries", marketing.total.leads, sum(marketing.countries, (c) => c.leads));
  for (const c of marketing.countries) check("SUM", `Marketing, ${c.name}`, "sources are not more than leads", sum(c.sources, (s) => s.leads) <= c.leads, true);
}

// ---------------------------------- Against the country admin's own counts (Qatar)
{
  const [stats, dash] = await Promise.all([get("jobs/stats"), get("dashboard/summary")]);
  const qaLive = live.countries.find((c) => c.code === "QA");
  const qaToday = todayView.countries.find((c) => c.code === "QA");
  const qaMoney = financials.countries.find((c) => c.code === "QA");
  const P = "Qatar against its own admin";
  const j = stats.jobs;
  check("ADMIN", P, "jobs under way = the admin's assigned + accepted + on the way + arrived + in progress + on hold", qaLive.counts.jobs_under_way, j.assigned + j.accepted + j.enRoute + j.arrived + j.inProgress + j.onHold, { tolerance: 2, note: "jobs move while the two are asked; 2 apart is allowed" });
  check("ADMIN", P, "jobs made today = the admin's 'created today'", qaToday.jobs, j.createdToday, { tolerance: 2 });
  check("ADMIN", P, "technicians online (free + on a job) = the admin dashboard's", qaLive.counts.online + qaLive.counts.on_job, dash.technicians.online + dash.technicians.onJob, { tolerance: 1, note: "the dashboard is refreshed every 30 seconds" });
  check("ADMIN", P, "technicians on a job = the admin dashboard's", qaLive.counts.on_job, dash.technicians.onJob, { tolerance: 1 });
  check("ADMIN", P, "SOS waiting = the admin dashboard's pending", qaLive.counts.sos_waiting, dash.sos.pending + (dash.sos.inCall || 0), { tolerance: 1, note: "head office counts pending and in call" });
  check("ADMIN", P, "finished and unpaid jobs are not more than the admin's 'unpaid'", qaMoney.unpaid.jobs <= j.unpaid, true, { note: `head office ${qaMoney.unpaid.jobs} (finished, with a price, not paid); the admin ${j.unpaid} (not paid, in any state)` });
}

// ---------------------------------------------------------------- Report
const failed = results.filter((r) => r.ok === false);
const passed = results.filter((r) => r.ok === true);
fs.writeFileSync(process.argv[2], JSON.stringify({ at: new Date().toISOString(), period: overview.period, month, passed: passed.length, failed: failed.length, results }, null, 1));
console.log(`checks: ${passed.length} agree, ${failed.length} do not, of ${passed.length + failed.length}`);
const by = (kind) => `${results.filter((r) => r.kind === kind && r.ok).length}/${results.filter((r) => r.kind === kind && r.ok !== null).length}`;
console.log(`SUM ${by("SUM")}  AGREE ${by("AGREE")}  ADMIN ${by("ADMIN")}`);
for (const r of failed) console.log(`FAIL [${r.kind}] ${r.page}: ${r.what} -> shown ${JSON.stringify(r.actual)} , expected ${JSON.stringify(r.expected)}${r.note ? `  (${r.note})` : ""}`);
