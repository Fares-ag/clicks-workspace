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
const { countryCodeOf } = require("../../../clicks-shared/services/countryRegistry");
const { runUnscoped } = require("../../../clicks-shared/utils/countryContext");

function guardCountry(Model) {
  return function noteCountryGuard(req, _res, next, id) {
    if (!req.countryGuards) req.countryGuards = [];
    req.countryGuards.push({ Model, id });
    next();
  };
}

/** @returns {Promise<null | { status: number, body: object }>} */
async function runCountryGuards(req) {
  const guards = req.countryGuards;
  if (!guards || !guards.length || !req.country?.code) return null;
  req.countryGuards = [];
  for (const { Model, id } of guards) {
    if (!mongoose.isValidObjectId(id)) continue;
    const row = await runUnscoped(() => Model.findById(id).select("countryCode").lean());
    if (row && countryCodeOf(row) !== req.country.code) {
      return {
        status: 403,
        body: { message: "This belongs to another country", code: "COUNTRY_FORBIDDEN" },
      };
    }
  }
  return null;
}

module.exports = { guardCountry, runCountryGuards };
