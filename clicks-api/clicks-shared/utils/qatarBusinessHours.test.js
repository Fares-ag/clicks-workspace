const test = require("node:test");
const assert = require("node:assert/strict");
const {
  isOpenAt,
  stampBusinessHours,
  nextOpenAt,
  localMinutes,
} = require("./qatarBusinessHours");

function qatarLocal(year, month, day, hour, minute = 0) {
  return new Date(Date.UTC(year, month - 1, day, hour - 3, minute));
}

test("midday Qatar is open", () => {
  assert.equal(isOpenAt(qatarLocal(2026, 10, 31, 12, 0)), true);
  assert.equal(stampBusinessHours(qatarLocal(2026, 10, 31, 12, 0)).after_hours, false);
});

test("2am Qatar is after hours and has a next_open_at", () => {
  const at = qatarLocal(2026, 10, 31, 2, 0);
  assert.equal(isOpenAt(at), false);
  const stamp = stampBusinessHours(at);
  assert.equal(stamp.after_hours, true);
  assert.ok(stamp.next_open_at instanceof Date);
  assert.equal(nextOpenAt(at).toISOString(), stamp.next_open_at.toISOString());
});

// Egypt's hours run on Cairo's clock, an hour behind Doha in winter and level
// with it in summer (18 Dec 2026).
test("Egypt is open 06:00 to 22:00 Cairo time, not Doha time", () => {
  // 19 Dec 2026, Cairo is UTC+2.
  const cairo0530 = new Date("2026-12-19T03:30:00Z"); // 06:30 in Doha
  assert.equal(localMinutes(cairo0530, "Africa/Cairo"), 5 * 60 + 30);
  assert.equal(isOpenAt(cairo0530), true);
  assert.equal(isOpenAt(cairo0530, "Africa/Cairo"), false);
  assert.equal(nextOpenAt(cairo0530, "Africa/Cairo").toISOString(), "2026-12-19T04:00:00.000Z");

  const cairo2130 = new Date("2026-12-19T19:30:00Z"); // 22:30 in Doha
  assert.equal(isOpenAt(cairo2130), false);
  assert.equal(isOpenAt(cairo2130, "Africa/Cairo"), true);
  assert.equal(stampBusinessHours(cairo2130, "Africa/Cairo").after_hours, false);

  const cairo2230 = new Date("2026-12-19T20:30:00Z");
  const stamp = stampBusinessHours(cairo2230, "Africa/Cairo");
  assert.equal(stamp.after_hours, true);
  assert.equal(stamp.next_open_at.toISOString(), "2026-12-20T04:00:00.000Z");
});

test("Cairo's next opening is right across its summer-time change", () => {
  // Clocks go forward at midnight into 30 Apr 2027: 06:00 that day is UTC+3.
  const late = new Date("2027-04-29T21:00:00Z"); // 23:00 Cairo
  assert.equal(nextOpenAt(late, "Africa/Cairo").toISOString(), "2027-04-30T03:00:00.000Z");
});

test("Qatar's clock is unchanged when no zone or Qatar's zone is given", () => {
  const at = qatarLocal(2026, 12, 19, 2, 0);
  assert.equal(nextOpenAt(at, "Asia/Qatar").toISOString(), nextOpenAt(at).toISOString());
  assert.equal(isOpenAt(qatarLocal(2026, 12, 19, 21, 59), "Asia/Qatar"), true);
  assert.equal(isOpenAt(qatarLocal(2026, 12, 19, 22, 0), "Asia/Qatar"), false);
});
