const test = require("node:test");
const assert = require("node:assert/strict");
const { assertDispatchWindow } = require("./dispatchWindow");

function qatarLocal(year, month, day, hour, minute = 0) {
  return new Date(Date.UTC(year, month - 1, day, hour - 3, minute));
}

test("midday slot inside 60 days is accepted", () => {
  const when = qatarLocal(2026, 11, 2, 11, 0);
  if (when.getTime() <= Date.now()) return;
  assert.equal(assertDispatchWindow(when).getTime(), when.getTime());
});

test("2am Qatar slot is rejected", () => {
  const when = new Date(Date.now() + 36 * 60 * 60 * 1000);
  when.setUTCHours(23, 0, 0, 0);
  assert.throws(() => assertDispatchWindow(when), (err) => {
    return err.code === "DISPATCH_WINDOW" || err.code === "SCHEDULED_FOR_PAST";
  });
});

test("past slot is rejected", () => {
  assert.throws(() => assertDispatchWindow(new Date(Date.now() - 120_000)), (err) => {
    assert.equal(err.code, "SCHEDULED_FOR_PAST");
    return true;
  });
});

/** The first instant from tomorrow on when Cairo's clock shows hh:mm. */
function nextCairo(hour, minute) {
  const { localMinutes } = require("./qatarBusinessHours");
  const t = new Date(Date.now() + 24 * 60 * 60 * 1000);
  t.setUTCSeconds(0, 0);
  while (localMinutes(t, "Africa/Cairo") !== hour * 60 + minute) {
    t.setTime(t.getTime() + 60 * 1000);
  }
  return t;
}

test("an Egypt booking is held to Cairo's hours (18 Dec 2026)", () => {
  const { qatarMinutes } = require("./qatarBusinessHours");
  const early = nextCairo(5, 30);
  assert.throws(() => assertDispatchWindow(early, { timeZone: "Africa/Cairo" }), (err) => {
    assert.equal(err.code, "DISPATCH_WINDOW");
    assert.match(err.message, /local time/);
    return true;
  });
  // The same instant in Doha: 06:30 in winter (open), 05:30 in summer.
  const dohaOpen = qatarMinutes(early) >= 6 * 60;
  if (dohaOpen) assert.equal(assertDispatchWindow(early).getTime(), early.getTime());

  const evening = nextCairo(21, 30);
  assert.equal(
    assertDispatchWindow(evening, { timeZone: "Africa/Cairo" }).getTime(),
    evening.getTime()
  );
});

test("inside Egypt's scope the hours are Cairo's without being told", () => {
  const { runInCountryScope } = require("./countryContext");
  const early = nextCairo(5, 30);
  const egypt = { code: "EG", timezone: "Africa/Cairo" };
  assert.throws(
    () => runInCountryScope(egypt, () => assertDispatchWindow(early)),
    (err) => err.code === "DISPATCH_WINDOW"
  );
  const evening = nextCairo(21, 30);
  assert.equal(
    runInCountryScope(egypt, () => assertDispatchWindow(evening)).getTime(),
    evening.getTime()
  );
});
