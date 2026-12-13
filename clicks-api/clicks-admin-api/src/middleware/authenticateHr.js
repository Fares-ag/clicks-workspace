/**
 * Sign-in check for the HR portal (tokens with role "hr").
 *
 * An HR person works in the country they were placed in. Head office HR can
 * look at any active country: the portal names it in the `x-hr-country`
 * header, and what they may do there stays reading (requireHrRole).
 *
 * Every role decision reads the HrUser row loaded here, never the token.
 */
const jwt = require("jsonwebtoken");
const { HrUser } = require("../../../clicks-shared/models");
const registry = require("../../../clicks-shared/services/countryRegistry");
const { continueInCountryScope } = require("../../../clicks-shared/utils/countryContext");
const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");
const { ensureIndexes } = require("../services/hr/common");

async function authenticateHr(req, res, next) {
  try {
    const header = req.headers["authorization"];
    const token = header && header.split(" ")[1];
    if (!token) return res.status(401).json({ message: "No token provided" });

    const secret = process.env.JWT_SECRET;
    if (!secret) return res.status(503).json({ message: "Auth is not configured" });

    let payload;
    try {
      payload = jwt.verify(token, secret, { algorithms: ["HS256"] });
    } catch {
      return res.status(401).json({ code: "SESSION_ENDED", message: "Sign in again" });
    }
    // A set-up token (first sign-in, before two-step is on) is not a sign-in.
    if (payload.role !== "hr" || !payload.id || payload.typ) {
      return res.status(403).json({ message: "HR access required" });
    }

    const user = await HrUser.findById(payload.id);
    if (!user || !user.isActive) {
      return res.status(403).json({ message: "This HR account is switched off" });
    }
    if ((Number(payload.sv) || 0) !== (Number(user.sessionVersion) || 0)) {
      return res.status(401).json({ code: "SESSION_ENDED", message: "Your password was changed. Sign in again." });
    }

    let country = await registry.getCountry(registry.countryCodeOf(user));
    if (user.role === "head_office") {
      const asked = String(req.headers["x-hr-country"] || "").trim().toUpperCase();
      if (/^[A-Z]{2}$/.test(asked)) {
        const other = await registry.getCountry(asked);
        if (other && other.active !== false) country = other;
      }
    }
    country = country || (await registry.getCountry(registry.DEFAULT_COUNTRY_CODE)) || req.country;

    await ensureIndexes();

    req.user = payload;
    req.hrUser = user;
    req.country = country;
    continueInCountryScope(req, next);
  } catch (err) {
    console.error("authenticateHr error:", err);
    captureHandledError(err, req);
    return res.status(500).json({ message: "Auth failed" });
  }
}

/** Lets through only the named HR roles. Mount after authenticateHr. */
function requireHrRole(...roles) {
  const allowed = roles.flat().filter(Boolean);
  return (req, res, next) => {
    const role = req.hrUser && req.hrUser.role;
    if (!role || !allowed.includes(role)) {
      return res.status(403).json({ code: "NOT_ALLOWED", message: "Your HR role does not allow this" });
    }
    next();
  };
}

/** Who may see pay: salaries, bank accounts, payroll. */
const seesPay = (req) => ["manager", "head_office"].includes(req.hrUser?.role);

module.exports = authenticateHr;
module.exports.requireHrRole = requireHrRole;
module.exports.seesPay = seesPay;
