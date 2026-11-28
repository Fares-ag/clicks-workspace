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

  // Overview
  {
    const [data, alerts] = await Promise.all([get("super/insights/overview"), get("super/insights/alerts")]);
    const t = await tiles();
    const several = data.countries.length > 1;
    same("Overview", "Revenue tile", t[several ? "Revenue, all countries" : "Revenue"], data.total.revenue_usd, { slack: 600 });
    same("Overview", "Jobs tile", t.Jobs, data.total.jobs, { slack: 2 });
    same("Overview", "Completed tile", t.Completed, data.total.completed, { slack: 2 });
    same("Overview", "Cancelled tile", t.Cancelled, data.total.cancel_rate, { slack: 0.2 });
    same("Overview", "New customers tile", t["New customers"], data.total.new_customers, { slack: 1 });
    same("Overview", "Needs attention tile", t["Needs attention"], alerts.counts.total ?? alerts.alerts.length, { slack: 1 });
    same("Overview", "Cancelled tile, jobs underneath", await sub("Cancelled"), data.total.cancelled, { slack: 2 });
    const rows = await page.$$eval(".super-card table.super-table tbody tr", (trs) => trs.map((tr) => [...tr.children].map((td) => td.innerText.trim().split("\n")[0])));
    for (const c of data.countries) {
      const row = rows.find((r) => r[0].startsWith(c.name));
      if (!row) { results.push({ ok: false, page: "Overview", what: `${c.name} row is in the table`, shown: "missing", data: c.name }); continue; }
      same("Overview", `${c.name} row, revenue`, row[1], c.revenue.amount, { slack: 2200 });
      same("Overview", `${c.name} row, jobs`, row[2], c.jobs, { slack: 2 });
      same("Overview", `${c.name} row, completed`, row[3], c.completed, { slack: 2 });
    }
  }

  // Financials
  {
    await open("/financials", ".super-tiles");
    const month = new Date().toISOString().slice(0, 7);
    const data = await get(`super/insights/financials?month=${month}`);
    const t = await tiles();
    const several = data.countries.length > 1;
    same("Financials", "Revenue tile", t[several ? "Revenue, all countries" : "Revenue"], data.total.revenue_usd, { slack: 600 });
    same("Financials", "Gross profit tile", t["Gross profit"], data.total.gross_profit_usd, { slack: 600 });
    same("Financials", "Profit after running costs tile", t["Profit after running costs"], data.total.profit_usd, { slack: 600 });
    same("Financials", "Completed jobs tile", t["Completed jobs"], data.total.jobs, { slack: 2 });
    same("Financials", "Finished and unpaid tile", t["Finished and unpaid"], data.total.unpaid_usd, { slack: 300 });
    same("Financials", "Cash not yet banked tile", t["Cash not yet banked"], data.total.cash_with_technicians_usd + data.total.cash_in_boxes_usd, { slack: 300 });
    const rows = await page.$$eval("section:has(h2) table.super-table tbody tr", (trs) => trs.map((tr) => [...tr.children].map((td) => td.innerText.trim().split("\n")[0])));
    const qa = data.countries.find((c) => c.code === "QA");
    const row = rows.find((r) => r[0].startsWith("Qatar") && r.length >= 9);
    if (row) {
      same("Financials", "Qatar, profit and loss: jobs", row[1], qa.jobs, { slack: 2 });
      same("Financials", "Qatar, profit and loss: revenue", row[2], qa.revenue.amount, { slack: 2200 });
      same("Financials", "Qatar, profit and loss: job costs", row[3], qa.cost.amount, { slack: 2200 });
      same("Financials", "Qatar, profit and loss: gross profit", row[4], qa.gross_profit.amount, { slack: 2200 });
      same("Financials", "Qatar, profit and loss: margin", row[5], qa.margin, { slack: 0.2 });
    } else results.push({ ok: false, page: "Financials", what: "Qatar row is in Profit and loss", shown: "missing", data: "Qatar" });
  }

  // Customers
  {
    await open("/customers", ".super-tiles");
    const data = await get("super/insights/customers");
    const t = await tiles();
    same("Customers", "Customers tile", t.Customers, data.total.customers, { slack: 1 });
    same("Customers", "Active in the period tile", t["Active in the period"], data.total.active, { slack: 2 });
    same("Customers", "Packages in force tile", t["Packages in force"], data.total.packages_active, { slack: 1 });
    same("Customers", "Leads tile", t.Leads, data.total.leads, { slack: 5 });
  }

  // Live map: the "Right now" panel
  {
    await open("/map", ".super-map-side, aside.super-card");
    await page.waitForTimeout(6000);
    const data = await get("super/insights/map/live");
    const qa = data.countries.find((c) => c.code === "QA");
    const list = await page.$$eval("aside.super-card li", (lis) => {
      const li = lis.find((el) => el.querySelector("strong")?.textContent.trim() === "Qatar");
      return li ? [...li.querySelectorAll("dl > *")].map((el) => el.textContent.trim()) : [];
    });
    const value = (label) => list[list.indexOf(label) + 1];
    same("Map, right now", "Qatar: online and free", value("Online and free"), qa.counts.online, { slack: 1 });
    same("Map, right now", "Qatar: on a job", value("On a job"), qa.counts.on_job, { slack: 1 });
    same("Map, right now", "Qatar: SOS waiting", value("SOS waiting"), qa.counts.sos_waiting, { slack: 1 });
    same("Map, right now", "Qatar: jobs under way", value("Jobs under way"), qa.counts.jobs_under_way, { slack: 2 });
  }

  // People
  {
    await open("/people", ".super-tiles");
    const data = await get("super/access");
    const t = await tiles();
    same("People", "Can sign in tile", t["Can sign in"], data.counts.active);
    same("People", "Set-up accounts still on tile", t["Set-up accounts still on"], data.counts.seed_accounts);
    const rows = await page.$$eval("table.super-table tbody tr", (trs) => trs.length);
    same("People", "one row per account", String(rows), data.counts.people);
  }

  // Alerts
  {
    await open("/alerts", ".super-page");
    const data = await get("super/insights/alerts");
    const t = await tiles();
    same("Alerts", "Urgent tile", t.Urgent, data.counts.urgent, { slack: 1 });
    same("Alerts", "Look at this tile", t["Look at this"], data.counts.warning, { slack: 1 });
    same("Alerts", "For information tile", t["For information"], data.counts.note, { slack: 1 });
    same("Alerts", "one line per alert", String(await page.$$eval(".super-alert", (els) => els.length)), data.alerts.length, { slack: 1 });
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
