/**
 * Rows of the staff pages (Admin Management, Finance Users, HR Users) for a
 * login that may work in several countries.
 *
 * The server lists the logins that work in the country this page is in. A
 * row says, besides the usual fields:
 *   role             the role in THIS country
 *   countries        [{code, role}] every country of the login
 *   other_countries  [codes] the ones other than this
 *   can              {edit, password, remove, switch_off}: what the person
 *                    looking at the page may do to this row
 * A row from before that has none of these is handled as it always was.
 *
 * Name, email, phone and password changes, switching off and two-step resets
 * of someone who also works in another country are head office's to make.
 */

import { useSelector } from "react-redux";
import { decodeJwtPayload, getEffectiveRole } from "./authRole";
import { currentMarket } from "./market";

/** The roles a country's own admins give, in their own country only. */
const COUNTRY_ADMIN_ROLES = ["Admin", "Job Dispatcher", "Coordinator", "Call Center Agent", "Mobile Support Specialist"];

/**
 * The admin roles the person on the page may give, for a role picker. A
 * Super Admin (inside a country entered from head office) may also make a
 * Country GM or a Super Admin. `keep` is a row's present role, listed even
 * when it is not one this person may give, so the picker can show it.
 */
export function adminRoleOptions(actorIsSuperAdmin, keep = "") {
  const roles = actorIsSuperAdmin
    ? ["Admin", "Country GM", ...COUNTRY_ADMIN_ROLES.slice(1), "Super Admin"]
    : [...COUNTRY_ADMIN_ROLES];
  if (keep && !roles.includes(keep)) roles.push(keep);
  return roles.map((role) => ({ value: role, label: role }));
}

let regionNames = null;

/**
 * Where the person looking at a staff page works now, and whether they are a
 * Super Admin: { market, hereName, actorIsSuperAdmin }.
 *   market    the code to read rows against (the chosen country, else
 *             their own)
 *   hereName  "Qatar", for "Remove from Qatar"
 */
export function useStaffContext() {
  const user = useSelector((state) => state.auth.user);
  const token = useSelector((state) => state.auth.token);
  const chosen = useSelector((state) => state.market?.code || null);
  const home =
    (Array.isArray(user?.countries) && user.countries[0]?.code) ||
    decodeJwtPayload(token)?.countryCode ||
    currentMarket().code;
  const market = chosen || home || null;
  return {
    market,
    hereName: currentMarket().place || countryLabel(market),
    actorIsSuperAdmin: getEffectiveRole(user, token) === "Super Admin",
  };
}

/** "Egypt" for "EG", in English; the code itself if the browser cannot say. */
export function countryLabel(code) {
  const key = String(code || "").toUpperCase();
  if (!key) return "";
  try {
    if (!regionNames) regionNames = new window.Intl.DisplayNames(["en"], { type: "region" });
    return regionNames.of(key) || key;
  } catch {
    return key;
  }
}

/** "Egypt", "Egypt and UAE", "Egypt, UAE and Oman". */
export function joinNames(codes) {
  const names = (codes || []).map(countryLabel).filter(Boolean);
  if (names.length <= 1) return names[0] || "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** Every country of the login as [{code, role}], from whichever field the row has. */
function countriesOfRow(row) {
  if (Array.isArray(row?.countries) && row.countries.length) {
    return row.countries.map((c) => ({ code: String(c.code || c.countryCode || "").toUpperCase(), role: c.role }));
  }
  if (Array.isArray(row?.access) && row.access.length) {
    return row.access.map((a) => ({ code: String(a.countryCode || a.code || "").toUpperCase(), role: a.role }));
  }
  return [];
}

/**
 * What the page needs to know about one row, in the country `market` (the
 * code this tab works in, or null for the login's own country).
 *   others      codes of the row's other countries
 *   multi       true when the row also works somewhere else
 *   role        the row's role here
 *   can         what may be done to it from here
 *   lockedNote  the short note shown where something is head office's
 */
export function staffRow(row, { market = null, actorIsSuperAdmin = false } = {}) {
  const list = countriesOfRow(row);
  const here = market ? String(market).toUpperCase() : list[0]?.code || "";
  const others = Array.isArray(row?.other_countries)
    ? row.other_countries.map((c) => String(c).toUpperCase())
    : list.map((c) => c.code).filter((code) => code && code !== here);
  const multi = others.length > 0 || list.length > 1;
  // A list row already gives the role here; a single record gives its home
  // role, and its role here comes from its own list.
  const role = (row?.other_countries ? row?.role : list.find((c) => c.code === here)?.role) || row?.role || "";
  // The server's answer when it gives one. Otherwise: as it always was for
  // a one-country row; head office's for a row that is in several.
  const free = !multi || actorIsSuperAdmin;
  const can = {
    edit: row?.can ? row.can.edit !== false : free,
    password: row?.can ? row.can.password !== false : free,
    switch_off: row?.can ? row.can.switch_off !== false : free,
    // Removing is new: shown only when the server says it may be done.
    remove: row?.can?.remove === true,
  };
  const lockedNote = multi ? `Also works in ${joinNames(others)}. Head office changes this.` : "";
  return { others, multi, role, can, lockedNote, alsoIn: multi ? `Also in ${joinNames(others)}` : "" };
}
