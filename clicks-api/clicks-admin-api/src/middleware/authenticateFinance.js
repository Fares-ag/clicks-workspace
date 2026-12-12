const jwt = require("jsonwebtoken");
const FinanceUser = require("../models/FinanceUser");
const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");

/**
 * Verify JWT for finance portal users (role: "finance").
 * Attaches req.user, req.financeUser.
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

    const financeUser = await FinanceUser.findById(payload.id);
    if (!financeUser || !financeUser.isActive) {
      return res.status(403).json({ message: "Finance user inactive or not found" });
    }
    // The password was reset after this sign-in: it has ended.
    if ((Number(payload.sv) || 0) !== (Number(financeUser.sessionVersion) || 0)) {
      return res.status(401).json({ code: "SESSION_ENDED", message: "Your password was changed. Sign in again." });
    }

    req.user = payload;
    req.financeUser = financeUser;
    // The finance portal keeps one market's books: the market its user was
    // placed in. Users from before markets have none and keep Qatar's.
    const registry = require("../../../clicks-shared/services/countryRegistry");
    req.country =
      (await registry.getCountry(registry.countryCodeOf(financeUser))) ||
      (await registry.getCountry(registry.DEFAULT_COUNTRY_CODE)) ||
      req.country;
    require("../../../clicks-shared/utils/countryContext").continueInCountryScope(req, next);
  } catch (err) {
    console.error("authenticateFinance error:", err);
    captureHandledError(err, req);
    return res.status(500).json({ message: "Auth failed" });
  }
}

/**
 * Gate a finance route on the FinanceUser's stored role ("admin" | "operator").
 * The finance JWT always carries role "finance", so the token can never be used
 * for this decision — only the row loaded by authenticateFinance can.
 * Must be mounted after authenticateFinance.
 */
function requireFinanceRole(...roles) {
  const allowed = roles.flat().filter(Boolean);
  return (req, res, next) => {
    const role = req.financeUser && req.financeUser.role;
    if (!role || !allowed.includes(role)) {
      return res.status(403).json({ message: "Insufficient finance role" });
    }
    next();
  };
}

module.exports = authenticateFinance;
module.exports.requireFinanceRole = requireFinanceRole;
