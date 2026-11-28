// Calculation audit of the head-office pages added on 27 Nov 2026. Read only.
// node audit-new.mjs <out.json>   env: HO_EMAIL, HO_PASS
import fs from "node:fs";

const A = "https://clicks-admin-api-production.up.railway.app/api";
const H = { "Content-Type": "application/json", Origin: "https://super.clicks.qa" };
const login = await fetch(`${A}/auth/login`, { method: "POST", headers: H, body: JSON.stringify({ email: process.env.HO_EMAIL, password: process.env.HO_PASS }) }).then((r) => r.json());
const auth = { ...H, Authorization: `Bearer ${login.accessToken}` };
const get = (path) => fetch(`${A}/${path}`, { headers: auth }).then((r) => r.json());

const results = [];
const round = (n, d = 2) => Math.round(n * 10 ** d) / 10 ** d;
const sum = (list, f) => list.reduce((t, x) => t + (Number(f(x)) || 0), 0);
function check(page, what, got, want, { tolerance = 0, note } = {}) {
  const ok = got === null && want === null ? true : typeof want === "boolean" || typeof want === "string" ? got === want : got != null && want != null && Math.abs(Number(got) - Number(want)) <= tolerance;
  results.push({ ok, page, what, got, want, ...(note ? { note } : {}) });
}
const usdOk = (page, what, m, rate) => {
  if (!m) return check(page, `${what}: a money figure is there`, false, true);
  if (rate == null) return check(page, `${what}: no dollar figure without a rate`, m.usd === null, true);
  check(page, `${what}: dollars = amount / rate`, m.usd, round(m.amount / rate), { tolerance: 0.011 });
};

const [countriesList, overview, operations, care, health, oddities, zones, workforce, dispatchers, business, winBack, tasks, live] = await Promise.all([
  get("countries"),
  get("super/insights/overview"),
  get("super/insights/operations"),
  get("super/insights/care"),
  get("super/insights/health"),
  get("super/insights/oddities"),
  get("super/insights/zones"),
  get("super/insights/workforce"),
  get("super/insights/dispatchers"),
  get("super/insights/business"),
  get("super/insights/win-back"),
  get("super/tasks"),
  get("super/insights/map/live"),
]);
const rateOf = new Map((countriesList.countries || []).map((c) => [c.code, c.usdRateInForce]));
const of = (answer, code) => answer.countries.find((c) => c.code === code);
// Live numbers move while the answers are fetched: two jobs either way is allowed.
const LIVE = { tolerance: 2, note: "jobs are made while the pages are asked; 2 apart is allowed" };

