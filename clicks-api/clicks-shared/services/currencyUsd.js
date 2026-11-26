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
 * It is a reporting rate for comparing countries, not an accounting
 * conversion. When head office changes a rate, months already reported keep
 * the rate they had (Country.usdRateHistory): monthly figures use the rate of
 * their month, everything "as it stands now" uses the rate in force.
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

/** The rate that was in force in a month ("2026-11"), or the current one when no history is kept. */
function usdRateForMonth(country, month) {
  const history = (country?.usdRateHistory || [])
    .filter((h) => h && h.from && Number(h.rate) > 0)
    .sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0));
  let rate = null;
  for (const entry of history) {
    if (entry.from <= month) rate = Number(entry.rate);
  }
  return rate ?? usdRateOf(country);
}

/** The same country as it was priced in a month: pass it to `money` for that month's figures. */
function countryInMonth(country, month) {
  if (!country?.usdRateHistory?.length) return country;
  return { ...country, usdRate: usdRateForMonth(country, month) };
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

module.exports = {
  PEGGED_PER_USD,
  usdRateOf,
  usdRateForMonth,
  countryInMonth,
  usdRateSource,
  toUsd,
  money,
  sumUsd,
  round2,
};
