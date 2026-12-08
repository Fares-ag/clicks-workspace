// Screenshots of the finance and admin Package sales pages against the local rig.
// node shots.js <playwright-core dir>
const path = require("path");
const fs = require("fs");
const { chromium } = require(process.argv[2]);

const OUT = path.join(__dirname, "shots");
fs.mkdirSync(OUT, { recursive: true });
const EXE = "C:/Users/TS/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe";
const problems = [];

async function login(page, base, email) {
  await page.goto(`${base}/login`);
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', "Sanad@2026");
  await page.click('button[type="submit"]');
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 15000 });
}

async function shot(page, name, full = true) {
  await page.waitForTimeout(500);
  const vp = page.viewportSize();
  if (full) await page.setViewportSize({ width: vp.width, height: vp.width < 500 ? 4200 : 2600 });
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(OUT, `${name}.png`) });
  if (full) await page.setViewportSize(vp);
  console.log("shot", name);
}

function watch(page, tag) {
  page.on("pageerror", (e) => problems.push(`${tag} pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error") problems.push(`${tag} console: ${m.text().slice(0, 200)}`);
  });
  page.on("response", (r) => {
    if (r.status() >= 400) problems.push(`${tag} ${r.status()} ${r.url()}`);
  });
}

async function site(browser, { tag, base, email, extra }) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  watch(page, tag);
  await login(page, base, email);
  await page.goto(`${base}/package-sales`);
  await page.waitForSelector("text=Waiting", { timeout: 15000 });
  await shot(page, `${tag}-desktop`);

  // Filters: click the Fawran card, then a technician name.
  const fawranCard = page.locator("button", { hasText: /Fawran/ }).first();
  if (await fawranCard.count()) {
    await fawranCard.click();
    await shot(page, `${tag}-filter-fawran`);
    await fawranCard.click();
  }
  const search = page.locator('input[type="search"]').first();
  if (await search.count()) {
    await search.fill("Hessa");
    await page.waitForTimeout(900);
    await shot(page, `${tag}-search-hessa`);
    await search.fill("");
    await page.waitForTimeout(900);
  }

  // Dialogs on the first waiting sale.
  await page.locator("button", { hasText: "Not received" }).first().click();
  await shot(page, `${tag}-reject-dialog`, false);
  await page.keyboard.press("Escape");
  await page.locator("button", { hasText: /Confirm received/ }).first().click();
  await shot(page, `${tag}-confirm-dialog`, false);
  await page.fill("input[id$='confirm-reference']", "FW 2612 0701");
  await page.locator("[role=dialog] button[type=submit]").click();
  await page.waitForTimeout(1500);
  await shot(page, `${tag}-after-confirm`);

  // Phone width.
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  for (const c of await ctx.cookies()) await phone.addCookies([c]);
  const p2 = await phone.newPage();
  watch(p2, `${tag}-phone`);
  // Carry the session (local storage) across.
  const storage = await page.evaluate(() => JSON.stringify({ ...localStorage }));
  await p2.goto(`${base}/login`);
  await p2.evaluate((s) => {
    const o = JSON.parse(s);
    for (const k of Object.keys(o)) localStorage.setItem(k, o[k]);
  }, storage);
  await p2.goto(`${base}/package-sales`);
  await p2.waitForSelector("text=Every sale", { timeout: 15000 }).catch(() => {});
  await shot(p2, `${tag}-phone`);

  if (extra) await extra(page);
  await phone.close();
  await ctx.close();
}

(async () => {
  const browser = await chromium.launch({ executablePath: EXE });
  try {
    if (!process.argv[3] || process.argv[3] === "finance") await site(browser, { tag: "finance", base: "http://127.0.0.1:3103", email: "finance@local.test" });
    if (!process.argv[3] || process.argv[3] === "admin") await site(browser, {
      tag: "admin",
      base: "http://127.0.0.1:3100",
      email: "admin@local.test",
      extra: async (page) => {
        await page.goto("http://127.0.0.1:3100/customer-memberships");
        await page.waitForTimeout(2500);
        await shot(page, "admin-memberships");
        const chip = page.locator(".mm-source-chips button", { hasText: /technician/i }).first();
        if (await chip.count()) {
          await chip.click();
          await page.waitForTimeout(1500);
          await shot(page, "admin-memberships-technician");
        } else problems.push("admin: no technician chip");
        const row = page.locator("table tbody tr").first();
        if (await row.count()) {
          await row.click();
          await page.waitForTimeout(1200);
          await shot(page, "admin-membership-modal", false);
        }
        await page.screenshot({ path: path.join(OUT, "admin-sidebar.png"), clip: { x: 0, y: 0, width: 300, height: 900 } });
      },
    });
  } catch (e) {
    problems.push(`FAILED: ${e.message}`);
  } finally {
    await browser.close();
  }
  console.log("PROBLEMS:\n" + (problems.join("\n") || "none"));
})();
