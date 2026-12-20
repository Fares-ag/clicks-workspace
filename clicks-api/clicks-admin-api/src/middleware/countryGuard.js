/**
 * Refuses a request that names another market's row in its address.
 *
 *   router.param("id", guardCountry(Job));
 *
 * Inside a market the model layer already hides other markets' rows, so such
 * a request would find nothing and answer "not found". This says what really
 * happened instead: 403 COUNTRY_FORBIDDEN. The row is looked up once, by id,
 * for its countryCode only.
 *
 * router.param runs before the route's own middleware, when the admin is not
 * known yet, so the check is only noted here and carried out by sign-in
 * (middleware/auth.js) as soon as it knows which market the request is in.
 */
const mongoose = require("mongoose");
const { countryCodeOf, normalizeCode } = require("../../../clicks-shared/services/countryRegistry");
const { runUnscoped } = require("../../../clicks-shared/utils/countryContext");

/**
 * `accessList: true` is for staff logins (models/Admin.js) that may work in
 * several countries: such a row belongs to every country on its `access`
 * list (services/staffAccess.js), not only to its home. Other models keep the
 * one-country rule.
 */
function guardCountry(Model, { accessList = false } = {}) {
  return function noteCountryGuard(req, _res, next, id) {
    if (!req.countryGuards) req.countryGuards = [];
    req.countryGuards.push({ Model, id, accessList });
    next();
  };
}

/** True when the row belongs to the country (its home, or on its list). */
function rowInCountry(row, code, accessList) {
  if (countryCodeOf(row) === code) return true;
  if (!accessList || !Array.isArray(row.access)) return false;
  return row.access.some((entry) => normalizeCode(entry?.countryCode) === code);
}

/** @returns {Promise<null | { status: number, body: object }>} */
async function runCountryGuards(req) {
  const guards = req.countryGuards;
  if (!guards || !guards.length || !req.country?.code) return null;
  req.countryGuards = [];
  for (const { Model, id, accessList } of guards) {
    if (!mongoose.isValidObjectId(id)) continue;
    const fields = accessList ? "countryCode access" : "countryCode";
    const row = await runUnscoped(() => Model.findById(id).select(fields).lean());
    if (row && !rowInCountry(row, req.country.code, accessList)) {
      return {
        status: 403,
        body: { message: "This belongs to another country", code: "COUNTRY_FORBIDDEN" },
      };
    }
  }
  return null;
}

module.exports = { guardCountry, runCountryGuards };
