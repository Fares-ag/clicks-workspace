/**
 * Office phone calls for signed-in staff: the caller card, the short list of
 * missed calls on Leads, and the calls of a lead or job with their recordings.
 *
 * Dispatch sees the calls. Only Admins, Country GMs and Super Admins may
 * listen, and every listen is written to the activity log.
 */
const express = require("express");
const { pipeline } = require("node:stream");
const authenticateToken = require("../middleware/auth");
const { requireOps, requireFullAdmin, FULL_ACCESS } = require("../middleware/rbac");
const { guardCountry } = require("../middleware/countryGuard");
const { recordAudit } = require("../utils/auditLog");
const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");
const PhoneCall = require("../../../clicks-shared/models/PhoneCall");
const link = require("../services/phoneLink");

const router = express.Router();
// A row of another market named in the address is refused (403).
router.param("leadId", guardCountry(require("../../../clicks-shared/models/Lead")));
router.param("jobId", guardCountry(require("../../../clicks-shared/models/Job")));

const OFF = { enabled: false };

const NO_RECORDING = {
  offline: "The office computer that reaches the phone system is not answering. Check that it is on.",
  slow: "The phone system took too long. Try again.",
  "not-recorded": "This call was not recorded.",
  "storage-full": "Not recorded: the phone system's storage was full.",
  "storage-missing": "Not recorded: the phone system's storage was not connected.",
  deleted: "The recording has been deleted from the phone system.",
  "file-missing": "The recording is no longer on the phone system.",
};

const handle = (fn) => async (req, res) => {
  try {
    res.set("Cache-Control", "no-store");
    await fn(req, res);
  } catch (err) {
    captureHandledError(err, req);
    if (!res.headersSent) res.status(500).json({ message: "The calls could not be loaded" });
  }
};

router.get("/live", authenticateToken, requireOps, handle(async (req, res) => {
  if (!link.enabledFor(req.country)) return res.json(OFF);
  return res.json({ enabled: true, online: link.online(), call: await link.liveCard() });
}));

router.get("/missed", authenticateToken, requireOps, handle(async (req, res) => {
  if (!link.enabledFor(req.country)) return res.json({ ...OFF, calls: [] });
  return res.json({ enabled: true, calls: await link.missedCalls() });
}));

router.post("/missed/clear", authenticateToken, requireOps, handle(async (req, res) => {
  const phone = String(req.body?.phone || "").trim();
  if (!link.enabledFor(req.country) || !/^\+\d{7,15}$/.test(phone)) {
    return res.status(400).json({ message: "Which number?" });
  }
  return res.json({ cleared: await link.clearMissed(phone, req.user.id) });
}));

function present(call, insurerCase) {
  const answered = call.status === "answered";
  return {
    id: call._id,
    direction: call.direction,
    answered,
    at: call.started_at,
    seconds: call.talk_seconds || 0,
    extension: call.extension || "",
    hasRecording: Boolean(call.has_recording) && !insurerCase,
    note: insurerCase && call.has_recording
      ? "Insurer's case: recording not opened here"
      : answered && !call.has_recording
        ? NO_RECORDING[call.no_recording_reason] || "No recording."
        : "",
  };
}

const list = (kind, param) => handle(async (req, res) => {
  if (!link.enabledFor(req.country)) return res.json({ ...OFF, calls: [] });
  const found = await link.callsFor(kind, req.params[param]);
  if (!found) return res.status(404).json({ message: `${kind === "job" ? "Job" : "Lead"} not found` });
  return res.json({
    enabled: true,
    canListen: FULL_ACCESS.has(req.user.role),
    calls: found.calls.map((c) => present(c, found.insurerCase)),
  });
});

const play = (kind, param) => handle(async (req, res) => {
  if (!link.enabledFor(req.country)) return res.status(404).json({ message: "Not found" });
  const found = await link.callsFor(kind, req.params[param]);
  const call = found?.calls.find((c) => c._id === req.params.callId);
  if (!call) return res.status(404).json({ message: "This call is not part of it" });
  if (found.insurerCase) {
    return res.status(403).json({ message: "Recordings of insurers' cases are not opened here", code: "INSURER_RECORDING" });
  }
  if (!call.has_recording) {
    return res.status(404).json({ message: NO_RECORDING[call.no_recording_reason] || "There is no recording." });
  }
  await recordAudit({
    req,
    action: "call.listen",
    entityType: kind,
    entityId: req.params[param],
    changes: { call: call._id, started_at: call.started_at },
  });

  const got = await link.requestRecording(call);
  if (got.error) {
    // Gone from the phone system for good: say so on the page from now on.
    if (["deleted", "file-missing", "not-recorded"].includes(got.reason)) {
      await PhoneCall.updateOne({ _id: call._id }, { $set: { has_recording: false, no_recording_reason: got.reason } });
    }
    return res.status(got.error).json({ message: NO_RECORDING[got.reason] || "The recording could not be fetched. Try again." });
  }
  // no-transform keeps the compression layer from holding the audio back.
  res.set({ "Content-Type": got.type, "Cache-Control": "no-store, no-transform" });
  if (got.length) res.set("Content-Length", String(got.length));
  return pipeline(got.stream, res, () => {});
});

router.get("/lead/:leadId", authenticateToken, requireOps, list("lead", "leadId"));
router.get("/job/:jobId", authenticateToken, requireOps, list("job", "jobId"));
router.get("/lead/:leadId/:callId/recording", authenticateToken, requireFullAdmin, play("lead", "leadId"));
router.get("/job/:jobId/:callId/recording", authenticateToken, requireFullAdmin, play("job", "jobId"));

module.exports = router;
