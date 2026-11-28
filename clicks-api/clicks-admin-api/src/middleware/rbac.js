/**
 * Minimal admin RBAC.
 * Super Admin / Admin: full access (admin CRUD, partners, businesses, config, finance, deletes)
 * Job Dispatcher / Coordinator / Call Center Agent: ops workflow only
 * (jobs, SOS, service requests, leads, techs, vehicles, live map, clients, support tickets)
 * Country GM: what an Admin can do, inside the one market they were hired
 * for. Which market a request is in is decided at sign-in (middleware/auth.js),
 * not here. Only a Super Admin may create or change markets.
 * Mobile Support Specialist: customer onboarding and support tickets only.
 * Not an ops role on purpose: no jobs, SOS, technicians, live map or money.
 */

const Admin = require("../models/Admin");
const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");

const SUPPORT_SPECIALIST = "Mobile Support Specialist";

const COUNTRY_GM = "Country GM";
const FULL_ACCESS = new Set(["Super Admin", "Admin", COUNTRY_GM]);
const OPS_ACCESS = new Set([
  "Super Admin",
  "Admin",
  COUNTRY_GM,
  "Job Dispatcher",
  "Coordinator",
  "Call Center Agent",
]);
const ONBOARDING_ACCESS = new Set([...FULL_ACCESS, SUPPORT_SPECIALIST]);
const SUPPORT_TICKET_ACCESS = new Set([...OPS_ACCESS, SUPPORT_SPECIALIST]);
/** Everyone who signs in to the admin. */
const ALL_STAFF = [...new Set([...OPS_ACCESS, SUPPORT_SPECIALIST])];

function requireRoles(allowedRoles = []) {
  const allowed = new Set(allowedRoles);
  return async (req, res, next) => {
    const role = req.user?.role;
    if (!role || !allowed.has(role)) {
      return res.status(403).json({ message: "Forbidden for this role" });
    }

    // The role claim alone is not proof: several portals mint tokens with the
    // same JWT_SECRET, and a token stays valid for its full lifetime, so a
    // deactivated or deleted admin kept full-fleet access (including live GPS)
    // until it expired. The socket side already verifies this; REST did not.
    //
    // Note: this deliberately lives here rather than in authenticateToken,
    // which is also used by the partner portal where the subject is a Partner
    // and no Admin document exists.
    const adminId = req.user?.id;
    if (!adminId) {
      return res.status(403).json({ message: "Forbidden for this role" });
    }

    try {
      const isActiveAdmin = await Admin.exists({ _id: adminId, isActive: true });
      if (!isActiveAdmin) {
        return res.status(403).json({ message: "Forbidden for this role" });
      }
    } catch (err) {
      captureHandledError(err, req);
      return res.status(500).json({ message: "Authorization check failed" });
    }

    next();
  };
}

const requireFullAdmin = requireRoles([...FULL_ACCESS]);

/**
 * Settings that every market shares (App Settings: service areas, phone
 * countries, support and on-call numbers, booking rules). One market's staff
 * must not change them for the others, so they are for head office (a Super
 * Admin), and for the default market's own admins, who have always had them.
 * Mount after authenticateToken.
 */
function requireGroupSettings(req, res, next) {
  const { DEFAULT_COUNTRY_CODE } = require("../../../clicks-shared/services/countryRegistry");
  const role = req.user?.role;
  const inDefaultMarket = req.country?.code === DEFAULT_COUNTRY_CODE;
  if (role === "Super Admin" || (FULL_ACCESS.has(role) && inDefaultMarket)) {
    return requireFullAdmin(req, res, next);
  }
  return res.status(403).json({
    message: "These settings are shared by every country and are changed by head office",
    code: "GROUP_SETTINGS_FORBIDDEN",
  });
}
const requireOps = requireRoles([...OPS_ACCESS]);
const requireOnboarding = requireRoles([...ONBOARDING_ACCESS]);
const requireSupportTickets = requireRoles([...SUPPORT_TICKET_ACCESS]);

module.exports = {
  COUNTRY_GM,
  ALL_STAFF,
  SUPPORT_SPECIALIST,
  FULL_ACCESS,
  OPS_ACCESS,
  ONBOARDING_ACCESS,
  SUPPORT_TICKET_ACCESS,
  requireRoles,
  requireFullAdmin,
  requireGroupSettings,
  requireOps,
  requireOnboarding,
  requireSupportTickets,
};
