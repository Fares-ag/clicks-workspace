/**
 * Qatar clock helpers. SOS stays 24/7 — after_hours is a stamp for dispatch,
 * not a kill switch.
 */
const QATAR_OFFSET_MS = 3 * 60 * 60 * 1000;
const OPEN_MINUTE = 6 * 60;
const CLOSE_MINUTE = 22 * 60;

function qatarWall(date = new Date()) {
  return new Date(date.getTime() + QATAR_OFFSET_MS);
}

function qatarMinutes(date = new Date()) {
  const shifted = qatarWall(date);
  return shifted.getUTCHours() * 60 + shifted.getUTCMinutes();
}

/**
 * The hours are 06:00 to 22:00 on the clock of the market the work is in:
 * Cairo's for Egypt, an hour behind Doha in winter. Until 18 Dec 2026 every
 * market was held to Qatar's clock. No `timeZone` (or Qatar's) is Qatar's
 * fixed offset, exactly as before.
 */
const isQatarZone = (timeZone) => !timeZone || timeZone === "Asia/Qatar";

/** Minutes after local midnight on `timeZone`'s clock. */
function localMinutes(date = new Date(), timeZone) {
  if (isQatarZone(timeZone)) return qatarMinutes(date);
  try {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(date);
    const hour = Number(parts.find((p) => p.type === "hour")?.value) % 24;
    const minute = Number(parts.find((p) => p.type === "minute")?.value) || 0;
    return hour * 60 + minute;
  } catch (_) {
    return qatarMinutes(date);
  }
}

function isOpenAt(date = new Date(), timeZone) {
  const minutes = localMinutes(date, timeZone);
  return minutes >= OPEN_MINUTE && minutes < CLOSE_MINUTE;
}

function nextOpenAt(date = new Date(), timeZone) {
  if (isOpenAt(date, timeZone)) return null;
  if (isQatarZone(timeZone)) {
    const shifted = qatarWall(date);
    const dayStartUtc =
      Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate()) -
      QATAR_OFFSET_MS;
    let open = dayStartUtc + OPEN_MINUTE * 60 * 1000;
    if (qatarMinutes(date) >= CLOSE_MINUTE) {
      open += 24 * 60 * 60 * 1000;
    }
    return new Date(open);
  }
  // Count forward to the next 06:00 on that clock, then correct once in case
  // the clock changed on the way (summer time).
  const minutes = localMinutes(date, timeZone);
  const ahead = minutes < OPEN_MINUTE ? OPEN_MINUTE - minutes : 24 * 60 - minutes + OPEN_MINUTE;
  const start = new Date(date.getTime());
  start.setUTCSeconds(0, 0);
  let open = new Date(start.getTime() + ahead * 60 * 1000);
  const drift = localMinutes(open, timeZone) - OPEN_MINUTE;
  if (drift) open = new Date(open.getTime() - drift * 60 * 1000);
  return open;
}

function stampBusinessHours(date = new Date(), timeZone) {
  const afterHours = !isOpenAt(date, timeZone);
  return {
    after_hours: afterHours,
    next_open_at: afterHours ? nextOpenAt(date, timeZone) : null,
  };
}

module.exports = {
  QATAR_OFFSET_MS,
  OPEN_MINUTE,
  CLOSE_MINUTE,
  qatarMinutes,
  localMinutes,
  isOpenAt,
  nextOpenAt,
  stampBusinessHours,
};
