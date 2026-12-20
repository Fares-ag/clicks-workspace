// node --test clicks-shared/services/serviceBookingWhen.test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const { formatQatarWhen } = require("./serviceBooking");

test("noon and midnight hours read 12, never 0 (Qatar time)", () => {
  assert.equal(formatQatarWhen("2026-11-28T09:40:00Z", "en-GB"), "Sat 28 Nov, 12:40 pm");
  assert.equal(formatQatarWhen("2026-11-28T21:05:00Z", "en-GB"), "Sun 29 Nov, 12:05 am");
  assert.equal(formatQatarWhen("2026-11-28T03:15:00Z", "en-GB"), "Sat 28 Nov, 6:15 am");
  assert.equal(formatQatarWhen("2026-11-28T08:59:00Z", "en-GB"), "Sat 28 Nov, 11:59 am");
});

test("Arabic says ص / م and keeps 12 for noon", () => {
  const noon = formatQatarWhen("2026-11-28T09:40:00Z", "ar");
  assert.match(noon, /م$/);
  assert.doesNotMatch(noon, /[0٠]:[4٤][0٠]/);
  assert.match(formatQatarWhen("2026-11-28T03:15:00Z", "ar"), /ص$/);
});

test("a bad date gives an empty string", () => {
  assert.equal(formatQatarWhen("not a date"), "");
});

test("a booking time reads on the market's clock when one is given (18 Dec 2026)", () => {
  // 09:40 UTC: 12:40 in Doha, 11:40 in Cairo in winter.
  assert.equal(formatQatarWhen("2026-11-28T09:40:00Z", "en-GB", "Africa/Cairo"), "Sat 28 Nov, 11:40 am");
  assert.equal(formatQatarWhen("2026-11-28T09:40:00Z", "en-GB", "Asia/Qatar"), "Sat 28 Nov, 12:40 pm");
  // Inside Egypt's scope with no zone given: Cairo's.
  const { runInCountryScope } = require("../utils/countryContext");
  const inEgypt = runInCountryScope({ code: "EG", timezone: "Africa/Cairo" }, () =>
    formatQatarWhen("2026-11-28T21:05:00Z", "en-GB")
  );
  assert.equal(inEgypt, "Sat 28 Nov, 11:05 pm");
});
