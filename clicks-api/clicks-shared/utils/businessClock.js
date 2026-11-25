/**
 * Calendar boundaries in a market's own time zone.
 *
 * "Today", "this week" and "this month" turn over at midnight where the
 * market is, not at midnight UTC. The zone is an IANA name and comes from the
 * market's Country row (Asia/Qatar, Africa/Cairo, Asia/Dubai).
 *
 * Zones that never change their clocks are answered from a small table: exact,
 * fast, and independent of the server's time zone data. Every other zone
 * (Egypt has daylight saving) is answered by Intl.
 */

/** Minutes ahead of UTC, for zones with no daylight saving. */
const FIXED_OFFSET_MINUTES = Object.freeze({
  UTC: 0,
  "Etc/UTC": 0,
  "Asia/Qatar": 180,
  "Asia/Riyadh": 180,
  "Asia/Kuwait": 180,
  "Asia/Bahrain": 180,
  "Asia/Dubai": 240,
  "Asia/Muscat": 240,
});

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

const formatters = new Map();

function formatterFor(timezone) {
  let fmt = formatters.get(timezone);
  if (!fmt) {
    // Throws RangeError for a name that is not an IANA zone.
    fmt = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    formatters.set(timezone, fmt);
  }
  return fmt;
}

function requireZone(timezone) {
  const zone = String(timezone || "").trim();
  if (!zone) throw new RangeError("A time zone is required");
  return zone;
}

/** How far the zone is ahead of UTC at this instant, in milliseconds. */
function offsetMs(timezone, date) {
  const zone = requireZone(timezone);
  const fixed = FIXED_OFFSET_MINUTES[zone];
  if (fixed != null) return fixed * MINUTE_MS;
  const at = new Date(date).getTime();
  const parts = {};
  for (const p of formatterFor(zone).formatToParts(new Date(at))) parts[p.type] = Number(p.value);
  const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  // The formatter drops milliseconds; compare whole seconds.
  return asUtc - Math.floor(at / 1000) * 1000;
}

/** The wall-clock fields in the zone: { year, month (0-11), day, weekday (0 = Sunday), ... }. */
function wallClock(timezone, date = new Date()) {
  const shifted = new Date(new Date(date).getTime() + offsetMs(timezone, date));
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth(),
    day: shifted.getUTCDate(),
    weekday: shifted.getUTCDay(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
  };
}

function sameLocalDay(timezone, instant, target) {
  const w = wallClock(timezone, instant);
  return w.year === target.year && w.month === target.month && w.day === target.day;
}

/**
 * The first instant of a local calendar day. `day` may run past the end of
 * the month or below 1 (Date.UTC carries it), which is how weeks and months
 * are reached.
 *
 * Where clocks change, midnight can be missing (Egypt's summer time starts at
 * 00:00 and the day begins at 01:00) and the offset differs on either side,
 * so each nearby offset is tried and the earliest instant that really is the
 * first moment of that day wins.
 */
function startOfLocalDay(timezone, year, month, day) {
  const zone = requireZone(timezone);
  const utcMidnight = Date.UTC(year, month, day);
  const fixed = FIXED_OFFSET_MINUTES[zone];
  if (fixed != null) return new Date(utcMidnight - fixed * MINUTE_MS);

  const norm = new Date(utcMidnight);
  const target = { year: norm.getUTCFullYear(), month: norm.getUTCMonth(), day: norm.getUTCDate() };
  const offsets = new Set([
    offsetMs(zone, utcMidnight - DAY_MS),
    offsetMs(zone, utcMidnight),
    offsetMs(zone, utcMidnight + DAY_MS),
  ]);
  const candidates = [...offsets].map((off) => utcMidnight - off).sort((a, b) => a - b);
  for (const t of candidates) {
    if (sameLocalDay(zone, t, target) && !sameLocalDay(zone, t - 1, target)) return new Date(t);
  }
  // No candidate is a clean day start (a zone that skips a whole day): fall
  // back to the offset in force at that time.
  return new Date(utcMidnight - offsetMs(zone, utcMidnight));
}

/** Midnight in the zone at the start of the day containing `date`. */
function startOfBusinessDay(timezone, date = new Date()) {
  const w = wallClock(timezone, date);
  return startOfLocalDay(timezone, w.year, w.month, w.day);
}

/** The last millisecond of the day containing `date` in the zone. */
function endOfBusinessDay(timezone, date = new Date()) {
  const w = wallClock(timezone, date);
  return new Date(startOfLocalDay(timezone, w.year, w.month, w.day + 1).getTime() - 1);
}

/** Sunday 00:00 in the zone, of the week containing `date`. */
function startOfBusinessWeekSunday(timezone, date = new Date()) {
  const w = wallClock(timezone, date);
  return startOfLocalDay(timezone, w.year, w.month, w.day - w.weekday);
}

/** 00:00 in the zone on the 1st of the month containing `date`, moved by `monthOffset` months. */
function startOfBusinessMonth(timezone, date = new Date(), monthOffset = 0) {
  const w = wallClock(timezone, date);
  return startOfLocalDay(timezone, w.year, w.month + monthOffset, 1);
}

/** True when the name is a zone this server can compute with. */
function isValidTimezone(timezone) {
  const zone = String(timezone || "").trim();
  if (!zone) return false;
  if (FIXED_OFFSET_MINUTES[zone] != null) return true;
  try {
    formatterFor(zone);
    return true;
  } catch (_) {
    return false;
  }
}

module.exports = {
  DAY_MS,
  offsetMs,
  wallClock,
  startOfBusinessDay,
  endOfBusinessDay,
  startOfBusinessWeekSunday,
  startOfBusinessMonth,
  isValidTimezone,
};
