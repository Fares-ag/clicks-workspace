/**
 * What a watch shows (GET /api/watch/state): one small answer with the state
 * of the customer's request, instead of the full session the phone app reads.
 * Both watch apps (Wear OS and Apple Watch) draw their screens from this, so
 * the contract is documented in docs/specs/watch-sos/API.md. Add fields; do
 * not rename or remove them.
 */
const { Job, CustomerVehicle } = require("../models");
const {
  findActiveSos,
  findLiveJob,
  findUnpaidJob,
} = require("../utils/customerBookingGuard");
const { getSupportPhone } = require("./opsSettings");
const countryRegistry = require("./countryRegistry");

/** A technician position older than this gives no arrival time (as in the app). */
const POSITION_STALE_MS = 60 * 1000;
/** Straight line at this speed, as the phone's tracking screen does. */
const ETA_SPEED_KMH = 40;
/** A request that ended this recently is still reported, so the watch can say how. */
const LAST_FINISHED_WINDOW_MS = 10 * 60 * 1000;

function distanceKm(lat1, lng1, lat2, lng2) {
  const rad = (deg) => (deg * Math.PI) / 180;
  const dLat = rad(lat2 - lat1);
  const dLng = rad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function pointOf(geo) {
  const c = geo?.coordinates;
  if (!Array.isArray(c) || c.length !== 2) return null;
  const [lng, lat] = c.map(Number);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat === 0 && lng === 0) return null;
  return { lat, lng };
}

/** Minutes until the technician arrives, or null when it cannot be told. */
function etaMinutes(job, now = new Date()) {
  const technician = job?.assignedTechnician;
  if (!technician || job.job_status !== "en_route") return null;
  const from = pointOf(technician.currentLocation);
  const to = pointOf(job.locationCoordinates);
  if (!from || !to) return null;
  const seenAt = technician.lastLocationAt ? new Date(technician.lastLocationAt) : null;
  if (!seenAt || now.getTime() - seenAt.getTime() > POSITION_STALE_MS) return null;
  const minutes = Math.ceil((distanceKm(from.lat, from.lng, to.lat, to.lng) / ETA_SPEED_KMH) * 60);
  return Math.min(999, Math.max(1, minutes));
}

function technicianOf(job) {
  const t = job?.assignedTechnician;
  if (!t || typeof t !== "object" || !t.firstName) return null;
  const first = String(t.firstName || "").trim();
  const last = String(t.lastName || "").trim();
  return {
    name: `${first} ${last}`.trim(),
    first_name: first,
    phone: t.phone || null,
  };
}

/** The one word the watch switches its screen on. */
function stateOf({ activeSos, liveJob, unpaidJob }) {
  if (liveJob) {
    if (liveJob.inspection_fee?.status === "due") return "fee_due";
    switch (liveJob.job_status) {
      case "pending":
        return "finding";
      case "assigned":
      case "accepted":
        return "assigned";
      case "en_route":
        return "en_route";
      case "arrived":
        return "arrived";
      case "in_progress":
        return "in_progress";
      case "on_hold":
        return "on_hold";
      default:
        return "in_progress";
    }
  }
  if (activeSos) return "finding";
  if (unpaidJob) return "payment_due";
  return "idle";
}

async function lastFinished(customerId, now) {
  const since = new Date(now.getTime() - LAST_FINISHED_WINDOW_MS);
  const job = await Job.findOne({
    customer_id: customerId,
    job_status: { $in: ["completed", "cancelled"] },
    updatedAt: { $gte: since },
  })
    .sort({ updatedAt: -1 })
    .select("job_status updatedAt completed_at")
    .lean();
  if (!job) return null;
  return {
    job_id: String(job._id),
    outcome: job.job_status,
    at: job.completed_at || job.updatedAt,
  };
}

async function vehiclesOf(customerId) {
  const rows = await CustomerVehicle.find({ customer_id: customerId })
    .populate("vehicle_make", "makeName")
    .populate("vehicle_model", "modelName")
    .sort({ createdAt: -1 })
    .limit(20)
    .lean();
  return rows.map((v) => ({
    id: String(v._id),
    name: `${v.vehicle_make?.makeName || ""} ${v.vehicle_model?.modelName || ""}`.trim() || "Car",
    plate: v.plate_number || "",
  }));
}

async function buildWatchState({ customerId, now = new Date() } = {}) {
  const [activeSos, liveJobDoc, unpaidJob, supportPhone, vehicles, finished] = await Promise.all([
    findActiveSos(customerId),
    findLiveJob(customerId),
    findUnpaidJob(customerId),
    getSupportPhone().catch(() => null),
    vehiclesOf(customerId),
    lastFinished(customerId, now),
  ]);
  const liveJob = liveJobDoc
    ? await liveJobDoc.populate({
        path: "assignedTechnician",
        select: "firstName lastName phone currentLocation lastLocationAt",
      })
    : null;

  const state = stateOf({ activeSos, liveJob, unpaidJob });
  let fee = null;
  if (state === "fee_due") {
    const country = await countryRegistry.countryOf(liveJob).catch(() => null);
    fee = {
      amount: Number(liveJob.inspection_fee.amount) || 0,
      currency: country?.currency || "QAR",
    };
  }

  return {
    state,
    sos_id: activeSos ? String(activeSos._id) : null,
    job_id: liveJob ? String(liveJob._id) : unpaidJob ? String(unpaidJob._id) : null,
    technician: technicianOf(liveJob),
    eta_minutes: etaMinutes(liveJob, now),
    fee,
    // An SOS can be withdrawn from the watch only while nobody has taken it.
    can_cancel: !!activeSos && !liveJob,
    can_request: state === "idle" || state === "payment_due",
    support_phone: supportPhone || null,
    vehicles,
    // Shown once when the live request has just gone: "complete" or "cancelled".
    last_finished: state === "idle" || state === "payment_due" ? finished : null,
    server_time: now.toISOString(),
  };
}

module.exports = { buildWatchState, etaMinutes, stateOf, POSITION_STALE_MS };
