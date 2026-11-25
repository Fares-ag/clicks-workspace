/**
 * Calendar boundaries in Qatar time (UTC+3, no daylight saving).
 *
 * Figures shown to people in Qatar ("today", "this week", "this month") must
 * turn over at midnight in Qatar, not at midnight UTC (03:00 in Qatar).
 *
 * These are now thin wrappers over utils/businessClock.js, which answers the
 * same questions for any market's time zone. New code should take the zone
 * from the market (country.timezone) and call businessClock directly.
 *
 * Inside a market (a signed-in admin's request, see utils/countryContext.js)
 * they answer in THAT market's time zone, so an Egypt dashboard turns over at
 * midnight in Cairo. Everywhere else, and always for Qatar, it is Qatar time
 * as before. The names keep "Qatar" because that is what every caller was
 * written against.
 */
const {
  DAY_MS,
  startOfBusinessDay,
  startOfBusinessWeekSunday,
  startOfBusinessMonth,
} = require("./businessClock");

const QATAR_TIMEZONE = "Asia/Qatar";

/** The zone in force: the market's, else Qatar's. */
function zone() {
  return require("./countryContext").currentTimezone(QATAR_TIMEZONE);
}
/** Kept for the callers that still do their own arithmetic. */
const QATAR_UTC_OFFSET_MS = 3 * 60 * 60 * 1000;

/** Midnight in Qatar at the start of the day containing `date`. */
function startOfQatarDay(date = new Date()) {
  return startOfBusinessDay(zone(), date);
}

/** Sunday 00:00 in Qatar of the week containing `date`. */
function startOfQatarWeekSunday(date = new Date()) {
  return startOfBusinessWeekSunday(zone(), date);
}

/** 00:00 in Qatar on the 1st of the month containing `date`, moved by `monthOffset` months. */
function startOfQatarMonth(date = new Date(), monthOffset = 0) {
  return startOfBusinessMonth(zone(), date, monthOffset);
}

/** `date` moved by whole days. Qatar has no clock changes, so a day is always 24 hours. */
function addDays(date, days) {
  return new Date(new Date(date).getTime() + days * DAY_MS);
}

module.exports = {
  QATAR_TIMEZONE,
  QATAR_UTC_OFFSET_MS,
  DAY_MS,
  startOfQatarDay,
  startOfQatarWeekSunday,
  startOfQatarMonth,
  addDays,
};
