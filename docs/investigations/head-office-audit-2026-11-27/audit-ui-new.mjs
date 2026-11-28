// Screen audit: opens head office on the live site and compares the numbers on
// the screen with the data the server gives. Looks only; every change request
// is blocked. node audit-ui.mjs <out.json>   env: HO_EMAIL, HO_PASS
import { createRequire } from "node:module";
import fs from "node:fs";

const require = createRequire("C:/Users/TS/Downloads/clicks-workspace/clicks-customer-demo-video/package.json");
const { chromium } = require("playwright-core");

const A = "https://clicks-admin-api-production.up.railway.app/api";
const BASE = "https://super.clicks.qa";
const H = { "Content-Type": "application/json", Origin: BASE };
const login = await fetch(`${A}/auth/login`, { method: "POST", headers: H, body: JSON.stringify({ email: process.env.HO_EMAIL, password: process.env.HO_PASS }) }).then((r) => r.json());
const auth = { ...H, Authorization: `Bearer ${login.accessToken}` };
const get = (path) => fetch(`${A}/${path}`, { headers: auth }).then((r) => r.json());
const hardStop = setTimeout(() => { console.log("HARD STOP"); process.exit(2); }, 420000);

const results = [];
const numberIn = (text) => {
  const m = String(text || "").replace(/,/g, "").match(/-?\d+(\.\d+)?/);
  return m ? Number(m[0]) : null;
};
// Live numbers move while the page is read: one job either way is allowed.
function same(page, what, shown, data, { slack = 0 } = {}) {
  const a = numberIn(shown);
  const ok = a !== null && data !== null && data !== undefined && Math.abs(a - Number(data)) <= slack + Math.abs(Number(data)) * 0.0006;
  results.push({ ok, page, what, shown: String(shown).trim(), data });
}

const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--host-resolver-rules=MAP super.clicks.qa 64.29.17.65"] });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await context.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
page.on("console", (m) => { if (m.type() === "error" && !/socket|WebSocket/i.test(m.text())) errors.push(m.text().slice(0, 200)); });
await page.route("**/api/**", (route) => {
  const request = route.request();
  if (!["GET", "OPTIONS"].includes(request.method()) && !/\/auth\/(login|refresh-token)$/.test(new URL(request.url()).pathname)) return route.abort();
  return route.continue();
});
const tiles = async () =>
  Object.fromEntries(
    await page.$$eval(".super-tile", (els) => els.map((el) => [el.querySelector(".super-tile-label")?.textContent.trim(), el.querySelector(".super-tile-value")?.textContent.trim()]))
  );
