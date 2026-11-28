// Browser controller for the dispatcher QA: keeps Chrome pages open (one per staff member) and
// runs snippets sent to it, so a tester can walk the site step by step while the control server
// (:5194) plays the technicians and customers.
//   node browser.mjs           -> http://127.0.0.1:5193
//   POST /run?p=disp1  body = async JS using `page`, `pages`, `shot(name)`, `ctl(path)`, `sleep(ms)`
//   GET  /issues?p=disp1      console errors, page errors and failed API calls since the last read
import { createRequire } from "node:module";
import fs from "node:fs";
import http from "node:http";

const require = createRequire("C:/Users/TS/Downloads/clicks-workspace/clicks-customer-demo-video/package.json");
const { chromium } = require("playwright-core");
const SITE = "http://127.0.0.1:5195";
const DIR = "C:/Users/TS/Downloads/clicks-workspace/docs/investigations/dispatcher-qa-2026-11-28/shots";
fs.mkdirSync(DIR, { recursive: true });
const ACCOUNTS = { disp1: "dispatch@local.test", disp2: "dispatch2@local.test", super: "admin@local.test", agent: "agent@local.test" };

const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--autoplay-policy=no-user-gesture-required"] });
const pages = {};
const issues = {};
const sounds = {};

async function openFor(who) {
  if (pages[who]) return pages[who];
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, timezoneId: "Asia/Qatar", locale: "en-GB" });
  await context.grantPermissions(["notifications"], { origin: SITE });
  // Google Maps without a key: drop key= so the map loads in its development mode.
  await context.route(/maps\.googleapis\.com/, (route) => {
    const u = new URL(route.request().url());
    u.searchParams.delete("key");
    return route.continue({ url: u.toString() });
  });
  const page = await context.newPage();
  issues[who] = [];
  sounds[who] = [];
  page.on("dialog", async (d) => {
    issues[who].push({ t: new Date().toISOString(), kind: `dialog.${d.type()}`, text: d.message().slice(0, 300) });
    if (d.type() === "confirm" && globalThis.__confirmAnswer === false) await d.dismiss(); else await d.accept();
  });
  page.on("pageerror", (e) => issues[who].push({ t: new Date().toISOString(), kind: "pageerror", text: String(e).slice(0, 300) }));
  page.on("console", (m) => {
    const text = m.text();
    if (text.startsWith("[qa-sound]")) return sounds[who].push({ t: new Date().toISOString(), text });
    if (m.type() === "error" || m.type() === "warning") issues[who].push({ t: new Date().toISOString(), kind: `console.${m.type()}`, text: text.slice(0, 300) });
  });
  page.on("response", async (r) => {
    const url = r.url();
    if (!url.includes(":5199/") && !url.includes(":5198/")) return;
    if (r.status() >= 400) {
      let body = "";
      try { body = (await r.text()).slice(0, 200); } catch (_) {}
      issues[who].push({ t: new Date().toISOString(), kind: `http ${r.status()}`, text: `${r.request().method()} ${url.replace(/^https?:\/\/[^/]+/, "")} ${body}` });
    }
  });
  page.on("requestfailed", (r) => {
    const url = r.url();
    if (url.includes(":519")) issues[who].push({ t: new Date().toISOString(), kind: "requestfailed", text: `${r.method()} ${url} ${r.failure()?.errorText}` });
  });
  // Record sounds the page tries to play (audio elements and WebAudio).
  await page.addInitScript(() => {
    const origPlay = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () { console.log(`[qa-sound] play ${this.src || this.currentSrc || "(media)"} loop=${this.loop}`); return origPlay.call(this).catch(() => {}); };
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) {
      const origOsc = AC.prototype.createOscillator;
      AC.prototype.createOscillator = function () { console.log("[qa-sound] oscillator"); return origOsc.call(this); };
    }
    const N = window.Notification;
    if (N) window.Notification = class extends N { constructor(title, opts) { console.log(`[qa-sound] notification ${title} | ${opts?.body || ""}`); super(title, opts); } };
  });
  pages[who] = page;
  if (ACCOUNTS[who]) {
    await page.goto(`${SITE}/login`, { waitUntil: "domcontentloaded" });
    await page.fill('input[type="email"]', ACCOUNTS[who]);
    await page.fill('input[type="password"]', "Sanad@2026");
    await page.click('button[type="submit"]');
    await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 30000 }).catch(() => {});
    await page.waitForTimeout(1500);
  }
  return page;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ctl = async (p) => { const r = await fetch(`http://127.0.0.1:5194${p}`); return r.json(); };
const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;

http.createServer(async (req, res) => {
  const u = new URL(req.url, "http://x");
  const who = u.searchParams.get("p") || "disp1";
  const send = (o, s = 200) => { res.statusCode = s; res.setHeader("content-type", "application/json"); res.end(JSON.stringify(o, null, 1)); };
  let body = "";
  for await (const c of req) body += c;
  try {
    if (u.pathname === "/issues") {
      const out = issues[who] || [];
      issues[who] = [];
      return send(out);
    }
    if (u.pathname === "/sounds") { const out = sounds[who] || []; sounds[who] = []; return send(out); }
    if (u.pathname === "/confirm") { globalThis.__confirmAnswer = u.searchParams.get("v") !== "no"; return send({ confirm: globalThis.__confirmAnswer }); }
    if (u.pathname === "/close") { if (pages[who]) { await pages[who].context().close(); delete pages[who]; } return send({ closed: who }); }
    if (u.pathname === "/run") {
      const page = await openFor(who);
      const shot = async (name, opts = {}) => { const f = `${DIR}/${name}.png`; await page.screenshot({ path: f, fullPage: !!opts.full }); return f; };
      const fn = new AsyncFunction("page", "pages", "shot", "ctl", "sleep", "openFor", body);
      const result = await Promise.race([fn(page, pages, shot, ctl, sleep, openFor), sleep(Number(u.searchParams.get("timeout") || 90000)).then(() => ({ timeout: true }))]);
      return send({ ok: true, result: result === undefined ? null : result });
    }
    send({ error: "no such route" }, 404);
  } catch (e) {
    send({ ok: false, error: String(e.message || e).slice(0, 1500) }, 500);
  }
}).listen(5193, () => console.log("BROWSER_READY http://127.0.0.1:5193"));
