// Helpers prepended to every snippet sent through b.sh.
const SITE = "http://127.0.0.1:5195";
const go = async (path, wait = 2500) => { await page.goto(SITE + path, { waitUntil: "domcontentloaded" }); await page.waitForTimeout(wait); };
// Custom select whose trigger shows `current` (placeholder or label); picks the option `label`.
const pick = async (current, label, scope = page) => {
  const trig = scope.locator(".custom-select-trigger", { hasText: current }).first();
  await trig.click();
  await page.waitForTimeout(300);
  const search = page.locator(".custom-select-search-input:visible");
  if (await search.count()) await search.first().fill(label);
  await page.locator(".custom-select-options .custom-select-option:visible", { hasText: label }).first().click();
  await page.waitForTimeout(300);
};
const text = async (sel = "main") => (await page.locator(sel).first().innerText().catch(() => page.innerText("body"))).replace(/\n{2,}/g, "\n");
const clickText = async (t, opts = {}) => { await page.getByText(t, { exact: !!opts.exact }).filter({ visible: true }).first().click(); await page.waitForTimeout(opts.wait ?? 800); };
const btn = async (name, opts = {}) => { await page.getByRole("button", { name, exact: !!opts.exact }).filter({ visible: true }).first().click(); await page.waitForTimeout(opts.wait ?? 800); };
const visibleToasts = async () => page.$$eval(".Toastify__toast, .ant-message-notice, [role=alert], .toast, .success-modal, .error-message, .form-error", (els) => els.filter((e) => e.offsetParent !== null).map((e) => e.innerText.trim()).filter(Boolean));
const row = (t) => page.locator(".table-row:not(.table-header-row)", { hasText: t }).filter({ visible: true }).first();
const rowBtn = async (t, name, wait = 2000) => { await row(t).getByRole("button", { name, exact: true }).click(); await page.waitForTimeout(wait); };
const buttons = async (sel = "main") => page.$$eval(`${sel} button, ${sel} a`, (els) => els.filter((e) => e.offsetParent !== null).map((e) => e.innerText.trim()).filter(Boolean));
// Date-time picker: day of the current month, hour (00-23) and minute (00-55).
const pickDateTime = async (inputSel, day, hh, mm) => {
  await page.locator(inputSel).click();
  await page.waitForTimeout(400);
  await page.locator(".datetime-picker-date:not(.other-month):not(.disabled)", { hasText: new RegExp(`^${day}$`) }).first().click();
  const cols = page.locator(".datetime-picker-time-column");
  const h = cols.nth(0).getByText(hh, { exact: true }).first(); await h.scrollIntoViewIfNeeded(); await h.click();
  const m = cols.nth(1).getByText(mm, { exact: true }).first(); await m.scrollIntoViewIfNeeded(); await m.click();
  await page.locator(".datetime-picker button", { hasText: "Confirm" }).click();
  await page.waitForTimeout(300);
  return page.inputValue(inputSel);
};
await btn("Edit package", { wait: 1500 });
const price = page.locator(".pk-field", { hasText: "Price" }).first().locator("input");
const was = await price.inputValue();
await price.fill("130");
await btn("Save changes", { wait: 2500 });
return { was, list: (await text("body")).match(/QAR\s*1\d0/)?.[0] };
