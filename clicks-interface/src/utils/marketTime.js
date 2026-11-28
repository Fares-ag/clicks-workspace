/* global Intl */
import { currentMarket } from "./market";

/**
 * Times dispatch picks are the market's wall clock (Qatar: Asia/Qatar), not
 * the clock of the PC the website runs on. A dispatcher on a laptop set to
 * another zone used to save jobs hours off (dispatcher QA, 28 Nov 2026).
 */

export function marketTimeZone() {
  return currentMarket()?.timezone || "Asia/Qatar";
}

/** The wall-clock parts of `date` in time zone `tz`. */
export function wallClockInZone(date, tz = marketTimeZone()) {
  const d = date instanceof Date ? date : new Date(date);
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(d);
  const get = (type) => Number(parts.find((p) => p.type === type)?.value);
  return {
    year: get("year"),
    month: get("month") - 1,
    day: get("day"),
    hour: get("hour") % 24,
    minute: get("minute"),
    second: get("second"),
  };
}

/** The instant at which the wall clock in `tz` reads the given parts. */
export function zonedWallClockToDate({ year, month, day, hour = 0, minute = 0 }, tz = marketTimeZone()) {
  const asUtc = Date.UTC(year, month, day, hour, minute, 0, 0);
  // Offset of the zone at that moment, worked out from what its clock reads.
  const offsetAt = (instant) => {
    const w = wallClockInZone(new Date(instant), tz);
    return Date.UTC(w.year, w.month, w.day, w.hour, w.minute, w.second) - instant;
  };
  let guess = asUtc - offsetAt(asUtc);
  // A second pass settles daylight-saving edges (Egypt); Qatar has none.
  guess = asUtc - offsetAt(guess);
  return new Date(guess);
}

/**
 * A Date whose LOCAL fields equal the market's wall clock for `value`, for
 * calendar widgets that work in local fields.
 */
export function marketWallClockAsLocalDate(value, tz = marketTimeZone()) {
  const w = wallClockInZone(value ? new Date(value) : new Date(), tz);
  return new Date(w.year, w.month, w.day, w.hour, w.minute, 0, 0);
}
