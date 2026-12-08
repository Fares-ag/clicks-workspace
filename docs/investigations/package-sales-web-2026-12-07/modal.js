const path = require("path");
const { chromium } = require(process.argv[2]);
(async () => {
  const b = await chromium.launch({ executablePath: "C:/Users/TS/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe" });
  const page = await (await b.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  await page.goto("http://127.0.0.1:3100/login");
  await page.fill('input[type="email"]', "admin@local.test");
  await page.fill('input[type="password"]', "Sanad@2026");
  await page.click('button[type="submit"]');
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
  await page.goto("http://127.0.0.1:3100/customer-memberships");
  await page.locator(".mm-source-chips button", { hasText: /technician/i }).first().click();
  await page.waitForTimeout(1500);
  await page.locator(".pay-row-click").first().click();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: path.join(__dirname, "shots", "admin-membership-modal.png") });
  const link = page.locator("[role=dialog] a, .pay-modal a, a.mm-sale-link").filter({ hasText: /Package sales/i }).first();
  console.log("link:", await link.count() ? await link.getAttribute("href") : "none");
  if (await link.count()) {
    await link.click({ force: true });
    await page.waitForTimeout(2000);
    await page.screenshot({ path: path.join(__dirname, "shots", "admin-from-modal.png") });
    console.log("url:", page.url());
  }
  await b.close();
})();
