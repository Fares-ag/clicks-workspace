/**
 * Resolve admin role from persisted user object and/or JWT access token.
 * The token is the source of truth when localStorage user is stale or incomplete.
 */

export function decodeJwtPayload(token) {
  if (!token || typeof token !== "string") return null;
  try {
    const part = token.split(".")[1];
    if (!part) return null;
    const json = atob(part.replace(/-/g, "+").replace(/_/g, "/"));
    return JSON.parse(json);
  } catch {
    return null;
  }
}

export function normalizeRole(role) {
  if (role == null) return null;
  const trimmed = String(role).trim();
  return trimmed || null;
}

export function getRoleFromToken(token) {
  const payload = decodeJwtPayload(token);
  return normalizeRole(payload?.role);
}

const SUPER_ADMIN = "Super Admin";

/** What a country is called, from either shape the server sends. */
function countryLabel(country) {
  if (country?.names?.en) return country.names.en;
  if (country?.name && typeof country.name === "object") return country.name.en || country.code || "";
  return country?.name || country?.code || "";
}

/**
 * The countries a staff login works in, cleaned for keeping with the sign-in:
 * [{code, role, name, home}], home first. The server sends them in the
 * sign-in answer and from GET /api/countries. Empty for a Super Admin (head
 * office reaches every country) and for a session from before logins had a
 * list; those keep working with `user.role`.
 */
export function toStaffCountries(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  for (const entry of list) {
    const code = String(entry?.code || entry?.countryCode || "").trim().toUpperCase();
    if (!/^[A-Z]{2}$/.test(code) || seen.has(code)) continue;
    seen.add(code);
    out.push({
      code,
      role: normalizeRole(entry?.role),
      name: countryLabel(entry) || code,
      home: entry?.home === true || out.length === 0,
    });
  }
  return out;
}

/** The kept list of the signed-in login's countries. */
export function staffCountriesOf(user) {
  return Array.isArray(user?.countries) ? user.countries : [];
}

/** The login's role in one country, or null when that country is not on its list. */
export function roleInCountry(user, code) {
  const key = String(code || "").toUpperCase();
  const entry = staffCountriesOf(user).find((c) => c.code === key);
  return normalizeRole(entry?.role);
}

/**
 * The role the screens follow. Prefer user.role, fall back to the JWT role.
 *
 * A login can work in several countries with a role in each (Admin in Qatar,
 * Job Dispatcher in Egypt). Given the country this tab is working in
 * (`market`), it is the role there, which is what the server uses for that
 * country's requests. Without a market, or for a country not on the list,
 * it is the login's own role: the server answers for its home country then.
 * A Super Admin is a Super Admin everywhere.
 */
export function getEffectiveRole(user, token, market) {
  const base = normalizeRole(user?.role) || getRoleFromToken(token);
  if (!market || base === SUPER_ADMIN) return base;
  return roleInCountry(user, market) || base;
}

export function hydrateAuthState(authState) {
  if (!authState || typeof authState !== "object") return authState;
  const role = getEffectiveRole(authState.user, authState.token);
  if (!role) return authState;
  return {
    ...authState,
    user: {
      ...(authState.user || {}),
      role,
    },
  };
}