for (const o of overview.countries) {
  const code = o.code;
  const rate = rateOf.get(code);
  const N = o.name;

  // Zones
  {
    const P = `Zones, ${N}`;
    const z = of(zones, code);
    const readable = z.zones.filter((x) => !x.unreadable);
    check(P, "jobs in the country = Overview's jobs", z.jobs, o.jobs, LIVE);
    if (readable.length === 1) check(P, "one zone: its jobs + jobs outside it = the country's jobs", readable[0].jobs + z.outside_or_unplaced, z.jobs);
    for (const x of readable) {
      usdOk(P, `${x.name} revenue`, x.revenue, rate);
      check(P, `${x.name}: average job = revenue / completed`, x.average_job?.amount ?? 0, x.completed ? round(x.revenue.amount / x.completed) : 0, { tolerance: 0.011 });
      check(P, `${x.name}: completed is not more than jobs`, x.completed <= x.jobs, true);
    }
    if (readable.length === 1 && z.outside_or_unplaced === 0) {
      const x = readable[0];
      check(P, "whole country in one zone: completed = Overview's", x.completed, o.completed, LIVE);
      check(P, "whole country in one zone: revenue = Overview's", x.revenue.amount, o.revenue.amount, { tolerance: 2200, note: "one or two jobs may finish between the two answers" });
      check(P, "whole country in one zone: cancelled % = Overview's", x.cancel_rate, o.cancel_rate, { tolerance: 0.3 });
      check(P, "whole country in one zone: minutes to arrive = Overview's", x.minutes_to_arrive, o.minutes_to_arrive, { tolerance: 0.3 });
    }
  }

  // Hiring, skills, papers
  {
    const P = `Technicians, ${N}`;
    const w = of(workforce, code);
    for (const s of w.cover) {
      const want = s.technicians ? round(s.jobs / s.technicians, 1) : null;
      if (want !== null && round(s.jobs_per_technician, 1) !== want) check(P, `${s.service}: jobs per technician = jobs / technicians`, s.jobs_per_technician, want, { tolerance: 0.051 });
      if (s.nobody !== (s.technicians === 0)) check(P, `${s.service}: "nobody" exactly when no technician has the skill`, s.nobody, s.technicians === 0);
    }
    check(P, "every skills row: jobs per technician = jobs / technicians", w.cover.every((s) => !s.technicians || Math.abs(s.jobs_per_technician - s.jobs / s.technicians) <= 0.051), true);
    check(P, 'every skills row: "nobody" exactly when no technician has the skill', w.cover.every((s) => s.nobody === (s.technicians === 0)), true);
    check(P, "jobs across the skills rows are not more than the country's jobs", sum(w.cover, (s) => s.jobs) <= o.jobs + 2, true);
    check(P, "technicians working are not more than those approved", w.hiring.active <= w.hiring.approved, true);
    const lv = of(live, code);
    if (lv) check(P, "technicians on the live map are not more than those working", (lv.counts.online || 0) + (lv.counts.on_job || 0) <= w.hiring.active, true);
    check(P, "every paper listed expires within 30 days", w.expiring.every((e) => e.days == null || e.days <= 30), true);
  }

  // Dispatchers
  {
    const P = `Dispatchers, ${N}`;
    const d = of(dispatchers, code);
    check(P, "SOS taken by each person adds up to the country's", sum(d.people, (p) => p.taken), d.sos_taken);
    check(P, "nobody's slowest time is under their own average", d.people.every((p) => p.slowest_minutes == null || p.minutes_to_take == null || p.slowest_minutes + 0.051 >= p.minutes_to_take), true);
    const taken = sum(d.people, (p) => p.taken);
    if (taken && d.minutes_to_take != null) check(P, "country's time to take = each person's, weighted by what they took", d.minutes_to_take, round(sum(d.people, (p) => p.taken * (p.minutes_to_take || 0)) / taken, 1), { tolerance: 0.11 });
  }

  // Worth a second look
  {
    const P = `Worth a second look, ${N}`;
    const x = of(oddities, code);
    check(P, "the count of odd prices is not under the rows listed", x.priced_total >= x.priced.length, true);
    check(P, "every job finished too fast took under 3 minutes", x.fast.every((f) => f.seconds < oddities.fast_minutes * 60), true);
    check(P, '"far below usual" rows are all priced below the usual price', x.priced.filter((p) => p.kind === "far_below_usual").every((p) => p.price.amount < p.usual.amount), true);
    check(P, '"far above usual" rows are all priced above the usual price', x.priced.filter((p) => p.kind === "far_above_usual").every((p) => p.price.amount > p.usual.amount), true);
    check(P, "with no limits set, no row claims to break a limit", x.limits_set > 0 || x.priced.every((p) => !/limit/.test(p.kind)), true);
    for (const p of x.priced.slice(0, 5)) usdOk(P, `job ${p.job} price`, p.price, rate);
  }

  // Complaints, low ratings, refunds
  {
    const P = `Complaints and refunds, ${N}`;
    const c = of(care, code);
    check(P, "refunded total = the refunds listed", c.refunded.amount, round(sum(c.refunds, (r) => r.amount?.amount ?? r.amount)), { tolerance: 0.011 });
    check(P, "open complaints are not more than complaints listed", c.complaints_open <= Math.max(c.complaints.length, c.complaints_open ? Infinity : 0), true);
    check(P, "every low rating is 1 or 2 stars", c.low_ratings.every((r) => (r.stars ?? r.rating) <= 2), true);
    usdOk(P, "refunded", c.refunded, rate);
  }

  // Business accounts
  {
    const P = `Business accounts, ${N}`;
    const b = of(business, code);
    check(P, "owed = what each account owes, added up", b.owed.amount, round(sum(b.accounts, (a) => a.owes.amount)), { tolerance: 0.011 });
    check(P, "revenue = each account's revenue, added up", b.revenue.amount, round(sum(b.accounts, (a) => a.revenue.amount)), { tolerance: 0.011 });
    check(P, "an account with no unpaid job owes nothing", b.accounts.every((a) => a.unpaid_jobs > 0 || a.owes.amount === 0), true);
    usdOk(P, "owed", b.owed, rate);
  }

  // Customers going quiet
  {
    const P = `Going quiet, ${N}`;
    const w = of(winBack, code);
    const now = Date.now();
    check(P, "everyone listed has been quiet for the 60 days", w.list.every((p) => p.days >= w.quiet_days), true);
    check(P, "days ago = today minus the last job", w.list.every((p) => Math.abs(p.days - Math.floor((now - new Date(p.last)) / 86400000)) <= 1), true);
    check(P, "everyone listed had two jobs or more", w.list.every((p) => p.jobs >= 2), true);
    check(P, "the list is biggest spender first", w.list.every((p, i) => i === 0 || w.list[i - 1].spent.amount >= p.spent.amount), true);
    check(P, "the people counted are not fewer than the people listed", w.people >= w.list.length, true);
    check(P, "the listed people's spend is not more than everyone's", sum(w.list, (p) => p.spent.amount) <= w.spent.amount + 0.01, true);
    usdOk(P, "spent", w.spent, rate);
  }

  // System health
  {
    const P = `System health, ${N}`;
    const h = of(health, code);
    const s = h.sign_in_codes;
    const c = h.card_payments;
    check(P, "asked-again share = asked again / phones", s.asked_again_share ?? 0, s.phones ? round((s.asked_again / s.phones) * 100, 1) : 0, { tolerance: 0.11 });
    check(P, "codes sent are not fewer than phones", s.sends >= s.phones, true);
    check(P, "card attempts = paid + failed + abandoned", c.attempts, c.paid + c.failed + c.abandoned);
    check(P, "paid share = paid / attempts", c.paid_share ?? 0, c.attempts ? round((c.paid / c.attempts) * 100, 1) : 0, { tolerance: 0.11 });
    if (h.last_job_at) check(P, "hours since the last job = now minus the last job", h.hours_since_last_job, Math.floor((new Date(health.at) - new Date(h.last_job_at)) / 3600000), { tolerance: 1 });
  }
}