const sub = async (label) => page.$$eval(".super-tile", (els, l) => els.find((el) => el.querySelector(".super-tile-label")?.textContent.trim() === l)?.querySelector(".super-tile-sub")?.textContent.trim() || "", label);
const open = async (route, wait) => {
  await page.goto(`${BASE}${route}`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector(wait, { timeout: 40000 });
  await page.waitForTimeout(2500);
};

try {
  await page.goto(`${BASE}/login`, { waitUntil: "domcontentloaded" });
  await page.fill('input[type="email"]', process.env.HO_EMAIL);
  await page.fill('input[type="password"]', process.env.HO_PASS);
  await page.click('button[type="submit"]');
  await page.waitForSelector(".super-tiles", { timeout: 40000 });
  await page.waitForTimeout(2500);

  const card = async (title) => page.$$eval("section.super-card", (els, t) => els.find((el) => el.querySelector("h2")?.textContent.trim() === t)?.innerText || "", title);
  const has = (pg, what, text, n) => { const want = Number(n).toLocaleString("en-US", { maximumFractionDigits: 2 }); results.push({ ok: !!text && text.includes(want), page: pg, what, shown: text ? (text.includes(want) ? want : "not found: " + want) : "card missing", data: n }); };
  const shown = (pg, what, text) => results.push({ ok: !!text, page: pg, what, shown: text ? "shown" : "missing", data: "" });

  {
    await open("/operations", "section.super-card");
    await page.waitForTimeout(5000);
    const [zones, disp, work] = await Promise.all([get("super/insights/zones"), get("super/insights/dispatchers"), get("super/insights/workforce")]);
    const z = zones.countries.find((c) => c.code === "QA").zones[0];
    const text = await card("Zone by zone");
    has("Operations", "Zone by zone: Qatar zone's completed jobs", text, z.completed);
    has("Operations", "Zone by zone: Qatar zone's revenue", text, Math.round(z.revenue.amount));
    results.push({ ok: text.includes(z.name), page: "Operations", what: "Zone by zone: the zone is named", shown: z.name, data: z.name });
    shown("Operations", "Worth a second look card", await card("Worth a second look"));
    const d = disp.countries.find((c) => c.code === "QA");
    const dt = await card("Dispatchers");
    results.push({ ok: d.people.every((p) => dt.includes(p.name)), page: "Operations", what: "Dispatchers: every person is listed", shown: d.people.map((p) => p.name).join(", "), data: d.people.length });
    const w = work.countries.find((c) => c.code === "QA");
    const wt = await card("Technicians: hiring, skills and papers");
    results.push({ ok: w.cover.slice(0, 5).every((r) => wt.includes(r.service)), page: "Operations", what: "Technicians: the busiest services are listed", shown: w.cover.slice(0, 5).map((r) => r.service).join(", "), data: w.cover.length });
  }
  {
    await open("/customers", "section.super-card");
    await page.waitForTimeout(5000);
    const [quiet, business] = await Promise.all([get("super/insights/win-back"), get("super/insights/business")]);
    const q = quiet.countries.find((c) => c.code === "QA");
    const text = await card("Customers going quiet");
    has("Customers", "Going quiet: people counted", text, q.people);
    has("Customers", "Going quiet: what they spent", text, q.spent.amount);
    results.push({ ok: text.includes(q.list[0].phone), page: "Customers", what: "Going quiet: the biggest spender is in the list", shown: "first row", data: q.list[0].spent.amount });
    const bt = await card("Business accounts");
    const b = business.countries.find((c) => c.code === "QA");
    results.push({ ok: b.accounts.every((a) => bt.includes(a.name)), page: "Customers", what: "Business accounts: every account is listed", shown: String(b.accounts.length), data: b.accounts.length });
    shown("Customers", "Complaints, low ratings and refunds card", await card("Complaints, low ratings and refunds"));
  }
  {
    await open("/financials", ".super-tiles");
    await page.waitForTimeout(3000);
    shown("Financials", "Last year, head-office fee and tax card", await card("Last year, head-office fee and tax"));
  }
  {
    await open("/health", ".super-tiles");
    const data = await get("super/insights/health");
    const t = await tiles();
    same("System health", "Messages that failed tile", t["Messages that failed"], data.server.messages_failed);
    same("System health", "Messages waiting over 10 minutes tile", t["Messages waiting over 10 minutes"], data.server.messages_waiting_long);
    results.push({ ok: t["Mail account"] === (data.server.mail_ready ? "Set up" : "Not set up"), page: "System health", what: "Mail account tile", shown: t["Mail account"], data: data.server.mail_ready });
    shown("System health", "Country by country card", await card("Country by country"));
  }
  {
    await open("/tasks", ".super-tiles");
    const data = await get("super/tasks");
    const t = await tiles();
    same("Tasks", "Open tile", t.Open, data.counts.open);
    same("Tasks", "Late tile", t.Late, data.counts.late);
  }
  {
    await open("/help", ".super-card");
    results.push({ ok: (await page.$$eval("section.super-card", (els) => els.length)) >= 4, page: "How it is counted", what: "the page shows its sections", shown: "sections", data: "" });
  }
  {
    await open("/country/QA", ".super-tiles");
    await page.waitForTimeout(3000);
    const data = await get("super/insights/overview");
    const o = data.countries.find((c) => c.code === "QA");
    const t = await tiles();
    same("Qatar's page", "Revenue tile", String(t["Revenue in the period"]).replace(/^[A-Z]{3}\s*/, ""), o.revenue.amount, { slack: 2200 });
    same("Qatar's page", "Jobs tile", t.Jobs, o.jobs, { slack: 2 });
    same("Qatar's page", "Completed tile", t.Completed, o.completed, { slack: 2 });
    same("Qatar's page", "Cancelled tile", t.Cancelled, o.cancel_rate, { slack: 0.2 });
    same("Qatar's page", "To arrive tile", t["To arrive"], o.minutes_to_arrive, { slack: 1 });
    shown("Qatar's page", "Scorecard card", await card("Scorecard"));
    shown("Qatar's page", "This month's money card", await card("This month's money"));
  }
} catch (e) {
  results.push({ ok: false, page: "walk", what: "the walk finished", shown: String(e.message || e).split("\n")[0].slice(0, 200), data: "" });
} finally {
  await browser.close();
  clearTimeout(hardStop);
}
const failed = results.filter((r) => !r.ok);
fs.writeFileSync(process.argv[2], JSON.stringify({ at: new Date().toISOString(), passed: results.length - failed.length, failed: failed.length, page_errors: [...new Set(errors)], results }, null, 1));
console.log(`screen checks: ${results.length - failed.length} match, ${failed.length} do not, of ${results.length}; page errors: ${new Set(errors).size}`);
for (const r of failed) console.log(`FAIL ${r.page}: ${r.what} -> on screen "${r.shown}", data ${JSON.stringify(r.data)}`);
for (const e of new Set(errors)) console.log("PAGE ERROR", e);
