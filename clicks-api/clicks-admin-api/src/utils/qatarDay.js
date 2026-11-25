/**
 * Day boundaries in Asia/Qatar, which is a fixed UTC+3 with no DST.
 *
 * Date#setHours() is server-local, and the API containers set no TZ (they run
 * UTC), so it bucketed every job completed between 00:00 and 03:00 Qatar into
 * the previous day. These helpers are independent of the container's TZ.
 *
 * Thin wrappers over clicks-shared/utils/businessClock.js, which does the
 * same for any market's time zone.
 */
const {
  startOfBusinessDay,
  endOfBusinessDay,
} = require("../../../clicks-shared/utils/businessClock");

const QATAR_TIMEZONE = "Asia/Qatar";
/** Kept for the callers that still do their own arithmetic. */
const QATAR_OFFSET_MS = 3 * 60 * 60 * 1000;

/** Start of the Qatar-local day containing `d`, as an absolute (UTC) Date. */
function startOfQatarDay(d = new Date()) {
  return startOfBusinessDay(QATAR_TIMEZONE, d);
}

/** End of the Qatar-local day containing `d` (inclusive, ms precision). */
function endOfQatarDay(d = new Date()) {
  return endOfBusinessDay(QATAR_TIMEZONE, d);
}

module.exports = { QATAR_OFFSET_MS, startOfQatarDay, endOfQatarDay };
