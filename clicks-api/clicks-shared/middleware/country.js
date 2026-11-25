/**
 * Puts the market on the request: `req.country` is the full Country config.
 *
 * Every request starts in the default market (Qatar). Whatever knows better
 * replaces it later in the chain: staff and technicians get the market they
 * were hired into from their sign-in, and a customer's SOS or booking gets
 * the market its pin is in.
 */
const { getCountry, DEFAULT_COUNTRY_CODE } = require("../services/countryRegistry");

function attachDefaultCountry(req, _res, next) {
  getCountry(DEFAULT_COUNTRY_CODE)
    .then((country) => {
      req.country = country;
      next();
    })
    .catch(next);
}

module.exports = { attachDefaultCountry };
