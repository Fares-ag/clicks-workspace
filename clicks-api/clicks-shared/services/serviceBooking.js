/**
 * Rules for booking a service from the app: which services are on, which can
 * be asked for "now", and how many bookings one time slot takes. The values
 * come from the `service_booking` ops setting (App Settings in the admin).
 */
const ServiceRequest = require("../models/ServiceRequest");
const { getServiceBooking } = require("./opsSettings");
const { QATAR_OFFSET_MS } = require("../utils/qatarBusinessHours");

/** A booking that still holds its time slot. */
const OPEN_STATUSES = ["pending", "assigned"];
const DAY_MS = 24 * 60 * 60 * 1000;

function bookingRuleError(message, code, status = 400) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  return err;
}

/** Trimmed text no longer than `max`; "" for anything that is not text. */
function cleanText(raw, max) {
  if (typeof raw !== "string") return "";
  return raw.replace(/\s+/g, " ").trim().slice(0, max);
}

/**
 * The service name as the catalogue spells it, or an error the app can show:
 * SERVICE_NOT_AVAILABLE (unknown, or switched off by an admin) and
 * SERVICE_SCHEDULE_ONLY (asked for "now" where only a chosen time is offered).
 */
async function resolveBookableService(rawType, timing) {
  const key = typeof rawType === "string" ? rawType.replace(/\s+/g, " ").trim().toLowerCase() : "";
  const booking = await getServiceBooking();
  // The admin's list (App Settings): the built-in services and any added there.
  const rule = key ? booking.services.find((s) => s.type.toLowerCase() === key) : null;
  if (!rule || !rule.enabled) {
    throw bookingRuleError(
      "This service is not available right now",
      "SERVICE_NOT_AVAILABLE"
    );
  }
  if (timing === "immediate" && !rule.allow_now) {
    throw bookingRuleError(
      "This service needs a booked time. Please choose a date and time.",
      "SERVICE_SCHEDULE_ONLY"
    );
  }
  return rule.type;
}

/** How many open bookings already sit on exactly this time. */
function countSlot(scheduledFor, { excludeId } = {}) {
  const filter = { scheduled_for: scheduledFor, status: { $in: OPEN_STATUSES } };
  if (excludeId) filter._id = { $ne: excludeId };
  return ServiceRequest.countDocuments(filter);
}

/**
 * Refuse a time that is already full (SLOT_FULL). No limit is set until an
 * admin chooses one. Two bookings arriving in the same instant can both pass;
 * the limit is a planning aid, not a lock.
 */
async function assertSlotAvailable(scheduledFor, options) {
  const { slot_capacity: capacity } = await getServiceBooking();
  if (!capacity) return;
  const taken = await countSlot(scheduledFor, options);
  if (taken >= capacity) {
    throw bookingRuleError(
      "That time is fully booked. Please choose another time.",
      "SLOT_FULL",
      409
    );
  }
}

/** A Qatar calendar day ("2026-11-18") as a UTC range, or null if not a date. */
function qatarDayRange(day) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(day || ""));
  if (!m) return null;
  const startMs = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) - QATAR_OFFSET_MS;
  if (Number.isNaN(startMs)) return null;
  return { start: new Date(startMs), end: new Date(startMs + DAY_MS) };
}

/** The times on one Qatar day that cannot take another booking. */
async function fullSlotsForDay(day) {
  const { slot_capacity: capacity } = await getServiceBooking();
  const range = qatarDayRange(day);
  if (!capacity || !range) return { capacity, full: [] };
  const rows = await ServiceRequest.aggregate([
    {
      $match: {
        status: { $in: OPEN_STATUSES },
        scheduled_for: { $gte: range.start, $lt: range.end },
      },
    },
    { $group: { _id: "$scheduled_for", n: { $sum: 1 } } },
    { $match: { n: { $gte: capacity } } },
    { $sort: { _id: 1 } },
  ]);
  return { capacity, full: rows.map((r) => new Date(r._id).toISOString()) };
}

/**
 * "Tue 18 Nov, 10:00 am" on the market's clock, for messages to the customer.
 * The clock is `timeZone` when given, else the country being worked in, else
 * Qatar's (an Egypt booking reads in Cairo time, 18 Dec 2026).
 *
 * The 12-hour clock is worked out here, not left to Intl: on the server's
 * Node 20, en-GB with hour12 counts the hours after noon from 0, so 12:40
 * came out as "0:40 pm" (seen in production, 26 Nov 2026).
 */
function formatQatarWhen(date, locale = "en-GB", timeZone) {
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return "";
  const zone = timeZone || require("../utils/countryContext").currentTimezone("Asia/Qatar");
  try {
    const day = new Intl.DateTimeFormat(locale, {
      timeZone: zone,
      weekday: "short",
      day: "numeric",
      month: "short",
    }).format(d);
    const clock = new Intl.DateTimeFormat("en-GB", {
      timeZone: zone,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(d);
    const hour24 = Number(clock.find((p) => p.type === "hour")?.value) % 24;
    const minute = Number(clock.find((p) => p.type === "minute")?.value) || 0;
    const hour = hour24 % 12 || 12;
    const arabic = String(locale).toLowerCase().startsWith("ar");
    const digits = (n, width) => new Intl.NumberFormat(locale, { minimumIntegerDigits: width, useGrouping: false }).format(n);
    const half = arabic ? (hour24 < 12 ? "ص" : "م") : hour24 < 12 ? "am" : "pm";
    return `${day}${arabic ? "، " : ", "}${digits(hour, 1)}:${digits(minute, 2)} ${half}`;
  } catch (_) {
    return d.toISOString();
  }
}

/**
 * Customers may attach photos to a booking only when BOOKING_PHOTOS_ENABLED
 * is "true". Off by default (decision, 19 Nov 2026): production has no file
 * storage yet, so photos would be kept inside the database and most phone
 * photos refused for their size. Switch on once storage is configured.
 */
function bookingPhotosEnabled() {
  return String(process.env.BOOKING_PHOTOS_ENABLED || "").trim().toLowerCase() === "true";
}

module.exports = {
  OPEN_STATUSES,
  bookingPhotosEnabled,
  bookingRuleError,
  cleanText,
  resolveBookableService,
  countSlot,
  assertSlotAvailable,
  qatarDayRange,
  fullSlotsForDay,
  formatQatarWhen,
};
