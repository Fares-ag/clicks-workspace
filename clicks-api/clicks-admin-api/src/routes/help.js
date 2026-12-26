/**
 * A covered car's QR sticker (controllers/carStickersController.js): public,
 * no sign-in, no cookies. Mounted at /api/help before any sign-in check.
 *
 *   GET  /api/help/:code              the car and whether it is covered
 *   POST /api/help/:code              ask for help
 *   GET  /api/help/request/:secret    how the request is going (the phone that sent it)
 */
const express = require("express");
const rateLimit = require("express-rate-limit");
const { withRedisStore } = require("../../../clicks-shared/utils/redisRateLimitStore");
const stickers = require("../controllers/carStickersController");

const router = express.Router();
const WINDOW_MS = 15 * 60 * 1000;
// Off in tests unless a test switches it on (tests/integration/car-stickers).
const skipInTests = () => process.env.NODE_ENV === "test" && process.env.HELP_RATE_LIMIT_IN_TESTS !== "on";

const limiter = (name, most) =>
  rateLimit(
    withRedisStore(name, {
      windowMs: WINDOW_MS,
      limit: most,
      standardHeaders: true,
      legacyHeaders: false,
      message: { code: "TOO_MANY", message: "Too many requests. Wait a minute and try again." },
      skip: skipInTests,
    })
  );
// The page asks every 20 seconds while a request is open; phones may share one address.
const readLimiter = limiter("help-read", 300);
const sendLimiter = limiter("help-send", 10);

router.use((_req, res, next) => {
  res.set("Cache-Control", "no-store");
  res.set("Referrer-Policy", "no-referrer");
  next();
});

router.get("/request/:secret", readLimiter, stickers.readRequest);
router.get("/:code", readLimiter, stickers.viewSticker);
router.post("/:code", sendLimiter, stickers.askForHelp);

module.exports = router;
