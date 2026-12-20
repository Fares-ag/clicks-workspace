/**
 * Sign-in check for the HR portal (tokens with role "hr").
 *
 * An HR person works in the countries on their login's list
 * (services/staffAccess.js), with a role in each; a login from before lists
 * works in the country it was placed in. The portal names the country it is
 * working in with the `x-hr-country` header; without it the request works in
 * the login's home. A country not on the list is refused.
 *
 * Head office HR can look at any active country the same way, and what they
 * may do there stays reading (requireHrRole).
 *
 * Every role decision reads the role in the request's country (req.hrRole),
 * worked out here from the HrUser row loaded on every request, never the token.
 */
const jwt = require("jsonwebtoken");
const { HrUser } = require("../../../clicks-shared/models");
const registry = require("../../../clicks-shared/services/countryRegistry");
const { isGlobal, pickCountry, roleIn } = require("../../../clicks-shared/services/staffAccess");
const { continueInCountryScope, runUnscoped } = require("../../../clicks-shared/utils/countryContext");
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

    // Read by id whatever country is in force, and on every request: a
    // country taken off the login's list is gone at its next request.
    const user = await runUnscoped(() => HrUser.findById(payload.id));
    if (!user || !user.isActive) {
      return res.status(403).json({ message: "This HR account is switched off" });
    }
    if ((Number(payload.sv) || 0) !== (Number(user.sessionVersion) || 0)) {
      return res.status(401).json({ code: "SESSION_ENDED", message: "Your password was changed. Sign in again." });
    }

    const asked = String(req.headers["x-hr-country"] || "").trim().toUpperCase();
    let country;
    let role;
    if (isGlobal("hr", user)) {
      // Head office: any active country, as before; anything else is its own.
      country = await registry.getCountry(registry.countryCodeOf(user));
      if (/^[A-Z]{2}$/.test(asked)) {
        const other = await registry.getCountry(asked);
        if (other && other.active !== false) country = other;
      }
      role = user.role;
    } else {
      const code = pickCountry("hr", user, asked);
      if (!code) {
        return res.status(403).json({ code: "COUNTRY_NOT_ALLOWED", message: "You do not work in that country" });
      }
      country = await registry.getCountry(code);
      role = roleIn("hr", user, code) || user.role;
    }
    country = country || (await registry.getCountry(registry.DEFAULT_COUNTRY_CODE)) || req.country;

    await ensureIndexes();

    req.user = payload;
    req.hrUser = user;
    req.hrRole = role;
    req.country = country;
    continueInCountryScope(req, next);
  } catch (err) {
    console.error("authenticateHr error:", err);
    captureHandledError(err, req);
    return res.status(500).json({ message: "Auth failed" });
  }
}

/** The HR person's role in the country of this request. */
function hrRoleOf(req) {
  return req.hrRole || req.hrUser?.role || null;
}

/** Lets through only the named HR roles. Mount after authenticateHr. */
function requireHrRole(...roles) {
  const allowed = roles.flat().filter(Boolean);
  return (req, res, next) => {
    const role = hrRoleOf(req);
    if (!role || !allowed.includes(role)) {
      return res.status(403).json({ code: "NOT_ALLOWED", message: "Your HR role does not allow this" });
    }
    next();
  };
}

/** Who may see pay: salaries, bank accounts, payroll. */
const seesPay = (req) => ["manager", "head_office"].includes(hrRoleOf(req));

module.exports = authenticateHr;
module.exports.requireHrRole = requireHrRole;
module.exports.seesPay = seesPay;
module.exports.hrRoleOf = hrRoleOf;