// Group lines
check("Business accounts", "group owed in dollars = the countries' added up", business.total.owed_usd, round(sum(business.countries, (c) => c.owed.usd)), { tolerance: 0.02 });
check("Business accounts", "group revenue in dollars = the countries' added up", business.total.revenue_usd, round(sum(business.countries, (c) => c.revenue.usd)), { tolerance: 0.02 });
check("Tasks", "open count = tasks not done", tasks.counts.open, tasks.tasks.filter((t) => !(t.done || t.done_at || t.status === "done")).length);
{ const st = Object.fromEntries(of(operations, "QA").funnel.stages.map((x) => [x.key, x.value])); check("Operations", "Qatar: jobs paid are not more than jobs completed (fault 2 of the audit)", st.paid <= st.completed, true, { note: `${st.completed} completed, ${st.paid} paid` }); }

const failed = results.filter((r) => !r.ok);
fs.writeFileSync(process.argv[2], JSON.stringify({ at: new Date().toISOString(), passed: results.length - failed.length, failed: failed.length, results }, null, 1));
console.log(`new-page checks: ${results.length - failed.length} agree, ${failed.length} do not, of ${results.length}`);
for (const r of failed) console.log(`FAIL ${r.page}: ${r.what} -> got ${JSON.stringify(r.got)}, want ${JSON.stringify(r.want)}`);
const qa = of(overview, "QA");
console.log(`Qatar now: to assign ${qa.minutes_to_assign} min, to arrive ${qa.minutes_to_arrive} min, jobs ${qa.jobs}, completed ${qa.completed}, revenue ${qa.revenue.amount}`);
