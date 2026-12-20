const rateLimit = require("express-rate-limit");
const { withRedisStore } = require("../../../clicks-shared/utils/redisRateLimitStore");

const WINDOW_MS = 15 * 60 * 1000;

/**
 * Strict limiter for admin login.
 * Admin accounts have higher privilege, so use a tighter window.
 * 10 attempts per IP per 15 minutes.
 */
const authLimiter = rateLimit(
  withRedisStore("auth", {
    windowMs: WINDOW_MS,
    max: 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      message: "Too many login attempts from this IP. Please try again after 15 minutes.",
    },
    skip: () => process.env.NODE_ENV === "test",
  })
);

/**
 * Public website contact form. 5 posts per IP per 15 minutes.
 */
const publicContactLimiter = rateLimit(
  withRedisStore("public-contact", {
    windowMs: WINDOW_MS,
    max: 5,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      error: "Too many messages from this network. Please try again later.",
      code: "RATE_LIMITED",
    },
    skip: () => process.env.NODE_ENV === "test",
  })
);

/**
 * Reading a scan in the HR portal calls a paid outside service.
 * 60 readings per HR person per 15 minutes is far above real use.
 */
const documentReadLimiter = rateLimit(
  withRedisStore("hr-document-read", {
    windowMs: WINDOW_MS,
    max: 60,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => `hr:${req.hrUser?._id || "unknown"}`,
    message: {
      code: "TOO_MANY",
      message: "Too many documents read in a short time. Try again in a few minutes, or type the details.",
    },
    skip: () => process.env.NODE_ENV === "test",
  })
);

/**
 * Sanad Parts store sign-in: asking for a text code and typing it. Each phone
 * has its own caps (otpSendGuard) and each code five guesses; this one stops a
 * single network from working through many numbers. Roomier than the staff
 * login, as many phones on a mobile network share one address.
 */
const storeCodeLimiter = rateLimit(
  withRedisStore("store-code", {
    windowMs: WINDOW_MS,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      code: "TOO_MANY",
      message: "Too many tries from this network. Try again in 15 minutes.",
    },
    skip: () => process.env.NODE_ENV === "test",
  })
);

/** Sanad Parts store browsing: far above a person, below a scraper. */
const storeBrowseLimiter = rateLimit(
  withRedisStore("store-browse", {
    windowMs: 60 * 1000,
    max: 300,
    standardHeaders: true,
    legacyHeaders: false,
    message: { code: "TOO_MANY", message: "Too many requests. Wait a minute and try again." },
    skip: () => process.env.NODE_ENV === "test",
  })
);

module.exports = { authLimiter, publicContactLimiter, documentReadLimiter, storeCodeLimiter, storeBrowseLimiter };
