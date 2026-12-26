/**
 * For the link program on the office computer only (tools/phone-link).
 * No staff sign-in: it proves itself with its own key (services/phoneLink.js).
 * It can send calls in and answer a Play request. It can read nothing.
 */
const express = require("express");
const rateLimit = require("express-rate-limit");
const { withRedisStore } = require("../../../clicks-shared/utils/redisRateLimitStore");
const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");
const link = require("../services/phoneLink");

const router = express.Router();
const MAX_WAIT_S = 25;
const MAX_RECORDING_BYTES = 200 * 1024 * 1024;

// Counts refused keys only, so the program itself is never slowed down.
const wrongKeyLimiter = rateLimit(
  withRedisStore("phone-link-key", {
    windowMs: 15 * 60 * 1000,
    max: 20,
    standardHeaders: true,
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    requestWasSuccessful: (_req, res) => res.statusCode !== 401,
    message: { message: "Too many refused attempts. Try again in 15 minutes." },
    skip: () => process.env.NODE_ENV === "test",
  })
);

router.use(wrongKeyLimiter, (req, res, next) => {
  if (!link.configured()) return res.status(404).json({ message: "The phone link is not switched on in Sanad." });
  if (!link.keyMatches(req.headers["x-phone-link-key"])) {
    return res.status(401).json({ message: "This computer's key is not accepted by Sanad." });
  }
  link.seen();
  res.set("Cache-Control", "no-store");
  return next();
});

const handle = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (err) {
    captureHandledError(err, req);
    if (!res.headersSent) res.status(500).json({ message: "Sanad could not do that. Try again." });
  }
};

router.post("/hello", handle(async (_req, res) => res.json({ ok: true, country: link.linkCountryCode() })));

router.post("/live", handle(async (req, res) => {
  await link.setLive(req.body?.calls);
  res.json({ ok: true });
}));

router.post("/calls", handle(async (req, res) => {
  res.json({ saved: await link.saveCalls(req.body?.calls, req.body?.utcOffset) });
}));

router.get("/next", handle(async (req, res) => {
  const seconds = Math.min(MAX_WAIT_S, Math.max(0, Number(req.query.wait) || 0));
  const play = await link.nextPlay(seconds * 1000, res);
  if (res.writableEnded || res.destroyed) return;
  res.json({ play: play || null });
}));

router.post("/recordings/:playId", handle(async (req, res) => {
  const length = Number(req.headers["content-length"]) || 0;
  if (length > MAX_RECORDING_BYTES) return res.status(413).json({ message: "Too large" });
  const taken = link.deliverRecording(req.params.playId, req, { type: "audio/wav", length });
  if (!taken) return res.status(410).json({ message: "Nobody is waiting for it any more" });
  // Answer once the person has all of it, or has left.
  const done = () => !res.headersSent && res.json({ ok: true });
  req.on("end", done);
  req.on("close", done);
  return undefined;
}));

router.post("/recordings/:playId/none", handle(async (req, res) => {
  link.failRecording(req.params.playId, String(req.body?.reason || "failed").slice(0, 40));
  res.json({ ok: true });
}));

module.exports = router;
