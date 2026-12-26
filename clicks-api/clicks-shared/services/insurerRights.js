/**
 * Roles and rights of insurance and dealership portal logins.
 *
 * The one list the server checks on every request and the website reads to
 * hide what a login may not use. An account is an insurer or a dealership
 * (Insurer.kind); the roles are the same records, named for each kind.
 *
 *   owner  - Account owner (insurer) / Head office (dealer): everything
 *   staff  - Claims team (insurer) / After-sales (dealer): cases and cars
 *   sales  - dealers only: enrols cars at handover, sees its showroom's cars
 *   viewer - sees cases, reports and the statement, changes nothing
 */

const ROLE_LABELS = {
  owner: { insurer: "Account owner", dealer: "Head office" },
  staff: { insurer: "Claims team", dealer: "After-sales" },
  sales: { insurer: null, dealer: "Sales" },
  viewer: { insurer: "Viewer", dealer: "Viewer" },
};

const ROLES = Object.keys(ROLE_LABELS);

const RIGHTS = {
  "cases.view": ["owner", "staff", "sales", "viewer"],
  "cases.open": ["owner", "staff"],
  "cars.view": ["owner", "staff", "sales", "viewer"],
  "cars.manage": ["owner", "staff", "sales"],
  "reports.view": ["owner", "staff", "viewer"],
  "statement.view": ["owner", "viewer"],
  "team.manage": ["owner"],
  "activity.view": ["owner"],
  "alerts.account": ["owner"],
  "connections.manage": ["owner"],
  "branches.manage": ["owner"],
  // An insurer's garages and tow rules (services/towRules.js).
  "garages.manage": ["owner"],
  "incoming.view": ["owner", "staff"],
  // Dealerships (services/dealerCover.js): enrol a car at handover; workshop visits technicians advise.
  "cars.enrol": ["owner", "sales"],
  "visits.view": ["owner", "staff", "viewer"],
  "visits.manage": ["owner", "staff"],
};

function kindOf(account) {
  return account && account.kind === "dealer" ? "dealer" : "insurer";
}

/** Roles a login of this kind of account may hold. */
function rolesFor(kind) {
  return ROLES.filter((r) => ROLE_LABELS[r][kind === "dealer" ? "dealer" : "insurer"]);
}

function roleLabel(role, kind) {
  const labels = ROLE_LABELS[role] || ROLE_LABELS.staff;
  return labels[kind === "dealer" ? "dealer" : "insurer"] || labels.insurer;
}

function can(role, right) {
  const allowed = RIGHTS[right];
  if (!allowed) return false;
  return allowed.includes(role || "staff");
}

/** Every right this role holds, for the website to show or hide things. */
function rightsOf(role) {
  return Object.keys(RIGHTS).filter((right) => can(role, right));
}

/** Express middleware: refuse a portal request the login's role may not make. */
function requireRight(right) {
  return (req, res, next) => {
    const role = req.insurerUser && req.insurerUser.role;
    if (can(role, right)) return next();
    return res.status(403).json({ code: "NO_RIGHT", message: "Your role cannot do this. Ask your account owner." });
  };
}

module.exports = { ROLES, RIGHTS, ROLE_LABELS, kindOf, rolesFor, roleLabel, can, rightsOf, requireRight };
