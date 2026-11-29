const express = require("express");
const mongoose = require("mongoose");
const router = express.Router();
const sosController = require("../controllers/sosController");
const { authenticate } = require("../middleware/auth");
const { authenticateInternal } = require("../middleware/internalAuth");
const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");

// Customer routes - get history
router.get("/", authenticate(["customer"]), sosController.getSOSRequests);

// Technician routes - get history (static path before /:id)
router.get("/technician/history", authenticate(["technician"]), sosController.getTechnicianSOSRequests);

// How each refusal of POST /api/sos is answered. Anything not listed is 409:
// the request is understood but cannot be accepted as things stand.
const CREATE_SOS_STATUS = {
  SOS_LOCATION_REQUIRED: 422,
  SOS_VEHICLE_REQUIRED: 422,
  SOS_VEHICLE_NOT_FOUND: 404,
  OUTSIDE_COVERAGE: 422,
  SERVICE_NOT_AVAILABLE_IN_AREA: 422,
  COUNTRY_INACTIVE: 422,
  SOS_THROTTLED: 429,
  LAUNCH_PUBLIC_SOS_OFF: 503,
  SOS_CREATE_FAILED: 500,
};

// The customer creates an SOS over plain HTTP: a watch (Wear OS, Apple Watch),
// or the app when its socket is down. It runs the same handler as the
// `createSOS` socket event, so the rules and the answers are the same, and
// the customer's other devices and dispatch hear about it the same way.
// Send the same client_request_id again after a lost answer: it resolves to
// the request already made, never a second one.
router.post("/", authenticate(["customer"]), async (req, res) => {
  try {
    const createSosOverHttp = req.app.get("createSosOverHttp");
    if (typeof createSosOverHttp !== "function") {
      return res
        .status(503)
        .json({ ok: false, message: "Socket service not initialized", code: "SERVICE_UNAVAILABLE" });
    }
    const answer = await createSosOverHttp({ user: req.user, body: req.body });
    if (answer?.ok) return res.status(answer.duplicate ? 200 : 201).json(answer);
    const code = answer?.code || "SOS_CREATE_FAILED";
    res.status(CREATE_SOS_STATUS[code] || 409).json({ ...answer, ok: false, code });
  } catch (error) {
    console.error("Error creating SOS over HTTP:", error);
    captureHandledError(error, req);
    res.status(500).json({ ok: false, message: "Failed to create SOS request", code: "SOS_CREATE_FAILED" });
  }
});

// The customer cancels their own SOS over plain HTTP. The app normally sends
// `cancelSOS` on its socket; this is what it falls back to when the socket is
// down, so a customer on a bad connection is not left unable to cancel. Same
// rule and same answers as the socket event.
router.post("/:id/cancel", authenticate(["customer"]), async (req, res) => {
  try {
    const cancelSosByCustomer = req.app.get("cancelSosByCustomer");
    if (typeof cancelSosByCustomer !== "function") {
      return res
        .status(503)
        .json({ message: "Socket service not initialized", code: "SERVICE_UNAVAILABLE" });
    }
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(409).json({
        message: "SOS cannot be cancelled at this stage",
        code: "SOS_NOT_CANCELLABLE",
      });
    }
    const result = await cancelSosByCustomer({
      sosId: req.params.id,
      user: req.user,
      reason: req.body?.reason,
    });
    if (!result.ok) return res.status(result.status).json(result.payload);
    res.json({ ok: true, ...result.payload });
    result.announce();
  } catch (error) {
    console.error("Error cancelling SOS:", error);
    captureHandledError(error, req);
    res.status(500).json({ message: "Failed to cancel SOS", error: error.message });
  }
});

// Notify schedule / close outcomes (admin-api after SOS schedule or not-a-job)
router.post("/notify-outcome", authenticateInternal, async (req, res) => {
  try {
    const { sos_id, customer_id, event, payload } = req.body || {};
    if (!sos_id || !customer_id || !event) {
      return res.status(400).json({
        message: "sos_id, customer_id and event are required",
      });
    }
    const notifySosOutcome = req.app.get("notifySosOutcome");
    if (!notifySosOutcome) {
      return res.status(500).json({ message: "Socket service not initialized" });
    }
    await notifySosOutcome({ sos_id, customer_id, event, payload });
    res.json({ message: "Outcome notified" });
  } catch (error) {
    console.error("Error notifying SOS outcome:", error);
    captureHandledError(error, req);
    res.status(500).json({
      message: "Failed to notify outcome",
      error: error.message,
    });
  }
});

