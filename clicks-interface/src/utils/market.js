/**
 * The country this admin is working in, for the words on the screen: which
 * currency to write beside an amount, and whose clock "today" means.
 *
 * It is set once, before any page is drawn (components/MarketGate.jsx), from
 * what the server says about the signed-in person's country. Until then, and
 * if that cannot be loaded, it is Qatar, which is what every screen said
 * before there was more than one country.
 */
const QATAR = Object.freeze({
  code: "QA",
  brandName: "Sanad RSA",
  currency: "QAR",
  timezone: "Asia/Qatar",
  place: "Qatar",
});

let current = QATAR;

export function setCurrentMarket(country) {
  if (!country || !country.code) {
    current = QATAR;
    return;
  }
  current = {
    code: country.code,
    brandName: country.brandName || QATAR.brandName,
    currency: country.currency || QATAR.currency,
    timezone: country.timezone || QATAR.timezone,
    place: country.names?.en || country.brandName || country.code,
  };
}

/**
 * What a country is called on screen: its own name ("Egypt"). The brand is
 * Sanad RSA in every country, so it never tells two countries apart.
 */
export function countryName(country) {
  return country?.names?.en || country?.name || country?.code || "";
}

export function currentMarket() {
  return current;
}

/** The currency's code: "QAR", "EGP", "AED". */
export function curCode() {
  return current.currency;
}

/**
 * The short form written beside amounts. Qatar's screens have always said
 * "QR" in some places; they still do. Other countries use their code.
 */
export function curShort() {
  return current.currency === "QAR" ? "QR" : current.currency;
}

/** The place whose clock "today" follows: "Qatar", "Egypt". */
export function marketPlace() {
  return current.place;
}
