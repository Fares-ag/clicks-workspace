/**
 * The customer's side of the free inspection: see the time staff offered,
 * confirm it (which creates the booking), or ask for another time.
 * The rules live in clicks-shared/services/freeInspection.js.
 */
const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");
const freeInspection = require("../../../clicks-shared/services/freeInspection");
const { mapServiceRequest } = require("./serviceRequestController");

/** A rule that refused (4xx, with its code) or a fault (500, reported). */
function refusal(err, fallback) {
  const status = Number(err?.status);
  if (status >= 400 && status < 500) {
    return { status, body: { error: err.message || fallback, code: err.code } };
  }
  console.error(`${fallback}:`, err?.message);
  return { status: 500, body: { error: fallback } };
}

/** GET /api/free-inspection — the open offer, or null. */
async function getFreeInspection(req, res) {
  try {
    res.json({ free_inspection: await freeInspection.customerView(req.user.id) });
  } catch (err) {
    const out = refusal(err, "Could not load the free inspection");
    if (out.status >= 500) captureHandledError(err, req);
    res.status(out.status).json(out.body);
  }
}

/**
 * POST /api/free-inspection/confirm
 *   { latitude, longitude, address?, location_source?, customer_vehicle_id? }
 * The customer accepts the offered time and says where to come. From here it
 * is an ordinary scheduled booking: staff are alerted and a lead is waiting
 * for the job dispatcher.
 */
async function confirmFreeInspection(req, res) {
  try {
    const body = req.body || {};
    const { inspection, serviceRequest, created } = await freeInspection.confirm({
      customerId: String(req.user.id),
      latitude: body.latitude,
      longitude: body.longitude,
      address: body.address,
      locationSource: body.location_source,
      vehicleId: body.customer_vehicle_id || null,
    });
    // The alert to staff opens the booking's lead ("Open lead").
    const payload = mapServiceRequest(serviceRequest, { leadId: inspection?.lead_id });
    if (created) {
      const notify = req.app.get("notifyAdminServiceRequest");
      if (typeof notify === "function") notify(payload);
    }
    res.status(created ? 201 : 200).json({
      message: "Free inspection confirmed",
      service_request: payload,
      free_inspection: null,
    });
  } catch (err) {
    const out = refusal(err, "Could not confirm the free inspection");
    if (out.status >= 500) captureHandledError(err, req);
    res.status(out.status).json(out.body);
  }
}

/**
 * POST /api/free-inspection/request-time  { preferred_for, note? }
 * The offered time does not suit; staff get the customer's preferred time and
 * come back with a new offer.
 */
async function requestAnotherTime(req, res) {
  try {
    await freeInspection.requestAnotherTime({
      customerId: String(req.user.id),
      preferredFor: req.body?.preferred_for,
      note: req.body?.note,
    });
    res.json({
      message: "We will come back to you with a new time",
      free_inspection: await freeInspection.customerView(req.user.id),
    });
  } catch (err) {
    const out = refusal(err, "Could not send your preferred time");
    if (out.status >= 500) captureHandledError(err, req);
    res.status(out.status).json(out.body);
  }
}

module.exports = { getFreeInspection, confirmFreeInspection, requestAnotherTime };
