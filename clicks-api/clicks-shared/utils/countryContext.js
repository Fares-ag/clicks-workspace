/**
 * The market a piece of work is running in.
 *
 * Once a member of staff or a technician has signed in, everything their
 * request does runs "inside" their market: every read and update of a
 * market-owned collection is narrowed to that market by the model layer
 * (models/plugins/countryScope.js), so a list can never return another
 * market's rows because one controller forgot a filter.
 *
 * Work with no signed-in member of staff behind it has no scope and sees
 * everything: start-up, the background sweepers, webhooks, the sign-in routes
 * themselves, and customers (one account, used in every market; their reads
 * are narrowed by who owns the row, and by the market they ask for).
 *
 * Carried by AsyncLocalStorage, so it follows the request through every await
 * without being passed from function to function.
 */
const { AsyncLocalStorage } = require("node:async_hooks");
const {
  countryMatch,
  normalizeCode,
  DEFAULT_COUNTRY_CODE,
} = require("../services/countryRegistry");

const storage = new AsyncLocalStorage();

/**
 * A mongoose query does nothing until it is awaited, and it is narrowed (or
 * not) at that moment. One handed back un-run would be awaited by the caller,
 * outside the scope it was written for, so it is started here, inside.
 */
function started(result) {
  return result && typeof result.exec === "function" && typeof result.then === "function"
    ? result.exec()
    : result;
}

/** Runs `fn` with every market-owned query narrowed to `country`. */
function runInCountryScope(country, fn) {
  const code = normalizeCode(country?.code || country);
  if (!code) return fn();
  return storage.run({ code, country: typeof country === "object" ? country : null }, () =>
    started(fn())
  );
}

/** Runs `fn` seeing every market (head-office comparisons, maintenance). */
function runUnscoped(fn) {
  return storage.run(null, () => started(fn()));
}

/** The market code in force, or null when the work is not scoped. */
function currentCountryCode() {
  return storage.getStore()?.code || null;
}

/**
 * The time zone "today" is measured in: the market in force, else `fallback`.
 * (A scope entered with only a code has no clock of its own and falls back.)
 */
function currentTimezone(fallback) {
  return storage.getStore()?.country?.timezone || fallback;
}

/**
 * The currency amounts are in: the market in force, else `fallback`.
 * (For answers that name a currency beside a total of that market's jobs.)
 */
function currentCurrency(fallback) {
  return storage.getStore()?.country?.currency || fallback;
}

/**
 * The short form written in front of an amount. Qatar's screens have always
 * read "QR 150"; every other market uses its currency code.
 */
function currentCurrencyShort() {
  const currency = currentCurrency("QAR");
  return currency === "QAR" ? "QR" : currency;
}

/** The Mongo filter for the market in force, or null when not scoped. */
function currentCountryMatch() {
  const code = currentCountryCode();
  return code ? countryMatch(code) : null;
}

/**
 * A prefix that keeps one market's cached answers apart from another's. The
 * default market, and work outside any market, keep the keys they had before
 * markets existed.
 */
function cacheKeyScope() {
  const code = currentCountryCode();
  return !code || code === DEFAULT_COUNTRY_CODE ? "" : `country:${code}:`;
}

/** A stored key (a stats row, a lease) for the market in force. */
function marketKey(base) {
  const code = currentCountryCode();
  return !code || code === DEFAULT_COUNTRY_CODE ? base : `${base}:${code}`;
}

/**
 * A small in-process cache that holds one copy per market, so a roster or a
 * summary remembered for one market is never handed to another.
 *
 *   const memo = perMarketState(() => ({ at: 0, value: null }));
 *   memo.value            the state of the market in force
 *   memo.value = {...}    replace it
 *   memo.clearAll()       forget every market's copy
 */
function perMarketState(make) {
  const states = new Map();
  const key = () => currentCountryCode() || "*";
  return {
    get value() {
      const k = key();
      if (!states.has(k)) states.set(k, make());
      return states.get(k);
    },
    set value(next) {
      states.set(key(), next);
    },
    forEach(fn) {
      states.forEach((state) => fn(state));
    },
    clearAll() {
      states.clear();
    },
  };
}

/**
 * Express: keeps the rest of this request inside its market. Call it where
 * the market becomes known (after sign-in), in place of next().
 */
function continueInCountryScope(req, next) {
  if (!req?.country?.code) return next();
  req.countryScoped = true;
  return runInCountryScope(req.country, () => next());
}

/**
 * Wraps a middleware that can lose the scope while it works (anything that
 * waits on the request's own stream events, such as a file upload) so the
 * handlers after it are back inside the request's market.
 */
function keepCountryScope(middleware) {
  return function scopeKeeping(req, res, next) {
    middleware(req, res, (err) => {
      if (!req.countryScoped || !req.country?.code) return next(err);
      return runInCountryScope(req.country, () => next(err));
    });
  };
}

module.exports = {
  runInCountryScope,
  runUnscoped,
  currentCountryCode,
  currentTimezone,
  currentCurrency,
  currentCurrencyShort,
  currentCountryMatch,
  cacheKeyScope,
  marketKey,
  perMarketState,
  continueInCountryScope,
  keepCountryScope,
};
