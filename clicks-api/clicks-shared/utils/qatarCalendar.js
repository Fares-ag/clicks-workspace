/**
 * Calendar boundaries in Qatar time (UTC+3, no daylight saving).
 *
 * Figures shown to people in Qatar ("today", "this week", "this month") must
 * turn over at midnight in Qatar, not at midnight UTC (03:00 in Qatar).
 */
const QATAR_UTC_OFFSET_MS = 3 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** The same instant, shifted so its UTC fields read as Qatar wall-clock time. */
function toQatarWallClock(date) {
  return new Date(new Date(date).getTime() + QATAR_UTC_OFFSET_MS);
}

/** Midnight in Qatar at the start of the day containing `date`. */
function startOfQatarDay(date = new Date()) {
  const q = toQatarWallClock(date);
  return new Date(
    Date.UTC(q.getUTCFullYear(), q.getUTCMonth(), q.getUTCDate()) - QATAR_UTC_OFFSET_MS
  );
}

/** Sunday 00:00 in Qatar of the week containing `date`. */
function startOfQatarWeekSunday(date = new Date()) {
  const q = toQatarWallClock(date);
  return new Date(
    Date.UTC(q.getUTCFullYear(), q.getUTCMonth(), q.getUTCDate() - q.getUTCDay()) -
      QATAR_UTC_OFFSET_MS
  );
}

/** 00:00 in Qatar on the 1st of the month containing `date`, moved by `monthOffset` months. */
function startOfQatarMonth(date = new Date(), monthOffset = 0) {
  const q = toQatarWallClock(date);
  return new Date(
    Date.UTC(q.getUTCFullYear(), q.getUTCMonth() + monthOffset, 1) - QATAR_UTC_OFFSET_MS
  );
}

/** `date` moved by whole days. Qatar has no clock changes, so a day is always 24 hours. */
function addDays(date, days) {
  return new Date(new Date(date).getTime() + days * DAY_MS);
}

module.exports = {
  QATAR_UTC_OFFSET_MS,
  DAY_MS,
  startOfQatarDay,
  startOfQatarWeekSunday,
  startOfQatarMonth,
  addDays,
};
