/**
 * Which countries a staff login works in, and its role in each.
 *
 * Three kinds of staff login, each its own account:
 *   admin    the admin website and the Sanad Admin app   (models/Admin.js)
 *   finance  the finance portal and the Sanad Finance app (models/FinanceUser.js)
 *   hr       the HR portal                                (models/HrUser.js)
 *
 * Each row may hold `access: [{countryCode, role}]`, set by head office. The
 * first entry is the login's home: the row's own `countryCode` and `role`
 * always equal it, so code that reads those keeps working. A row with no list
 * (every row from before) works in its own country with its own role.
 *
 * Global roles have no list and reach every country: an admin "Super Admin"
 * and an HR "head_office" login.
 *
 * A request works in one country at a time. The website or app names it
 * (X-Country, or x-hr-country on the HR portal); `pickCountry` accepts it
 * only when it is on the login's list, and the request then runs with the
 * login's role in that country (`roleIn`).
 */
const {
  DEFAULT_COUNTRY_CODE,
  getCountry,
  normalizeCode,
  countryMatch,
} = require("./countryRegistry");

/** The roles a login of each kind may hold in a country. */
const COUNTRY_ROLES = {
  admin: [
    "Admin",
    "Country GM",
    "Job Dispatcher",
    "Coordinator",
    "Call Center Agent",
    "Mobile Support Specialist",
  ],
  finance: ["admin", "operator"],
  hr: ["manager", "officer"],
};

/** Roles above countries: they reach every country and have no list. */
const GLOBAL_ROLES = {
  admin: "Super Admin",
  finance: null,
  hr: "head_office",
};

const KINDS = Object.keys(COUNTRY_ROLES);

function assertKind(kind) {
  if (!KINDS.includes(kind)) throw new Error(`Unknown staff kind: ${kind}`);
}

function refuse(status, code, message) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  return err;
}

/** True for a login above countries (Super Admin, HR head office). */
function isGlobal(kind, account) {
  assertKind(kind);
  const global = GLOBAL_ROLES[kind];
  return Boolean(global) && String(account?.role || "").trim() === global;
}

/**
 * The login's countries, home first: [{countryCode, role}].
 * Empty for a global login. Unknown roles and repeated countries are dropped.
 */
function accessOf(kind, account) {
  assertKind(kind);
  if (!account || isGlobal(kind, account)) return [];
  const listed = Array.isArray(account.access) && account.access.length > 0;
  const raw = listed
    ? account.access
    : [{ countryCode: account.countryCode, role: account.role }];
  const seen = new Set();
  const out = [];
  for (const entry of raw) {
    const countryCode = normalizeCode(entry?.countryCode) || (listed ? null : DEFAULT_COUNTRY_CODE);
    const role = String(entry?.role || "").trim();
    if (!countryCode || seen.has(countryCode)) continue;
    if (!COUNTRY_ROLES[kind].includes(role)) continue;
    seen.add(countryCode);
    out.push({ countryCode, role });
  }
  return out;
}

/** The codes of the login's countries, home first. */
function countryCodesOf(kind, account) {
  return accessOf(kind, account).map((a) => a.countryCode);
}

/** The login's home country code (Qatar for a global login with none). */
function homeCodeOf(kind, account) {
  const first = accessOf(kind, account)[0];
  if (first) return first.countryCode;
  return normalizeCode(account?.countryCode) || DEFAULT_COUNTRY_CODE;
}

/** True when the login works in more than one country. */
function isMultiCountry(kind, account) {
  return accessOf(kind, account).length > 1;
}

/**
 * The login's role in a country: its global role for a global login, the
 * role on its list otherwise, or null when it does not work there.
 */
function roleIn(kind, account, code) {
  if (!account) return null;
  if (isGlobal(kind, account)) return GLOBAL_ROLES[kind];
  const key = normalizeCode(code) || DEFAULT_COUNTRY_CODE;
  const entry = accessOf(kind, account).find((a) => a.countryCode === key);
  return entry ? entry.role : null;
}

