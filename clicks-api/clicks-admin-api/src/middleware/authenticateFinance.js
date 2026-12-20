const jwt = require("jsonwebtoken");
const FinanceUser = require("../models/FinanceUser");
const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");
const { pickCountry, roleIn } = require("../../../clicks-shared/services/staffAccess");
const { runUnscoped } = require("../../../clicks-shared/utils/countryContext");

/**
 * Verify JWT for finance portal users (role: "finance").
 * Attaches req.user, req.financeUser, and req.financeRole: the login's role
 * in the country this request works in.
 *
 * A finance login may keep the books of several countries
 * (services/staffAccess.js). The website or app names the one it is working
 * in with `X-Country`; without it the request works in the login's home
 * country. A country not on the login's list is refused.
 */
async function authenticateFinance(req, res, next) {
  try {
    const authHeader = req.headers["authorization"];
    const token = authHeader && authHeader.split(" ")[1];
    if (!token) {
      return res.status(401).json({ message: "No token provided" });
    }

    const secret = process.env.JWT_SECRET;
    if (!secret) {
      return res.status(503).json({ message: "Auth is not configured" });
    }

    let payload;
    try {
      payload = jwt.verify(token, secret);
    } catch {
      return res.status(403).json({ message: "Invalid token" });
    }

    // A refresh token (services/financeSession.js) is never an access token.
    if (payload.role !== "finance" || !payload.id || payload.typ) {
      return res.status(403).json({ message: "Finance access required" });
    }

    // The login is read by its id whatever country the request is in, and on
    // every request: a country taken off its list is gone at the next one.
    const financeUser = await runUnscoped(() => FinanceUser.findById(payload.id));
    if (!financeUser || !financeUser.isActive) {
      return res.status(403).json({ message: "Finance user inactive or not found" });
    }
    // The password was reset after this sign-in: it has ended.
    if ((Number(payload.sv) || 0) !== (Number(financeUser.sessionVersion) || 0)) {
      return res.status(401).json({ code: "SESSION_ENDED", message: "Your password was changed. Sign in again." });
    }

    const code = pickCountry("finance", financeUser, req.headers["x-country"]);
    if (!code) {
      return res.status(403).json({ code: "COUNTRY_NOT_ALLOWED", message: "You do not work in that country" });
    }

    req.user = payload;
    req.financeUser = financeUser;
    // Every role decision reads this, never the row's home role.
    req.financeRole = roleIn("finance", financeUser, code);
    // The finance portal keeps one market's books per request. Users from
    // before markets have none and keep Qatar's.
    const registry = require("../../../clicks-shared/services/countryRegistry");
    req.country =
      (await registry.getCountry(code)) ||
      (await registry.getCountry(registry.DEFAULT_COUNTRY_CODE)) ||
      req.country;
    require("../../../clicks-shared/utils/countryContext").continueInCountryScope(req, next);
  } catch (err) {
    console.error("authenticateFinance error:", err);
    captureHandledError(err, req);
    return res.status(500).json({ message: "Auth failed" });
  }
}

/** The finance user's role in the country of this request ("admin" | "operator"). */
function financeRoleOf(req) {
  return req.financeRole || (req.financeUser && req.financeUser.role) || null;
}

/**
 * Gate a finance route on the FinanceUser's role in the request's country
 * ("admin" | "operator"). The finance JWT always carries role "finance", so
 * the token can never be used for this decision: only the row loaded by
 * authenticateFinance can. Must be mounted after authenticateFinance.
 */
function requireFinanceRole(...roles) {
  const allowed = roles.flat().filter(Boolean);
  return (req, res, next) => {
    const role = financeRoleOf(req);
    if (!role || !allowed.includes(role)) {
      return res.status(403).json({ message: "Insufficient finance role" });
    }
    next();
  };
}

module.exports = authenticateFinance;
module.exports.requireFinanceRole = requireFinanceRole;
module.exports.financeRoleOf = financeRoleOf;
