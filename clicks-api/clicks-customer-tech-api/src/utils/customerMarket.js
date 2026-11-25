/**
 * Which market a customer's request is about.
 *
 * A customer is one account in every market. Creating an SOS or a booking
 * takes the market from where the pin is (utils/serviceAreas.countryFromPoint).
 * Lists have no pin, so the app says which market it is showing (?country=),
 * and without that the last market the customer used is taken. A header is
 * never read: X-Country means nothing on a customer's request.
 */
const { Customer } = require("../../../clicks-shared/models");
const {
  DEFAULT_COUNTRY_CODE,
  listActiveCountries,
  normalizeCode,
  countryMatch,
} = require("../../../clicks-shared/services/countryRegistry");

/** The market code a customer's list shows. */
async function customerListMarket(req) {
  const asked = normalizeCode(req.query?.country);
  if (asked) {
    const active = await listActiveCountries();
    if (active.some((c) => c.code === asked)) return asked;
  }
  return req.customerMarket || DEFAULT_COUNTRY_CODE;
}

/** The Mongo filter for that market's rows. */
async function customerListFilter(req) {
  return countryMatch(await customerListMarket(req));
}

/** Notes the market of the customer's latest SOS or booking. Never throws. */
async function rememberCustomerMarket(customerId, code) {
  const market = normalizeCode(code);
  if (!customerId || !market) return;
  try {
    await Customer.updateOne(
      { _id: customerId, lastMarketCode: { $ne: market } },
      { $set: { lastMarketCode: market } }
    );
  } catch (err) {
    console.error("rememberCustomerMarket failed:", err.message);
  }
}

module.exports = { customerListMarket, customerListFilter, rememberCustomerMarket };
