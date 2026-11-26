/**
 * Money for head office: every amount in the country's own currency and in
 * US dollars, and sums across countries in US dollars only.
 *
 * The rate is "units of the country's currency for one US dollar". Head
 * office sets it per country (Country.usdRate). Currencies pegged to the
 * dollar have a built-in rate, so Qatar needs nothing set. A currency that
 * floats (the Egyptian pound) has no rate until head office gives one, and
 * its dollar figures are then null: shown as "not set", never guessed.
 *
 * One rate is in force at a time and is applied to every period shown. It is
 * a reporting rate for comparing countries, not an accounting conversion.
 */

/** Official pegs to the US dollar. */
const PEGGED_PER_USD = Object.freeze({
  USD: 1,
  QAR: 3.64,
  AED: 3.6725,
  SAR: 3.75,
  BHD: 0.376,
  OMR: 0.3845,
  JOD: 0.709,
});

const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

/** The rate in force for a country, or null when none is known. */
function usdRateOf(country) {
  const set = Number(country?.usdRate);
  if (Number.isFinite(set) && set > 0) return set;
  const pegged = PEGGED_PER_USD[String(country?.currency || "").toUpperCase()];
  return pegged || null;
}

/** Where the rate comes from: "set" by head office, a "peg", or "none". */
function usdRateSource(country) {
  const set = Number(country?.usdRate);
  if (Number.isFinite(set) && set > 0) return "set";
  return PEGGED_PER_USD[String(country?.currency || "").toUpperCase()] ? "peg" : "none";
}

/** `amount` of the country's currency in US dollars, or null without a rate. */
function toUsd(amount, country) {
  const rate = usdRateOf(country);
  const value = Number(amount);
  if (!rate || !Number.isFinite(value)) return null;
  return round2(value / rate);
}

/** An amount as head office shows it: its own currency, and dollars. */
function money(amount, country) {
  const value = Number.isFinite(Number(amount)) ? round2(amount) : 0;
  return { amount: value, currency: country?.currency || null, usd: toUsd(value, country) };
}

/**
 * The sum of several countries' amounts, in US dollars.
 * @param {Array<{ usd: number|null }>} parts
 * @returns {{ usd: number, complete: boolean }} `complete` is false when a
 *   country with money had no rate and so is missing from the sum.
 */
function sumUsd(parts) {
  let usd = 0;
  let complete = true;
  for (const part of parts || []) {
    if (!part) continue;
    if (part.usd == null) {
      if (Number(part.amount) !== 0) complete = false;
      continue;
    }
    usd += part.usd;
  }
  return { usd: round2(usd), complete };
}

module.exports = { PEGGED_PER_USD, usdRateOf, usdRateSource, toUsd, money, sumUsd, round2 };
