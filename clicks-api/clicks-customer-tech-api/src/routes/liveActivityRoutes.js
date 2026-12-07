/**
 * The customer's iPhone registers the push token of each SOS Live Activity,
 * so the server can update it (services/liveActivityPush). Registering works
 * whether or not LIVE_ACTIVITY_PUSH_ENABLED is on; only sending is gated.
 */
const express = require("express");
const mongoose = require("mongoose");
const router = express.Router();
const { authenticate } = require("../middleware/auth");
const { LiveActivityToken } = require("../../../clicks-shared/models");
const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");

const TOKEN_RE = /^[0-9a-fA-F]{16,400}$/;
const ACTIVITY_RE = /^[A-Za-z0-9-]{1,128}$/;

function optionalObjectId(value) {
  if (value == null || value === "") return null;
  return mongoose.isValidObjectId(value) ? String(value) : undefined;
}

// POST /api/live-activities
// { activity_id, push_token, apns_environment?, sos_id?, job_id?, plate? }
router.post("/", authenticate(["customer"]), async (req, res) => {
  try {
    const body = req.body || {};
    const activityId = typeof body.activity_id === "string" ? body.activity_id.trim() : "";
    const pushToken = typeof body.push_token === "string" ? body.push_token.trim() : "";
    if (!ACTIVITY_RE.test(activityId) || !TOKEN_RE.test(pushToken)) {
      return res.status(400).json({
        ok: false,
        code: "LIVE_ACTIVITY_INVALID",
        message: "activity_id and a hex push_token are required",
      });
    }
    const sosId = optionalObjectId(body.sos_id);
    const jobId = optionalObjectId(body.job_id);
    if (sosId === undefined || jobId === undefined) {
      return res.status(400).json({
        ok: false,
        code: "LIVE_ACTIVITY_INVALID",
        message: "sos_id and job_id must be ids",
      });
    }
    const environment = body.apns_environment === "development" ? "development" : "production";
    const plate = typeof body.plate === "string" ? body.plate.trim().slice(0, 32) : "";

    await LiveActivityToken.updateOne(
      { customer_id: req.user.id, activity_id: activityId },
      {
        $set: {
          push_token: pushToken.toLowerCase(),
          apns_environment: environment,
          ...(sosId ? { sos_id: sosId } : {}),
          ...(jobId ? { job_id: jobId } : {}),
          ...(plate ? { plate } : {}),
          ended_at: null,
        },
      },
      { upsert: true }
    );
    res.json({ ok: true });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ ok: false, code: "LIVE_ACTIVITY_SAVE_FAILED", message: "Could not save" });
  }
});

// DELETE /api/live-activities/:activityId (the activity ended on the phone)
router.delete("/:activityId", authenticate(["customer"]), async (req, res) => {
  try {
    const activityId = String(req.params.activityId || "");
    if (!ACTIVITY_RE.test(activityId)) {
      return res.status(400).json({ ok: false, code: "LIVE_ACTIVITY_INVALID" });
    }
    await LiveActivityToken.updateOne(
      { customer_id: req.user.id, activity_id: activityId, ended_at: null },
      { $set: { ended_at: new Date() } }
    );
    res.json({ ok: true });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ ok: false, code: "LIVE_ACTIVITY_SAVE_FAILED" });
  }
});

module.exports = router;
