// Captures the REAL admin Heat Map for the explainer film: signs in to the
// live admin site with the QA admin account and only looks. Saves the two
// pictures the film uses (legend and map only) into assets/dispatch.
//
//   node scripts/capture-heat-map.mjs        (run from the pitch folder)
//
// It is a sign-in to production: run it only with the owner's say-so.
//
// Read-only by construction: towards the API the browser may send GET requests
// and the one sign-in POST; every other write is refused before it leaves, and
// the live socket is never opened. The password is read from the QA script at
// run time and is never printed or written anywhere.
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";

const require = createRequire(import.meta.url);
const { chromium } = require(
  "C:/Users/TS/Downloads/clicks-workspace/clicks-customer-demo-video/node_modules/playwright-core",
);

const ADMIN = "https://admin.clicks.qa";
const out = path.resolve(process.argv[2] || "assets/dispatch");
fs.mkdirSync(out, { recursive: true });
// The part of the page the film shows: the colour legend and the map. The
// page's totals, the busiest-area list and the account name are left out.
const FILM = { x: 306, y: 250, width: 808, height: 636 };

const qa = fs.readFileSync(
  "C:/Users/TS/Downloads/clicks-workspace/clicks-api/scripts/qa-data-analysis-smoke.js",
  "utf8",
);
const EMAIL = process.env.ADMIN_EMAIL || "admin@clicks.local";
const PASSWORD =
  process.env.ADMIN_PASSWORD || (qa.match(/ADMIN_PASSWORD\s*=\s*process\.env\.ADMIN_PASSWORD\s*\|\|\s*"([^"]*)"/) || [])[1];
if (!PASSWORD) {
  console.log("No QA admin password found; stopping.");
  process.exit(1);
}

const STATIC = /(^|\.)admin\.clicks\.qa$|(^|\.)googleapis\.com$|(^|\.)gstatic\.com$|(^|\.)google\.com$|(^|\.)ggpht\.com$/;
const audit = [];
const count = { static: 0, apiGet: 0, signIn: 0, refused: 0 };

const browser = await chromium.launch({
  channel: "chrome",
  headless: true,
  args: ["--enable-unsafe-swiftshader", "--hide-scrollbars"],
});
const hardStop = setTimeout(async () => {
  console.log("HARD STOP: capture stalled");
  await browser.close().catch(() => {});
  process.exit(2);
}, 150000);

try {
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2,
    locale: "en-GB",
    timezoneId: "Asia/Qatar",
  });
  // The live socket stays shut: nothing on production learns a console opened.
  await ctx.addInitScript(() => {
    class Shut {
      constructor() {
        this.readyState = 3;
        setTimeout(() => this.onerror && this.onerror(new Event("error")), 0);
      }
      send() {}
      close() {}
      addEventListener() {}
      removeEventListener() {}
    }
    Shut.CONNECTING = 0;
    Shut.OPEN = 1;
    Shut.CLOSING = 2;
    Shut.CLOSED = 3;
    window.WebSocket = Shut;
    window.Notification = undefined;
  });
  await ctx.route("**/*", (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.protocol === "data:" || url.protocol === "blob:") return route.continue();
    if (STATIC.test(url.hostname)) {
      count.static++;
      return route.continue();
    }
    const method = req.method();
    const where = `${method} ${url.hostname}${url.pathname}`;
    if (url.pathname.includes("/socket.io")) {
      count.refused++;
      audit.push("REFUSED (socket) " + where);
      return route.abort();
    }
    if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
      count.apiGet++;
      audit.push("READ " + where);
      return route.continue();
    }
    if (method === "POST" && /\/auth\/login$/.test(url.pathname)) {
      count.signIn++;
      audit.push("SIGN-IN " + where);
      return route.continue();
    }
    count.refused++;
    audit.push("REFUSED (write) " + where);
    return route.abort();
  });

  const page = await ctx.newPage();
  page.setDefaultTimeout(30000);
  await page.goto(ADMIN + "/login", { waitUntil: "domcontentloaded" });
  await page.locator('input[type="email"]').fill(EMAIL);
  await page.locator('input[type="password"]').fill(PASSWORD);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL((u) => !u.pathname.includes("login"), { timeout: 30000 });
  console.log("signed in; landed on", new URL(page.url()).pathname);

  await page.goto(ADMIN + "/heat-map", { waitUntil: "domcontentloaded" });
  await page.locator(".heat-map-page").first().waitFor();
  await page.evaluate(() => new Promise((r) => setTimeout(r, 12000)));
  const read = () =>
    page.evaluate(() => {
      const text = (s) => (document.querySelector(s)?.innerText || "").replace(/\s+/g, " ").trim();
      return {
        stats: text(".heat-map-stats"),
        busiestIntro: text(".heat-map-busy-intro"),
        busiestAreas: [...document.querySelectorAll(".heat-map-busy-btn")].map((b) => b.innerText.replace(/\s+/g, " ").trim()),
        canvases: document.querySelectorAll(".heat-map-page canvas").length,
        error: text(".heat-map-error"),
      };
    });
  const box = async (sel) => {
    const b = await page.locator(sel).first().boundingBox().catch(() => null);
    return b && { x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: Math.round(b.height) };
  };
  const wide = await read();
  await page.screenshot({ path: path.join(out, "heat-map.png"), clip: FILM });
  const boxes = { map: await box(".heat-map-frame-wrap"), legend: await box(".heat-map-scale") };

  for (let i = 0; i < Number(process.env.HEAT_ZOOM_STEPS || 2); i++) {
    await page.locator('button[title="Zoom in"]:visible').first().click();
    await page.evaluate(() => new Promise((r) => setTimeout(r, 2500)));
  }
  await page.evaluate(() => new Promise((r) => setTimeout(r, 7000)));
  const close = await read();
  await page.screenshot({ path: path.join(out, "heat-map-zoomed.png"), clip: FILM });

  console.log("as it opens:", JSON.stringify(wide));
  console.log("zoomed:     ", JSON.stringify(close));
  console.log("boxes:      ", JSON.stringify(boxes));
  await ctx.close();
} catch (e) {
  console.log("error:", String(e).split("\n")[0].slice(0, 300));
} finally {
  clearTimeout(hardStop);
  await browser.close().catch(() => {});
  console.log("requests:", JSON.stringify(count));
  const kinds = {};
  for (const a of audit) {
    const k = a.replace(/[0-9a-f]{24}/g, ":id");
    kinds[k] = (kinds[k] || 0) + 1;
  }
  console.log(Object.entries(kinds).map(([k, n]) => `  ${n}x ${k}`).join("\n"));
}
