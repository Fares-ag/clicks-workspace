/**
 * How a country's own people manage the finance and HR logins of their
 * country (the admin site's Finance Users and HR Users pages, and the HR
 * portal's own logins page).
 *
 * A login may work in several countries, with a role in each
 * (clicks-shared/services/staffAccess.js). Working inside country X:
 *   - the list shows the logins that work in X, each with its role in X and
 *     the other countries it works in;
 *   - a role change changes only X's entry on the login's list;
 *   - name, phone, password, two-step and switching off are only changed
 *     here when the person works in X alone. Someone who also works in
 *     another country is changed by head office (403 HEAD_OFFICE_ONLY);
 *   - nobody here changes which countries a login works in.
 * Head office (a Super Admin working inside X) may change all of these.
 */
const {
  accessOf,
  applyAccess,
  isGlobal,
  roleIn,
  worksIn,
} = require("../../../clicks-shared/services/staffAccess");
const { DEFAULT_COUNTRY_CODE, normalizeCode } = require("../../../clicks-shared/services/countryRegistry");

const SUPER_ADMIN = "Super Admin";

const HEAD_OFFICE_ONLY_MESSAGE = "This person also works in another country. Head office changes this.";

/** The 403 for a change that is head office's to make. */
function headOfficeOnly(message = HEAD_OFFICE_ONLY_MESSAGE) {
  const err = new Error(message);
  err.status = 403;
  err.code = "HEAD_OFFICE_ONLY";
  return err;
}

/** The country this request works in. */
const hereOf = (req) => normalizeCode(req?.country?.code) || DEFAULT_COUNTRY_CODE;

/** True for a Super Admin on the admin site (working inside a country or not). */
function isSuperAdmin(req) {
  return req?.user?.role === SUPER_ADMIN || req?.user?.homeRole === SUPER_ADMIN;
}

/** The login's countries as the pages show them: [{code, role}], home first. */
function countriesOf(kind, row) {
  return accessOf(kind, row).map((a) => ({ code: a.countryCode, role: a.role }));
}

/** True when the login works in this country and no other. */
function onlyHere(kind, row, code) {
  if (isGlobal(kind, row)) return false;
  const list = accessOf(kind, row);
  return list.length === 1 && list[0].countryCode === normalizeCode(code);
}

/**
 * Sets the login's role in one country, leaving its other countries as they
 * are. A login with no list (one country) has its role changed as before.
 */
function setRoleIn(kind, row, code, role) {
  const key = normalizeCode(code);
  const listed = Array.isArray(row.access) && row.access.length > 0;
  if (!listed) {
    row.role = role;
    return row;
  }
  const list = accessOf(kind, row).map((a) => (a.countryCode === key ? { countryCode: a.countryCode, role } : a));
  return applyAccess(kind, row, list);
}

/**
 * The fields every row of the managing pages adds: its role in this country,
 * its countries, the other countries it works in, and what this actor may do.
 * `can` is worked out by the caller.
 */
function countryFields(kind, row, code, can) {
  const countries = countriesOf(kind, row);
  return {
    role: roleIn(kind, row, code) || row.role,
    countries,
    other_countries: countries.map((c) => c.code).filter((c) => c !== normalizeCode(code)),
    can,
  };
}

module.exports = {
  SUPER_ADMIN,
  HEAD_OFFICE_ONLY_MESSAGE,
  headOfficeOnly,
  hereOf,
  isSuperAdmin,
  countriesOf,
  onlyHere,
  setRoleIn,
  countryFields,
  worksIn,
  isGlobal,
  roleIn,
};