// Job cancelled from the admin API (POST /api/jobs/:id/cancel): tell the
// technician and refresh them on the Live Map. The customer is told by the
// shared cancelJob itself (notifyCustomer); `customer_id` is accepted for
// older admin builds and goes through the same deduped notifier.
router.post("/notify-job-cancelled", authenticateInternal, async (req, res) => {
  try {
    const {
      job_id,
      customer_id,
      technician_id,
      technician_status,
      payload,
    } = req.body || {};
    if (!job_id) {
      return res.status(400).json({ message: "job_id is required" });
    }
    const data = { job_id: String(job_id), status: "cancelled", ...(payload || {}) };
    const notifyCustomer = req.app.get("notifyCustomerJobEvent");
    const notifyTech = req.app.get("notifyTechnicianJobEvent");
    const notifyPresence = req.app.get("notifyAdminTechnicianPresence");
    if (customer_id && typeof notifyCustomer === "function") {
      // Deduped per job: a no-op when cancelJob already notified.
      await notifyCustomer(String(customer_id), "jobCancelled", data);
    }
    if (technician_id && typeof notifyTech === "function") {
      await notifyTech(String(technician_id), "jobCancelled", data);
    }
    if (technician_id && technician_status && typeof notifyPresence === "function") {
      await notifyPresence(String(technician_id), String(technician_status));
    }
    res.json({ message: "Cancellation notified" });
  } catch (error) {
    console.error("Error notifying job cancellation:", error);
    captureHandledError(error, req);
    res.status(500).json({
      message: "Failed to notify cancellation",
      error: error.message,
    });
  }
});

// Notify claim / in_call (called from admin-api after REST claim)
router.post("/notify-claim", authenticateInternal, async (req, res) => {
  try {
    const { sos_id, admin_id, customer_id } = req.body;
    if (!sos_id) {
      return res.status(400).json({ message: "sos_id is required" });
    }
    const notifySosClaimed = req.app.get("notifySosClaimed");
    if (!notifySosClaimed) {
      return res.status(500).json({ message: "Socket service not initialized" });
    }
    await notifySosClaimed({ sos_id, admin_id, customer_id });
    res.json({ message: "Claim notified" });
  } catch (error) {
    console.error("Error notifying SOS claim:", error);
    captureHandledError(error, req);
    res.status(500).json({ message: "Failed to notify claim", error: error.message });
  }
});

// Previous technician unassigned (admin job reassignment)
router.post("/notify-job-reassigned", authenticateInternal, async (req, res) => {
  try {
    const { job_id, previous_technician_id, reason } = req.body;
    if (!job_id || !previous_technician_id) {
      return res.status(400).json({
        message: "job_id and previous_technician_id are required",
      });
    }
    const notifyJobReassigned = req.app.get("notifyJobReassigned");
    if (!notifyJobReassigned) {
      return res.status(500).json({ message: "Socket service not initialized" });
    }
    await notifyJobReassigned(job_id, previous_technician_id, { reason });
    res.json({ message: "Reassignment notified" });
  } catch (error) {
    console.error("Error notifying job reassignment:", error);
    captureHandledError(error, req);
    res.status(500).json({
      message: "Failed to notify reassignment",
      error: error.message,
    });
  }
});