/** True when the login may work in that country. */
function worksIn(kind, account, code) {
  return roleIn(kind, account, code) !== null;
}

/**
 * The country a request runs in. `asked` is what the website or app named
 * (may be empty). Returns the code, or null when the login may not work
 * there. A global login may name any code (the caller checks it exists).
 */
function pickCountry(kind, account, asked) {
  const code = normalizeCode(asked);
  if (!code) return homeCodeOf(kind, account);
  if (isGlobal(kind, account)) return code;
  return worksIn(kind, account, code) ? code : null;
}

/**
 * Checks a list sent by head office and returns it clean, home first.
 * Throws 400 ACCESS_INVALID / ACCESS_EMPTY / COUNTRY_NOT_FOUND.
 * Accepts entries as {countryCode, role} or {code, role}.
 */
async function cleanAccess(kind, list) {
  assertKind(kind);
  if (!Array.isArray(list)) throw refuse(400, "ACCESS_INVALID", "Countries must be a list");
  const seen = new Set();
  const out = [];
  for (const entry of list) {
    const countryCode = normalizeCode(entry?.countryCode ?? entry?.code);
    const role = String(entry?.role || "").trim();
    if (!countryCode) throw refuse(400, "ACCESS_INVALID", "Each country needs its two-letter code");
    if (!COUNTRY_ROLES[kind].includes(role)) {
      throw refuse(400, "ACCESS_INVALID", `"${role}" is not a role for ${countryCode}`);
    }
    if (seen.has(countryCode)) continue;
    if (!(await getCountry(countryCode))) {
      throw refuse(400, "COUNTRY_NOT_FOUND", `No such country: ${countryCode}`);
    }
    seen.add(countryCode);
    out.push({ countryCode, role });
  }
  if (!out.length) throw refuse(400, "ACCESS_EMPTY", "Choose at least one country");
  return out;
}

/**
 * Puts a clean list on a row (a document or a plain update object) and keeps
 * `countryCode` and `role` equal to its first entry. Returns the row.
 */
function applyAccess(kind, row, list) {
  assertKind(kind);
  const clean = list.map((a) => ({ countryCode: a.countryCode, role: a.role }));
  row.access = clean;
  row.countryCode = clean[0].countryCode;
  row.role = clean[0].role;
  return row;
}

/**
 * The filter for the logins that work in a country: home there, or the
 * country on their list. Has its own $or: combine it with `withInCountry`
 * when the filter may already hold one.
 */
function inCountryFilter(code) {
  const key = normalizeCode(code) || DEFAULT_COUNTRY_CODE;
  return { $or: [countryMatch(key), { "access.countryCode": key }] };
}

/** `filter` narrowed to the logins that work in a country. */
function withInCountry(filter, code) {
  return { $and: [filter || {}, inCountryFilter(code)] };
}

/**
 * What a website or app is told about the login's countries, home first:
 * [{code, name: {en, ar}, currency, role, home}]. Countries that no longer
 * exist are left out. A global login gets [] (it works from head office).
 */
async function countriesPayload(kind, account) {
  const out = [];
  const list = accessOf(kind, account);
  for (let i = 0; i < list.length; i += 1) {
    const country = await getCountry(list[i].countryCode);
    if (!country) continue;
    out.push({
      code: country.code,
      name: { en: country.names?.en || country.code, ar: country.names?.ar || "" },
      currency: country.currency,
      callingCode: country.callingCode || "",
      active: country.active !== false,
      role: list[i].role,
      home: i === 0,
    });
  }
  return out;
}

module.exports = {
  KINDS,
  COUNTRY_ROLES,
  GLOBAL_ROLES,
  isGlobal,
  accessOf,
  countryCodesOf,
  homeCodeOf,
  isMultiCountry,
  roleIn,
  worksIn,
  pickCountry,
  cleanAccess,
  applyAccess,
  inCountryFilter,
  withInCountry,
  countriesPayload,
};
