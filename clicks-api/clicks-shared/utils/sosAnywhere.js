/**
 * Customers who may ask for SOS from anywhere: outside every zone, in a zone
 * with SOS switched off, or in a zone of a market that is not open yet
 * (owner, 12 Dec 2026).
 *
 * The numbers are in the server variable SOS_ANYWHERE_PHONES, separated by
 * commas ("+97455500001,+97455512345"). They are never written in the code:
 * the repository is public. An 8-digit number is read as a Qatar number.
 * Unset or empty: nobody, and nothing is read from the database.
 *
 * Their SOS goes to the market they last used, else the default market (the
 * same rule as an SOS sent with no pin), so that market's dispatch gets it.
 * The SOS switch of that market still applies: this lets a customer past the
 * zones, not past "SOS is off".
 */
const { normalizePhoneE164, digitsOnly } = require("./phone");
const { marketCodeWithoutPin } = require("./sosCarRules");

/** The refusals about where the pin is, which a listed customer gets past. */
const COVERAGE_CODES = new Set([
  "OUTSIDE_COVERAGE",
  "SERVICE_NOT_AVAILABLE_IN_AREA",
  "COUNTRY_INACTIVE",
]);

function phoneDigits(raw) {
  return digitsOnly(normalizePhoneE164(raw));
}

/** The listed numbers, as digits with the country code ("97455500001"). */
function sosAnywhereNumbers(env = process.env) {
  return new Set(
    String(env.SOS_ANYWHERE_PHONES || "")
      .split(",")
      .map(phoneDigits)
      .filter((d) => d.length >= 8)
  );
}

function maySosAnywhere(phone, env = process.env) {
  const digits = phoneDigits(phone);
  return Boolean(digits) && sosAnywhereNumbers(env).has(digits);
}

function isCoverageRefusal(err) {
  return COVERAGE_CODES.has(err?.code);
}

/**
 * The market an SOS goes to when its pin was refused for where it is, or
 * null when the customer is not listed (the refusal then stands).
 */
async function sosAnywhereMarket(customerId, refusal, env = process.env) {
  if (!isCoverageRefusal(refusal)) return null;
  if (!sosAnywhereNumbers(env).size) return null;
  const { Customer } = require("../models");
  const customer = await Customer.findById(customerId)
    .select("phone_number lastMarketCode")
    .lean();
  if (!customer || !maySosAnywhere(customer.phone_number, env)) return null;

  const registry = require("../services/countryRegistry");
  const last = await registry.getCountry(
    marketCodeWithoutPin(customer, registry.DEFAULT_COUNTRY_CODE)
  );
  const market =
    last?.active === true ? last : await registry.getCountry(registry.DEFAULT_COUNTRY_CODE);
  if (!market) return null;
  // No phone number in the log: the code and the market are enough to find it.
  console.log(
    JSON.stringify({
      level: "info",
      msg: "sos_anywhere",
      message: "An SOS refused for its place was let through for a listed customer",
      refused: refusal.code,
      market: market.code,
    })
  );
  return market;
}

module.exports = {
  COVERAGE_CODES,
  sosAnywhereNumbers,
  maySosAnywhere,
  isCoverageRefusal,
  sosAnywhereMarket,
};
