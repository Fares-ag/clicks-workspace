/**
 * The country whose books this finance portal keeps.
 *
 * The server says which at sign-in (`market` in the sign-in answer) and again
 * from GET /finance/me: each country has its own finance team. Someone who
 * keeps the books of several countries chooses one after signing in (see
 * components/CountryPicker.jsx); it is then the chosen one. It decides the
 * currency written beside amounts and the clock dates are read in. Qatar
 * until the server says otherwise, which is what every screen said before
 * there was more than one country.
 *
 * The store sets it whenever the signed-in user or the country changes.
 */
const QATAR = Object.freeze({
  code: "QA",
  name: "Qatar",
  currency: "QAR",
  timezone: "Asia/Qatar",
});

let current = QATAR;

/** Called by the store whenever the signed-in user (and so the country) changes. */
export function setCurrentMarket(market) {
  if (!market || !market.code || !market.currency) {
    current = QATAR;
    return;
  }
  current = {
    code: String(market.code).toUpperCase(),
    name: market.name?.en || market.code,
    currency: String(market.currency).toUpperCase(),
    timezone: market.timezone || QATAR.timezone,
  };
}

export function currentMarket() {
  return current;
}

/** The currency written beside an amount: "QAR", "EGP". */
export function cur() {
  return current.currency;
}

/** The clock dates and times are shown in: "Asia/Qatar", "Africa/Cairo". */
export function tz() {
  return current.timezone;
}

/** "Qatar", "Egypt": for the few places that name the country. */
export function place() {
  return current.name;
}
