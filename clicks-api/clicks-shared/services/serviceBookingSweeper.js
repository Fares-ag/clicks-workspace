/**
 * Two things nobody did for a service booking before:
 *
 *   1. remind the customer ahead of a scheduled booking;
 *   2. tell staff again when a booking has waited too long without a job
 *      (SOS requests already escalate; bookings just sat there).
 *
 * Both run on one instance at a time (ops lease) and mark the booking first,
 * so a retry or a second replica cannot send the same message twice. The
 * timings come from the `service_booking` ops setting; 0 switches one off.
 */
const ServiceRequest = require("../models/ServiceRequest");
const { acquireLease } = require("./opsLease");
const { getServiceBooking } = require("./opsSettings");
const { notifyCustomerSafe } = require("./notifyCustomer");
const { OPEN_STATUSES, formatQatarWhen } = require("./serviceBooking");

const SWEEP_LEASE = "bookings:sweep";
const DEFAULT_INTERVAL_MS = 60 * 1000;
const MINUTE_MS = 60 * 1000;
/** A reminder right after booking says nothing new: skip it. */
const REMINDER_MIN_GAP_MS = 30 * MINUTE_MS;
/** Bookings older than this are not chased: a first deploy must not page for
 *  every request that was already sitting there. */
const UNANSWERED_MAX_AGE_MS = 12 * 60 * MINUTE_MS;

/**
 * Remind customers whose scheduled booking starts within the reminder window.
 * @returns {Promise<{reminded: number, skipped: number}>}
 */
async function sendDueReminders({ now = new Date(), notify = notifyCustomerSafe } = {}) {
  const { reminder_minutes: minutes } = await getServiceBooking();
  if (!minutes) return { reminded: 0, skipped: 0 };
  const windowMs = minutes * MINUTE_MS;

  const due = await ServiceRequest.find({
    timing: "scheduled",
    status: { $in: OPEN_STATUSES },
    reminder_sent_at: null,
    scheduled_for: { $gt: now, $lte: new Date(now.getTime() + windowMs) },
  })
    .sort({ scheduled_for: 1 })
    .limit(100)
    .lean();

  let reminded = 0;
  let skipped = 0;
  // The time in the message is on the booking's own market clock: an Egypt
  // booking is reminded in Cairo time (18 Dec 2026). One lookup per market.
  const zones = new Map();
  const zoneOf = async (code) => {
    const key = String(code || "QA").toUpperCase();
    if (!zones.has(key)) {
      const { getCountry } = require("./countryRegistry");
      const country = await getCountry(key).catch(() => null);
      zones.set(key, country?.timezone || "Asia/Qatar");
    }
    return zones.get(key);
  };
  for (const sr of due) {
    // Mark first: whoever wins this write is the only one who sends.
    const claim = await ServiceRequest.updateOne(
      { _id: sr._id, reminder_sent_at: null, status: { $in: OPEN_STATUSES } },
      { $set: { reminder_sent_at: now } }
    );
    if (claim.modifiedCount !== 1) continue;

    const bookedAt = sr.rescheduled_at || sr.createdAt || now;
    const lead = new Date(sr.scheduled_for).getTime() - new Date(bookedAt).getTime();
    if (lead < windowMs + REMINDER_MIN_GAP_MS) {
      skipped += 1;
      continue;
    }

    const zone = await zoneOf(sr.countryCode);
    await notify(
      sr.customer_id,
      "bookingReminder",
      {
        service_request_id: sr._id,
        job_id: sr.job_id || "",
        service_type: sr.service_type,
        scheduled_for: sr.scheduled_for,
        when: formatQatarWhen(sr.scheduled_for, "en-GB", zone),
        when_ar: formatQatarWhen(sr.scheduled_for, "ar", zone),
      },
      { dedupeKey: `bookingReminder:${sr._id}:${new Date(sr.scheduled_for).getTime()}` }
    );
    reminded += 1;
  }
  return { reminded, skipped };
}

/**
 * Tell staff again about bookings that still have no job after the waiting
 * time. `alertAdmins(serviceRequestDoc, waitingMinutes)` does the telling.
 * @returns {Promise<{alerted: number}>}
 */
async function alertUnansweredBookings({ now = new Date(), alertAdmins } = {}) {
  const { unanswered_minutes: minutes } = await getServiceBooking();
  if (!minutes || typeof alertAdmins !== "function") return { alerted: 0 };

  const waiting = await ServiceRequest.find({
    status: "pending",
    job_id: null,
    unanswered_alerted_at: null,
    createdAt: {
      $lte: new Date(now.getTime() - minutes * MINUTE_MS),
      $gte: new Date(now.getTime() - UNANSWERED_MAX_AGE_MS),
    },
  })
    .sort({ createdAt: 1 })
    .limit(20)
    .lean();

  let alerted = 0;
  for (const sr of waiting) {
    const claim = await ServiceRequest.updateOne(
      { _id: sr._id, unanswered_alerted_at: null, status: "pending" },
      { $set: { unanswered_alerted_at: now } }
    );
    if (claim.modifiedCount !== 1) continue;
    const waitingMinutes = Math.max(
      minutes,
      Math.round((now.getTime() - new Date(sr.createdAt).getTime()) / MINUTE_MS)
    );
    try {
      await alertAdmins(sr, waitingMinutes);
      alerted += 1;
    } catch (err) {
      console.error("[bookings] unanswered alert failed:", err.message);
    }
  }
  return { alerted };
}

/** One pass of both checks. Tests call this directly. */
async function runServiceBookingSweep(options = {}) {
  const reminders = await sendDueReminders(options);
  const unanswered = await alertUnansweredBookings(options);
  return { ...reminders, ...unanswered };
}

/**
 * Every `intervalMs` (default 1 min), on whichever instance holds the lease.
 * The lease covers the interval and is not released after a tick.
 */
function startServiceBookingSweeper({
  intervalMs = DEFAULT_INTERVAL_MS,
  alertAdmins,
  runImmediately = false,
} = {}) {
  const handle = { interval: null, stopped: false, inFlight: null };

  const tick = async () => {
    if (handle.stopped || handle.inFlight) return;
    handle.inFlight = (async () => {
      try {
        const lease = await acquireLease(SWEEP_LEASE, Math.max(1000, intervalMs - 5000));
        if (!lease) return;
        const summary = await runServiceBookingSweep({ alertAdmins });
        if (summary.reminded || summary.alerted) {
          console.log(JSON.stringify({ level: "info", msg: "booking_sweep", ...summary }));
        }
      } catch (err) {
        console.error("[bookings] sweep tick failed:", err.message);
      }
    })();
    try {
      await handle.inFlight;
    } finally {
      handle.inFlight = null;
    }
  };

  if (runImmediately) tick();
  handle.interval = setInterval(tick, intervalMs);
  handle.interval.unref?.();
  handle.tick = tick;
  return handle;
}

async function stopServiceBookingSweeper(handle) {
  if (!handle) return;
  handle.stopped = true;
  if (handle.interval) {
    clearInterval(handle.interval);
    handle.interval = null;
  }
  if (handle.inFlight) {
    try {
      await handle.inFlight;
    } catch {
      /* already logged */
    }
  }
}

module.exports = {
  SWEEP_LEASE,
  sendDueReminders,
  alertUnansweredBookings,
  runServiceBookingSweep,
  startServiceBookingSweeper,
  stopServiceBookingSweeper,
};
