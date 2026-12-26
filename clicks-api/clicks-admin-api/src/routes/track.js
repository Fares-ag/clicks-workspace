/**
 * The driver's tracking page (services/insurerTrackLinks.js): public, no
 * sign-in, no cookies. Mounted at /api/track before any sign-in check.
 *
 *   GET  /api/track/:token          what the page shows
 *   POST /api/track/:token/rating   the driver's rating (0 to 10), once, after the job
 *   POST /api/track/:token/branch   a dealership's driver picks the service centre
 *
 * An unknown, ended or cancelled link all get the same 404.
 */
const express = require("express");
const rateLimit = require("express-rate-limit");
const { withRedisStore } = require("../../../clicks-shared/utils/redisRateLimitStore");
const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");
const track = require("../../../clicks-shared/services/insurerTrackLinks");

const router = express.Router();
const WINDOW_MS = 15 * 60 * 1000;

// Off in tests unless a test switches it on (tests/integration/insurer-track-link).
const skipInTests = () => process.env.NODE_ENV === "test" && process.env.TRACK_RATE_LIMIT_IN_TESTS !== "on";

/**
 * The page asks every 20 seconds while it is open (45 times in 15 minutes);
 * 300 per address leaves room for several phones behind one network.
 */
const readLimiter = rateLimit(
  withRedisStore("track-read", {
    windowMs: WINDOW_MS,
    limit: () => Number(process.env.TRACK_RATE_LIMIT_MAX) || 300,
    standardHeaders: true,
    legacyHeaders: false,
    message: { code: "TOO_MANY", message: "Too many requests. Wait a minute and try again." },
    skip: skipInTests,
  })
);

const rateLimiter = rateLimit(
  withRedisStore("track-rate", {
    windowMs: WINDOW_MS,
    limit: () => Math.min(20, Number(process.env.TRACK_RATE_LIMIT_MAX) || 20),
    standardHeaders: true,
    legacyHeaders: false,
    message: { code: "TOO_MANY", message: "Too many requests. Wait a minute and try again." },
    skip: skipInTests,
  })
);

function noStore(_req, res, next) {
  res.set("Cache-Control", "no-store");
  res.set("Referrer-Policy", "no-referrer");
  next();
}

const ended = (res) => res.status(404).json({ message: track.ENDED });
/** A refusal from the service: its own 4xx status and code; an ended link is the same 404 as an unknown one. */
const refused = (res, err) => (err.status === 404 ? ended(res) : res.status(err.status).json({ code: err.code, message: err.message }));

router.get("/:token", readLimiter, noStore, async (req, res) => {
  try {
    const now = new Date();
    const opened = await track.openLink(req.params.token, now);
    if (!opened) return ended(res);
    const view = track.publicView(opened, now);
    const branch = await track.branchChoiceOf(opened);
    if (branch) view.branch = branch;
    res.json(view);
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Something went wrong on our side. Try again." });
  }
});

router.post("/:token/rating", rateLimiter, noStore, async (req, res) => {
  try {
    const result = await track.rateLink(req.params.token, req.body, new Date());
    res.status(201).json({ message: "Thank you", rating: { given: true }, copied_to_job: result.copied_to_job });
  } catch (err) {
    if (err instanceof track.TrackRefusal) return refused(res, err);
    captureHandledError(err, req);
    res.status(500).json({ message: "Something went wrong on our side. Try again." });
  }
});

router.post("/:token/branch", rateLimiter, noStore, async (req, res) => {
  try {
    const result = await track.chooseBranch(req.params.token, req.body, new Date());
    res.json({ message: "Saved", destination: result.destination });
  } catch (err) {
    if (err instanceof track.TrackRefusal) return refused(res, err);
    captureHandledError(err, req);
    res.status(500).json({ message: "Something went wrong on our side. Try again." });
  }
});

module.exports = router;