// The office changed a job the technician holds (a hold approved or refused,
// a job taken off hold). The technician's app is told at once and reads the
// job again; without this it found out at its next 45-second refresh.
router.post("/notify-job-updated", authenticateInternal, async (req, res) => {
  try {
    const { job_id, technician_id, reason } = req.body || {};
    if (!job_id || !technician_id) {
      return res.status(400).json({ message: "job_id and technician_id are required" });
    }
    // The technician's list of jobs is kept for a few seconds; drop it so
    // the app's refresh reads the job as it is now.
    const { deletePayloadCacheKey } = require("../../../clicks-shared/utils/payloadCache");
    await deletePayloadCacheKey(`clicks:tech:payload:session:${technician_id}`).catch(() => {});
    const notifyTechnicianJobEvent = req.app.get("notifyTechnicianJobEvent");
    if (!notifyTechnicianJobEvent) {
      return res.status(500).json({ message: "Socket service not initialized" });
    }
    await notifyTechnicianJobEvent(String(technician_id), "jobUpdated", {
      job_id: String(job_id),
      reason: reason ? String(reason).slice(0, 60) : "",
    });
    // And a push, for an app that is in the background (the socket only
    // reaches an open app). Never holds up the answer.
    try {
      const Technician = require("../../../clicks-shared/models/Technician");
      const tech = await Technician.findById(technician_id).select("fcm_token").lean();
      if (tech?.fcm_token) {
        const { sendJobUpdatedPush } = require("../services/fcmService");
        sendJobUpdatedPush(tech, { job_id, reason }).catch(() => {});
      }
    } catch (pushErr) {
      console.error("[notify-job-updated] push failed:", pushErr.message);
    }
    res.json({ message: "Technician told" });
  } catch (error) {
    console.error("Error notifying job update:", error);
    captureHandledError(error, req);
    res.status(500).json({ message: "Failed to notify job update" });
  }
});

// Notify technician endpoint (called from admin-api after job creation)
router.post("/notify-technician", authenticateInternal, async (req, res) => {
  try {
    const { job_id } = req.body;

    if (!job_id) {
      return res.status(400).json({ message: "job_id is required" });
    }

    // Get the notify function from app
    const notifyAssignedTechnician = req.app.get("notifyAssignedTechnician");

    if (!notifyAssignedTechnician) {
      console.error("notifyAssignedTechnician function not found");
      return res.status(500).json({ message: "Socket service not initialized" });
    }

    await notifyAssignedTechnician(job_id);

    res.json({ message: "Technician notified successfully" });
  } catch (error) {
    console.error("Error notifying technician:", error);
    captureHandledError(error, req);
    res.status(500).json({ message: "Failed to notify technician", error: error.message });
  }
});

// Notify admins of a new business-portal lead (called from admin-api after portal create)
router.post("/notify-business-lead", authenticateInternal, async (req, res) => {
  try {
    const payload = req.body;
    if (!payload?.lead_id) {
      return res.status(400).json({ message: "lead_id is required" });
    }
    const notifyAdminBusinessLead = req.app.get("notifyAdminBusinessLead");
    if (!notifyAdminBusinessLead) {
      return res.status(500).json({ message: "Socket service not initialized" });
    }
    notifyAdminBusinessLead(payload);
    res.json({ message: "Admins notified" });
  } catch (error) {
    console.error("Error notifying business lead:", error);
    captureHandledError(error, req);
    res.status(500).json({
      message: "Failed to notify business lead",
      error: error.message,
    });
  }
});

// Legacy alias — older admin-api builds may still call this after creating a job
router.post("/notify-business-job", authenticateInternal, async (req, res) => {
  try {
    const payload = req.body;
    if (!payload?.job_id && !payload?.lead_id) {
      return res.status(400).json({ message: "job_id or lead_id is required" });
    }
    const notifyAdminBusinessLead = req.app.get("notifyAdminBusinessLead");
    const notifyAdminBusinessJob = req.app.get("notifyAdminBusinessJob");
    if (payload.lead_id && notifyAdminBusinessLead) {
      notifyAdminBusinessLead(payload);
    } else if (notifyAdminBusinessJob) {
      notifyAdminBusinessJob(payload);
    } else {
      return res.status(500).json({ message: "Socket service not initialized" });
    }
    res.json({ message: "Admins notified" });
  } catch (error) {
    console.error("Error notifying business job:", error);
    captureHandledError(error, req);
    res.status(500).json({
      message: "Failed to notify business job",
      error: error.message,
    });
  }
});

// Parametric routes last
router.get("/:id", authenticate(["customer", "technician"]), sosController.getSOSRequestById);

module.exports = router;
