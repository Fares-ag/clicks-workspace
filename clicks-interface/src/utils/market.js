/**
 * The country this admin is working in, for the words on the screen: which
 * currency to write beside an amount, and whose clock "today" means, and for
 * the maps: where they open.
 *
 * It is set once, before any page is drawn (components/MarketGate.jsx), from
 * what the server says about the signed-in person's country. Until then, and
 * if that cannot be loaded, it is Qatar, which is what every screen said
 * before there was more than one country.
 */
import { COUNTRIES } from "./countryCallingCodes.js";

const QATAR = Object.freeze({
  code: "QA",
  brandName: "Sanad RSA",
  currency: "QAR",
  timezone: "Asia/Qatar",
  place: "Qatar",
  mapCenter: Object.freeze({ lat: 25.276987, lng: 51.520008 }),
  callingCode: "+974",
});

/**
 * The country's calling code as head office set it ("+20"), else the one the
 * phone list knows for its code, else Qatar's.
 */
function callingCodeOf(country) {
  const set = String(country?.callingCode || "").trim();
  if (/^\+[1-9]\d{0,3}$/.test(set)) return set;
  const known = COUNTRIES.find((c) => c.iso === country?.code);
  return known ? known.code : QATAR.callingCode;
}

let current = QATAR;

/**
 * The country's map centre as head office set it (Country.mapCenter), or
 * Qatar's when it is missing or unusable. 0,0 is a blank setting, not a place.
 */
function mapCenterOf(country) {
  const lat = Number(country?.mapCenter?.lat);
  const lng = Number(country?.mapCenter?.lng);
  const usable =
    Number.isFinite(lat) && Number.isFinite(lng) &&
    Math.abs(lat) <= 90 && Math.abs(lng) <= 180 &&
    !(lat === 0 && lng === 0);
  return usable ? Object.freeze({ lat, lng }) : QATAR.mapCenter;
}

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
    mapCenter: mapCenterOf(country),
    callingCode: callingCodeOf(country),
  };
}

/**
 * The prefix a new phone number box starts on: +20 in Egypt's office, +974
 * in Qatar's. Egypt's office typed local numbers into a box that started on
 * +974, and they were saved as Qatar numbers (18 Dec 2026). Read it when the
 * form opens, not when the file loads: the country is set after that.
 */
export function marketCallingCode() {
  return current.callingCode;
}

/**
 * Where this country's maps open: Cairo for Egypt, Doha for Qatar. The same
 * object every time until the country changes (the map library moves the map
 * back whenever it is handed a new centre object).
 */
export function marketMapCenter() {
  return current.mapCenter;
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
