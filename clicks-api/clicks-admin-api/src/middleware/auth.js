const jwt = require("jsonwebtoken");
const Admin = require("../models/Admin");
const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");
const {
  getCountry,
  countryOf,
  normalizeCode,
} = require("../../../clicks-shared/services/countryRegistry");
const {
  continueInCountryScope,
} = require("../../../clicks-shared/utils/countryContext");
const { runCountryGuards } = require("./countryGuard");
const AdminAuditLog = require("../../../clicks-shared/models/AdminAuditLog");
const staffAccess = require("../../../clicks-shared/services/staffAccess");

/** One audit row per admin and market per quarter of an hour, not per request. */
const SWITCH_AUDIT_EVERY_MS = 15 * 60 * 1000;
const lastSwitchAudit = new Map();

const NOT_YOUR_COUNTRY = {
  status: 403,
  body: { code: "COUNTRY_NOT_ALLOWED", message: "You do not work in that country" },
};

function auditCountrySwitch(req, admin, from, to, role) {
  const key = `${admin._id}:${to}`;
  const now = Date.now();
  if (now - (lastSwitchAudit.get(key) || 0) < SWITCH_AUDIT_EVERY_MS) return;
  if (lastSwitchAudit.size > 500) lastSwitchAudit.clear();
  lastSwitchAudit.set(key, now);
  AdminAuditLog.create({
    // Filed under the market that was entered.
    countryCode: to,
    admin_id: admin._id,
    admin_role: role || admin.role || "",
    action: "admin_country_switch",
    entity_type: "Country",
    entity_id: admin._id,
    changes: { country: { from, to } },
    ip: String(req.headers["x-forwarded-for"] || req.ip || "").split(",")[0].trim(),
  }).catch((err) => {
    console.error("admin_country_switch audit failed:", err.message);
  });
}

/**
 * The market this admin's request is in.
 *
 * The website or app names it in X-Country; with no header it is the login's
 * home. A Super Admin may name any country that exists. Anyone else may name
 * only a country on their list (services/staffAccess.js), else 403
 * COUNTRY_NOT_ALLOWED. The list is read from the database on every request,
 * so a country taken off a login is closed to it from its next request.
 * Returns { country } or { status, body } to refuse.
 */
async function resolveAdminCountry(req, admin) {
  const own = await countryOf(admin);
  const asked = normalizeCode(req.headers["x-country"]);
  if (!asked) return { country: own };
  const picked = staffAccess.pickCountry("admin", admin, asked);
  if (!picked) return NOT_YOUR_COUNTRY;
  if (picked === own.code) return { country: own };
  const other = await getCountry(picked);
  if (!other) {
    return {
      status: 400,
      body: { message: "No such country", code: "COUNTRY_NOT_FOUND" },
    };
  }
  return { country: other, switched: { from: own.code, to: other.code } };
}

/**
 * The role this request runs with. A Super Admin keeps the role it signed in
 * with, as before. Everyone else gets the role their database row gives them
 * in the request's country (never the token's): Admin in Qatar can be a Job
 * Dispatcher in Egypt.
 */
function roleForRequest(user, admin, code) {
  if (staffAccess.isGlobal("admin", admin)) return user.role;
  return staffAccess.roleIn("admin", admin, code);
}

function authenticateToken(req, res, next) {
  const authHeader = req.headers["authorization"];
  const token = authHeader && authHeader.split(" ")[1];
  if (!token) return res.status(401).json({ message: "No token provided" });

  const secret = process.env.JWT_SECRET;
  if (!secret) {
    return res.status(503).json({ message: "Auth is not configured" });
  }

  jwt.verify(token, secret, { algorithms: ["HS256"] }, async (err, user) => {
    if (err) return res.status(403).json({ message: "Invalid token" });

    try {
      const admin = await Admin.findById(user.id)
        .select("isActive authTokenVersion role countryCode access")
        .lean();
      if (!admin) {
        return res.status(401).json({ message: "Session expired" });
      }
      if (admin.isActive === false) {
        return res.status(403).json({
          message:
            "Account is deactivated. Please contact an administrator.",
        });
      }
      const tokenVer = Number(user.authTokenVersion) || 0;
      const currentVer = Number(admin.authTokenVersion) || 0;
      if (tokenVer !== currentVer) {
        return res.status(401).json({ message: "Session expired" });
      }
      const market = await resolveAdminCountry(req, admin);
      if (!market.country) return res.status(market.status).json(market.body);
      const role = roleForRequest(user, admin, market.country.code);
      // Only possible when the home country itself has gone: nothing to work in.
      if (!role) return res.status(NOT_YOUR_COUNTRY.status).json(NOT_YOUR_COUNTRY.body);
      // `role` is the role in this request's country; `homeRole` is the one
      // the login signed in with.
      req.user = { ...user, homeRole: user.role, role };
      // The row as read for this request (role, countries), for handlers that
      // need the login's own countries without reading it again.
      req.adminAccount = admin;
      if (market.switched) {
        // Working outside the home country is written down.
        auditCountrySwitch(req, admin, market.switched.from, market.switched.to, role);
      }
      req.country = market.country;
      // A row named in the address (a job, a technician...) that belongs to
      // another market is refused outright, before any handler runs.
      const refusal = await runCountryGuards(req);
      if (refusal) return res.status(refusal.status).json(refusal.body);
      // From here on, everything this request reads is its market's only.
      continueInCountryScope(req, next);
    } catch (verifyErr) {
      console.error("authenticateToken admin check failed:", verifyErr.message);
      captureHandledError(verifyErr, req);
      return res.status(503).json({ message: "Auth temporarily unavailable" });
    }
  });
}

module.exports = authenticateToken;
