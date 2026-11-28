// Renders the second lines in lockup.html to line_customer.png and line_technician.png
// (white on transparent).
// usage: node tools/brand/arabic/render.cjs <playwright-core dir>
// (playwright-core is in clicks-customer-demo-video/node_modules; uses installed Chrome)
const path = require('path');
const { pathToFileURL } = require('url');
const { chromium } = require(process.argv[2]);

(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  const page = await browser.newPage({ viewport: { width: 3200, height: 1400 } });
  await page.goto(pathToFileURL(path.join(__dirname, 'lockup.html')).href);
  await page.waitForSelector('body[data-ready="1"]');
  for (const [id, file] of [['customer', 'line_customer.png'], ['technician', 'line_technician.png']]) {
    await page.locator(`#${id}`).screenshot({ path: path.join(__dirname, file), omitBackground: true });
    console.log('wrote', file);
  }
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
