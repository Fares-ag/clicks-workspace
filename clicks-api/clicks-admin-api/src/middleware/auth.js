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

const SUPER_ADMIN = "Super Admin";
/** One audit row per admin and market per quarter of an hour, not per request. */
const SWITCH_AUDIT_EVERY_MS = 15 * 60 * 1000;
const lastSwitchAudit = new Map();

function auditCountrySwitch(req, admin, from, to) {
  const key = `${admin._id}:${to}`;
  const now = Date.now();
  if (now - (lastSwitchAudit.get(key) || 0) < SWITCH_AUDIT_EVERY_MS) return;
  if (lastSwitchAudit.size > 500) lastSwitchAudit.clear();
  lastSwitchAudit.set(key, now);
  AdminAuditLog.create({
    // Filed under the market that was entered.
    countryCode: to,
    admin_id: admin._id,
    admin_role: admin.role || "",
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
 * Everyone works in the market they were hired into. Only a Super Admin may
 * look at another one, by sending X-Country; from anyone else the header is
 * ignored. Returns { country } or { status, body } to refuse.
 */
async function resolveAdminCountry(req, admin) {
  const own = await countryOf(admin);
  const asked = normalizeCode(req.headers["x-country"]);
  if (!asked || admin.role !== SUPER_ADMIN || asked === own.code) return { country: own };
  const other = await getCountry(asked);
  if (!other) {
    return {
      status: 400,
      body: { message: "No such country", code: "COUNTRY_NOT_FOUND" },
    };
  }
  auditCountrySwitch(req, admin, own.code, other.code);
  return { country: other };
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
        .select("isActive authTokenVersion role countryCode")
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
      req.user = user;

      const market = await resolveAdminCountry(req, admin);
      if (!market.country) return res.status(market.status).json(market.body);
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
