const jwt = require("jsonwebtoken");
const { Customer, Technician } = require("../../../clicks-shared/models");
const { claimVersion, tokenVersionOf } = require("../utils/customerToken");
const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");
const {
  getCountry,
  countryCodeOf,
  DEFAULT_COUNTRY_CODE,
} = require("../../../clicks-shared/services/countryRegistry");
const { continueInCountryScope } = require("../../../clicks-shared/utils/countryContext");

/** How long a technician sign-in lasts, from login or from its renewal. */
const TECHNICIAN_TOKEN_LIFETIME = "7d";
/** A technician token older than this is renewed on its next request. */
const TECHNICIAN_TOKEN_RENEW_AFTER_MS = 24 * 60 * 60 * 1000;

/**
 * The technician sign-in token. Login and renewal both mint it here, so a
 * renewed token is exactly what login would hand out: same claims (id, role,
 * the market they were hired into), same lifetime, same secret.
 */
function signTechnicianToken(technician) {
  return jwt.sign(
    {
      id: technician._id,
      role: "technician",
      countryCode: countryCodeOf(technician),
    },
    process.env.JWT_SECRET,
    { expiresIn: TECHNICIAN_TOKEN_LIFETIME }
  );
}

/**
 * Sliding sign-in for technicians. Tokens last 7 days and the app has no
 * refresh call, so every technician was signed out once a week, mid-shift.
 * A valid token more than a day old gets a fresh one in X-Refreshed-Token,
 * which the app stores. Never fails the request: without a new token it goes
 * on with the one it has.
 */
async function renewTechnicianTokenIfOld(decoded, req, res) {
  const issuedAtMs = Number(decoded.iat) * 1000;
  if (!Number.isFinite(issuedAtMs)) return;
  if (Date.now() - issuedAtMs <= TECHNICIAN_TOKEN_RENEW_AFTER_MS) return;
  try {
    const technician = await Technician.findById(decoded.id)
      .select("countryCode isActive")
      .lean();
    // Login refuses a deactivated account, so renewal does too.
    if (!technician || technician.isActive === false) return;
    res.setHeader("X-Refreshed-Token", signTechnicianToken(technician));
  } catch (err) {
    if (err?.name !== "CastError") captureHandledError(err, req);
  }
}

const authenticate = (roles = []) => {
  return async (req, res, next) => {
    if (!process.env.JWT_SECRET) {
      return res.status(503).json({ error: "Auth not configured", code: "AUTH_NOT_CONFIGURED" });
    }
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return res.status(401).json({ error: "No token provided", code: "TOKEN_MISSING" });
    }
    const token = authHeader.split(" ")[1];
    let decoded;
    try {
      decoded = jwt.verify(token, process.env.JWT_SECRET);
    } catch (err) {
      const expired = err?.name === "TokenExpiredError";
      return res.status(401).json({
        error: expired ? "Session expired" : "Invalid token",
        code: expired ? "TOKEN_EXPIRED" : "TOKEN_INVALID",
      });
    }
    try {
      if (roles.length && !roles.includes(decoded.role)) {
        return res.status(403).json({ error: "Forbidden", code: "FORBIDDEN" });
      }
      if (decoded.role === "customer") {
        const customer = await Customer.findById(decoded.id).select(
          "status deleted_at token_version countryCode lastMarketCode"
        );
        if (!customer || customer.deleted_at || customer.status !== "Active") {
          return res.status(403).json({
            error: "Account is not active",
            code: "ACCOUNT_INACTIVE",
          });
        }
        // Password reset / change / logout-everywhere bumped the version:
        // a token stolen with the phone stops working immediately (S13).
        if (claimVersion(decoded) !== tokenVersionOf(customer)) {
          return res.status(401).json({
            error: "Session revoked. Please sign in again.",
            code: "TOKEN_REVOKED",
          });
        }
        // A customer is one account in every market. Their market is not
        // read from the token or from any header: an SOS or a booking takes it
        // from the pin, and lists use the market the app asks for (see
        // utils/customerMarket.js), falling back to the last one they used.
        req.customerMarket = customer.lastMarketCode || countryCodeOf(customer);
      }
      req.user = decoded;
      if (decoded.role === "technician") {
        // A technician is hired into one market and stays in it. It is on
        // their token; tokens from before markets have none and are Qatar's.
        // Nothing the app sends can change it.
        req.country =
          (await getCountry(decoded.countryCode)) || (await getCountry(DEFAULT_COUNTRY_CODE));
        await renewTechnicianTokenIfOld(decoded, req, res);
        return continueInCountryScope(req, next);
      }
      next();
    } catch (err) {
      if (err?.name === "CastError") {
        return res.status(401).json({ error: "Invalid token", code: "TOKEN_INVALID" });
      }
      // A database blip is not a bad token: a 401 here made the app wipe the
      // session and drop a customer mid-job to Login.
      captureHandledError(err, req);
      return res.status(503).json({ error: "Auth check failed", code: "AUTH_CHECK_FAILED" });
    }
  };
};

module.exports = { authenticate, signTechnicianToken };
