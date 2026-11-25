const test = require("node:test");
const assert = require("node:assert/strict");
const {
  startOfBusinessDay,
  endOfBusinessDay,
  startOfBusinessWeekSunday,
  startOfBusinessMonth,
  isValidTimezone,
  wallClock,
} = require("./businessClock");
const qatarCalendar = require("./qatarCalendar");

const iso = (d) => d.toISOString();

// What the Qatar helpers did before they became wrappers: plain UTC+3 arithmetic.
const QATAR_MS = 3 * 60 * 60 * 1000;
function oldStartOfQatarDay(date) {
  const q = new Date(new Date(date).getTime() + QATAR_MS);
  return new Date(Date.UTC(q.getUTCFullYear(), q.getUTCMonth(), q.getUTCDate()) - QATAR_MS);
}

test("Qatar: 22:30 UTC is 01:30 the next day, and the day starts at 21:00 UTC", () => {
  const at = new Date("2026-11-25T22:30:00Z");
  assert.equal(iso(startOfBusinessDay("Asia/Qatar", at)), "2026-11-25T21:00:00.000Z");
  assert.equal(iso(startOfBusinessDay("Asia/Qatar", at)), iso(oldStartOfQatarDay(at)));
  assert.equal(iso(qatarCalendar.startOfQatarDay(at)), iso(oldStartOfQatarDay(at)));
  assert.equal(iso(endOfBusinessDay("Asia/Qatar", at)), "2026-11-26T20:59:59.999Z");
  assert.deepEqual(
    { ...wallClock("Asia/Qatar", at) },
    { year: 2026, month: 10, day: 26, weekday: 4, hour: 1, minute: 30 }
  );
});

test("Qatar: the wrappers give what the old arithmetic gave, across four years", () => {
  let t = Date.UTC(2024, 0, 1, 0, 7);
  const end = Date.UTC(2028, 0, 1);
  // Every 5 h 37 min: lands on every hour of the day and every day of the week.
  for (; t < end; t += (5 * 60 + 37) * 60 * 1000) {
    const q = new Date(t + QATAR_MS);
    assert.equal(+qatarCalendar.startOfQatarDay(t), +oldStartOfQatarDay(t));
    assert.equal(
      +qatarCalendar.startOfQatarWeekSunday(t),
      Date.UTC(q.getUTCFullYear(), q.getUTCMonth(), q.getUTCDate() - q.getUTCDay()) - QATAR_MS
    );
    assert.equal(
      +qatarCalendar.startOfQatarMonth(t, -1),
      Date.UTC(q.getUTCFullYear(), q.getUTCMonth() - 1, 1) - QATAR_MS
    );
  }
});

test("Abu Dhabi is UTC+4 all year", () => {
  assert.equal(iso(startOfBusinessDay("Asia/Dubai", "2026-01-15T22:30:00Z")), "2026-01-15T20:00:00.000Z");
  assert.equal(iso(startOfBusinessDay("Asia/Dubai", "2026-07-15T19:59:00Z")), "2026-07-14T20:00:00.000Z");
});

test("Cairo follows daylight saving: winter is UTC+2, summer UTC+3", () => {
  assert.equal(iso(startOfBusinessDay("Africa/Cairo", "2026-01-15T22:30:00Z")), "2026-01-15T22:00:00.000Z");
  assert.equal(iso(startOfBusinessDay("Africa/Cairo", "2026-07-15T21:30:00Z")), "2026-07-15T21:00:00.000Z");
});

test("Cairo: the day the clocks go forward has 23 hours, the day they go back 25", () => {
  // Summer time starts Friday 24 April 2026 at 00:00, which becomes 01:00.
  const forward = new Date("2026-04-24T12:00:00Z");
  assert.equal(iso(startOfBusinessDay("Africa/Cairo", forward)), "2026-04-23T22:00:00.000Z");
  assert.equal(iso(endOfBusinessDay("Africa/Cairo", forward)), "2026-04-24T20:59:59.999Z");
  // It ends at midnight after Thursday 29 October 2026.
  const back = new Date("2026-10-29T12:00:00Z");
  assert.equal(iso(startOfBusinessDay("Africa/Cairo", back)), "2026-10-28T21:00:00.000Z");
  assert.equal(iso(endOfBusinessDay("Africa/Cairo", back)), "2026-10-29T21:59:59.999Z");
  // Each day ends one millisecond before the next begins.
  assert.equal(
    +endOfBusinessDay("Africa/Cairo", back) + 1,
    +startOfBusinessDay("Africa/Cairo", "2026-10-30T12:00:00Z")
  );
});

test("weeks start on Sunday and months on the 1st, in the market's own time", () => {
  // Wednesday 25 November 2026, 23:30 in Cairo.
  const at = new Date("2026-11-25T21:30:00Z");
  assert.equal(iso(startOfBusinessWeekSunday("Africa/Cairo", at)), "2026-11-21T22:00:00.000Z");
  assert.equal(iso(startOfBusinessMonth("Africa/Cairo", at)), "2026-10-31T22:00:00.000Z");
  // The month before started in summer time.
  assert.equal(iso(startOfBusinessMonth("Africa/Cairo", at, -1)), "2026-09-30T21:00:00.000Z");
});

test("a name that is not a time zone is refused", () => {
  assert.equal(isValidTimezone("Asia/Qatar"), true);
  assert.equal(isValidTimezone("Africa/Cairo"), true);
  assert.equal(isValidTimezone("Mars/Base"), false);
  assert.equal(isValidTimezone(""), false);
  assert.throws(() => startOfBusinessDay("", new Date()), RangeError);
});
