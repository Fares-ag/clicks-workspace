import { useSelector } from "react-redux";
import { getEffectiveRole, normalizeRole } from "./authRole";
/** A Country GM is an Admin whose work stays inside one country. */
export const FULL_ADMIN_ROLES = ["Super Admin", "Admin", "Country GM"];

/** Ops roles: dispatch / call-center workflow without admin config. */
export const OPS_ROLES = [
  "Super Admin",
  "Admin",
  "Country GM",
  "Job Dispatcher",
  "Coordinator",
  "Call Center Agent",
];

/** Onboards existing customers into the app and answers support tickets. */
export const SUPPORT_SPECIALIST_ROLE = "Mobile Support Specialist";

/** The specialist's own workspace: nothing from dispatch, finance or settings. */
export const SUPPORT_SPECIALIST_PREFIXES = ["/onboarding", "/support-tickets"];

/** Route prefixes restricted to full admins only. */
export const FULL_ADMIN_ONLY_PREFIXES = [
  "/admin-management",
  "/heat-map",
  "/performance",
  "/sources",
  "/businesses",
  "/finance-users",
  "/hr-users",
  // Insurers' terms, rates, covered cars and portal logins.
  "/insurers",
  // Dealerships: the same, plus their cover plans and branches.
  "/dealerships",
  "/partners",
  "/vehicle-makes",
  "/vehicle-models",
  "/calls",
  // Login attempts, IPs and GPS pings — security data, not dispatch data.
  "/technician-logs",
  // What office staff did: for the people who oversee them.
  "/dispatcher-logs",
  "/data-analysis",
  // Refund approvals, the SkipCash ledger and outbox replay move money.
  // Who can sign up and where SOS is offered.
  "/app-settings",
  "/refunds",
  "/payment-ledger",
  // Technicians' money requests and package sales: finance's work.
  "/money-requests",
  "/package-sales",
  "/failed-events",
  "/membership-plans",
  "/customer-memberships",
];

/** Route prefixes allowed for ops roles (Job Dispatcher, etc.). */
export const OPS_ALLOWED_PREFIXES = [
  "/dashboard",
  "/technicians",
  "/vehicles",
  "/live-map",
  "/jobs",
  "/leads",
  "/sos",
  "/service-requests",
  "/clients",
  "/support-tickets",
];

export function isFullAdmin(role) {
  return FULL_ADMIN_ROLES.includes(role);
}

export function isOpsRole(role) {
  return OPS_ROLES.includes(role);
}

export function isSupportSpecialist(role) {
  return normalizeRole(role) === SUPPORT_SPECIALIST_ROLE;
}

/** Where a signed-in person lands, and where a refused page sends them. */
export function homePathForRole(role) {
  return isSupportSpecialist(role) ? "/onboarding" : "/dashboard";
}

export function canAccessPath(role, pathname = "") {
  const normalizedRole = normalizeRole(role);
  if (!normalizedRole) return false;
  if (isFullAdmin(normalizedRole)) return true;

  const path = pathname.split("?")[0];
  if (isSupportSpecialist(normalizedRole)) {
    return SUPPORT_SPECIALIST_PREFIXES.some((prefix) => path.startsWith(prefix));
  }
  if (!isOpsRole(normalizedRole)) return false;

  if (FULL_ADMIN_ONLY_PREFIXES.some((prefix) => path.startsWith(prefix))) {
    return false;
  }

  return OPS_ALLOWED_PREFIXES.some((prefix) => path.startsWith(prefix));
}

export function filterNavItemsForRole(navItems, role) {
  return navItems.filter((item) => canAccessPath(role, item.to));
}

/** Keep groups that still have at least one page this role can open. */
export function filterNavSectionsForRole(sections, role) {
  return (sections || [])
    .map((section) => ({
      ...section,
      items: filterNavItemsForRole(section.items || [], role),
    }))
    .filter((section) => section.items.length > 0);
}

export function useAdminRole() {
  const user = useSelector((state) => state.auth.user);
  const token = useSelector((state) => state.auth.token);
  // Someone with several countries has the role of the one this tab is in.
  const market = useSelector((state) => state.market?.code || null);
  const role = getEffectiveRole(user, token, market);
  return {
    role,
    isFullAdmin: isFullAdmin(role),
    isOps: isOpsRole(role),
    isSupportSpecialist: isSupportSpecialist(role),
    homePath: homePathForRole(role),
  };
}
