/**
 * Admin-site logins (models/Admin.js) by the role they hold in one country.
 *
 * services/staffAccess.js knows a login's countries and its role in each.
 * This turns "who works in Egypt as a dispatcher" into one Mongo filter, and
 * reads the answer back for each row found. Admin has no country scope of
 * its own, so every Admin list that is about one country goes through here
 * (or staffAccess.inCountryFilter when the role does not matter).
 *
 * A Super Admin has no list. By default it counts in its own country only,
 * which is how every country list has always treated it; head-office alerts
 * pass `superAdminsEverywhere` to reach Super Admins whatever the country.
 */
const {
  DEFAULT_COUNTRY_CODE,
  countryMatch,
  countryCodeOf,
  normalizeCode,
} = require("./countryRegistry");
const staffAccess = require("./staffAccess");

const SUPER_ADMIN = staffAccess.GLOBAL_ROLES.admin;

/** The fields `adminRoleHere` needs: select them on every query it reads. */
const ADMIN_ACCESS_FIELDS = "role countryCode access";

/**
 * Filter for the logins that work in `code` with one of `roles` there. Has its
 * own $or: wrap it in $and when the filter may already hold one.
 */
function adminsWithRoleIn(code, roles, { superAdminsEverywhere = false } = {}) {
  const key = normalizeCode(code) || DEFAULT_COUNTRY_CODE;
  const wanted = [...new Set(roles || [])];
  const countryRoles = wanted.filter((role) => role !== SUPER_ADMIN);
  const or = [];
  if (countryRoles.length) {
    // A login with a list: the country's own entry carries the role.
    or.push({ access: { $elemMatch: { countryCode: key, role: { $in: countryRoles } } } });
    // A login without one (every row from before): home there, with that role.
    or.push({
      $and: [{ "access.0": { $exists: false } }, countryMatch(key), { role: { $in: countryRoles } }],
    });
  }
  if (wanted.includes(SUPER_ADMIN)) {
    or.push(
      superAdminsEverywhere
        ? { role: SUPER_ADMIN }
        : { $and: [countryMatch(key), { role: SUPER_ADMIN }] }
    );
  }
  // No role asked for: nobody.
  if (!or.length) return { _id: { $exists: false } };
  return { $or: or };
}

/**
 * The login's role in `code`, or null when it does not work there. Same rule
 * for Super Admins as `adminsWithRoleIn`.
 */
function adminRoleHere(admin, code, { superAdminsEverywhere = false } = {}) {
  if (!admin) return null;
  const key = normalizeCode(code) || DEFAULT_COUNTRY_CODE;
  if (staffAccess.isGlobal("admin", admin)) {
    return superAdminsEverywhere || countryCodeOf(admin) === key ? SUPER_ADMIN : null;
  }
  return staffAccess.roleIn("admin", admin, key);
}

module.exports = {
  SUPER_ADMIN,
  ADMIN_ACCESS_FIELDS,
  adminsWithRoleIn,
  adminRoleHere,
};
