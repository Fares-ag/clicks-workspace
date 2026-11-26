/**
 * Country registry: the one place that knows which markets exist.
 *
 *   getCountry(code)        the market's full config (cached 15 s)
 *   requireCountry(req)     the market of this request, or 400 COUNTRY_REQUIRED
 *   listActiveCountries()   markets the apps may offer
 *   seedQatarCountry()      makes the Qatar row on first boot, then leaves it
 *
 * Rows written before markets existed have no countryCode. They are Qatar's:
 * countryCodeOf(doc) reads them as "QA", and countryMatch("QA") finds them.
 * scripts/backfill-country-qa.js writes the field onto them.
 */
const mongoose = require("mongoose");
const Country = require("../models/Country");

/** The market every row belonged to before markets existed. */
const DEFAULT_COUNTRY_CODE = "QA";
const CACHE_MS = 15_000;

/**
 * Qatar as the server ran it before markets existed. Used to make the row on
 * first boot, and as the answer while the row does not exist yet (a fresh
 * database, a unit test), so Qatar never depends on a seed having run.
 */
const QATAR_COUNTRY = Object.freeze({
  code: "QA",
  active: true,
  brandName: "Sanad RSA",
  legalName: "Sanad RSA",
  names: Object.freeze({ en: "Qatar", ar: "قطر" }),
  timezone: "Asia/Qatar",
  callingCode: "+974",
  nationalLength: Object.freeze({ min: 8, max: 8 }),
  currency: "QAR",
  mapCenter: Object.freeze({ lat: 25.2854, lng: 51.531 }),
  // "" = the support number from App Settings, as today.
  supportPhone: "",
  paymentAdapter: "skipcash",
  // Qatar's switches stay the server's environment switches, read live.
  flagsFromServer: true,
});

const FLAG_KEYS = [
  "publicSos",
  "publicSignup",
  "customerMembership",
  "jobCardPay",
  "membershipCard",
  "membershipAutoRenew",
  "savedCards",
];
/** Switches that need a card gateway. Off wherever the adapter is cash only. */
const CARD_FLAG_KEYS = ["jobCardPay", "membershipCard", "membershipAutoRenew", "savedCards"];

let cache = new Map(); // code -> { at, doc }
let listCache = null; // { at, docs }

function normalizeCode(code) {
  return String(code == null ? "" : code).trim().toUpperCase();
}

/**
 * The _id of a market's row, worked out from its code ("QA" always gives the
 * same id). A market can then exist only once whatever happens: production
 * does not build indexes at start-up, so the unique index on `code` may not
 * be there on the day two servers start together and both try to make Qatar.
 * The second insert collides on _id, which is always unique.
 */
function countryId(code) {
  const hex = Buffer.from(normalizeCode(code), "ascii").toString("hex");
  return new mongoose.Types.ObjectId(hex.padEnd(24, "0").slice(0, 24));
}

/** Makes the row unless it exists. True when this call made it. */
async function insertOnce(code, fields) {
  const key = normalizeCode(code);
  try {
    const res = await Country.updateOne(
      { code: key },
      { $setOnInsert: { ...fields, _id: countryId(key) } },
      { upsert: true, setDefaultsOnInsert: false, timestamps: true }
    );
    return res.upsertedCount === 1;
  } catch (err) {
    // Another server made it in the same moment.
    if (err?.code === 11000) return false;
    throw err;
  }
}

function clearCountryCache() {
  cache = new Map();
  listCache = null;
}

function builtInDefault() {
  return {
    ...QATAR_COUNTRY,
    names: { ...QATAR_COUNTRY.names },
    nationalLength: { ...QATAR_COUNTRY.nationalLength },
    mapCenter: { ...QATAR_COUNTRY.mapCenter },
    flags: {},
  };
}

/**
 * The market's config, or null when no such market exists. The default market
 * always answers: from its row, or from the built-in values when the row is
 * missing or cannot be read.
 */
async function getCountry(code) {
  const key = normalizeCode(code) || DEFAULT_COUNTRY_CODE;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.doc;

  let doc = null;
  try {
    doc = await Country.findOne({ code: key }).lean();
  } catch (err) {
    if (key !== DEFAULT_COUNTRY_CODE) throw err;
    console.error("[countries] read failed, using built-in Qatar:", err.message);
    return builtInDefault();
  }
  if (!doc && key === DEFAULT_COUNTRY_CODE) doc = builtInDefault();
  cache.set(key, { at: Date.now(), doc });
  return doc;
}

/** The market of the row: its own country, or Qatar for rows from before markets. */
function countryCodeOf(doc) {
  return normalizeCode(doc?.countryCode) || DEFAULT_COUNTRY_CODE;
}

/** The full config of the market a row belongs to. */
async function countryOf(doc) {
  return (await getCountry(countryCodeOf(doc))) || getCountry(DEFAULT_COUNTRY_CODE);
}

/** The market of this request, or a 400 the client can read. */
function requireCountry(req) {
  if (req?.country?.code) return req.country;
  const err = new Error("Country is required");
  err.status = 400;
  err.code = "COUNTRY_REQUIRED";
  throw err;
}

async function listCountries() {
  if (listCache && Date.now() - listCache.at < CACHE_MS) return listCache.docs;
  let docs = await Country.find({}).sort({ code: 1 }).lean();
  if (!docs.some((c) => c.code === DEFAULT_COUNTRY_CODE)) {
    docs = [builtInDefault(), ...docs];
  }
  listCache = { at: Date.now(), docs };
  return docs;
}

/** Markets that take new bookings. Inactive ones are never shown to the apps. */
async function listActiveCountries() {
  return (await listCountries()).filter((c) => c.active === true);
}

// ---------------------------------------------------------------------------
// Filters and stamps
// ---------------------------------------------------------------------------

/**
 * Matches Qatar's rows, including the ones written before markets existed
 * (no countryCode, or null). In MongoDB `$in: [null]` matches both "null" and
 * "field is absent", so this is the same as
 *   { $or: [{countryCode: "QA"}, {countryCode: {$exists: false}}, {countryCode: null}] }
 * but it has no $or of its own and can be merged into a filter that has one.
 */
function qaOrLegacyFilter() {
  return { countryCode: { $in: [DEFAULT_COUNTRY_CODE, null] } };
}

/** The filter for one market's rows. */
function countryMatch(code) {
  const key = normalizeCode(code) || DEFAULT_COUNTRY_CODE;
  return key === DEFAULT_COUNTRY_CODE ? qaOrLegacyFilter() : { countryCode: key };
}

/**
 * `filter` narrowed to a market's customers. A customer is one account in
 * every market, so "a market's customers" means the people who signed up
 * there or whose latest SOS or booking was there. Uses $and, so it can be
 * added to a filter that already has an $or.
 */
function customersOfMarket(filter, code) {
  const key = normalizeCode(code) || DEFAULT_COUNTRY_CODE;
  const base = filter || {};
  return {
    ...base,
    $and: [...(base.$and || []), { $or: [countryMatch(key), { lastMarketCode: key }] }],
  };
}

/** `filter` narrowed to the market of this request. */
function withCountry(filter, req) {
  return { ...(filter || {}), ...countryMatch(requireCountry(req).code) };
}

/** What a new job copies from its market, so old receipts never change. */
function jobCountryFields(country) {
  const c = country || QATAR_COUNTRY;
  return { countryCode: c.code, currency: c.currency, legalName: c.legalName };
}

// ---------------------------------------------------------------------------
// Switches
// ---------------------------------------------------------------------------

/** The server's launch flags (featureFlags.getLaunchFlags) in a market's shape. */
function countryFlagsFromLaunchFlags(launch = {}) {
  return {
    publicSos: launch.publicSos === true,
    publicSignup: launch.publicSignup === true,
    customerMembership: launch.customerMembership === true,
    jobCardPay: launch.skipcash === true,
    membershipCard: launch.membershipCard === true,
    membershipAutoRenew: launch.membershipAutoRenew === true,
    savedCards: launch.savedCards === true,
  };
}

/**
 * The switches in force for a market.
 *
 * A market with flagsFromServer (Qatar) gets the server's own switches,
 * unchanged. Any other market needs BOTH the server switch and its own stored
 * switch on, and its card switches are off unless its adapter is a card
 * gateway.
 *
 * @param {object} country
 * @param {object} launch  featureFlags.getLaunchFlags()
 */
function marketFlags(country, launch = {}) {
  const server = countryFlagsFromLaunchFlags(launch);
  if (!country || country.flagsFromServer === true) return server;
  const stored = country.flags || {};
  const hasCards = country.paymentAdapter === "skipcash";
  const out = {};
  for (const key of FLAG_KEYS) {
    const cardOk = !CARD_FLAG_KEYS.includes(key) || hasCards;
    out[key] = cardOk && server[key] === true && stored[key] === true;
  }
  return out;
}

/**
 * May this market take card payments? Only the default market: its gateway
 * (SkipCash) is a Qatar merchant account. Other markets are cash only until
 * they get a gateway of their own.
 */
function cardGatewayAllowed(code) {
  return normalizeCode(code) === DEFAULT_COUNTRY_CODE;
}

/**
 * Refuses a card payment in a market that has no card gateway. Called where a
 * checkout is about to be opened, so a cash-only market's customer is never
 * sent to another market's payment page.
 */
function assertCardGateway(country) {
  if (country && country.paymentAdapter === "skipcash" && cardGatewayAllowed(country.code)) return;
  const err = new Error("Card payment is not available here. Please pay in cash.");
  err.status = 400;
  err.code = "CARD_NOT_AVAILABLE";
  throw err;
}

// ---------------------------------------------------------------------------
// Public shape
// ---------------------------------------------------------------------------

/** What the apps are told about a market (GET /api/config/public). */
function marketPayload(country) {
  return {
    code: country.code,
    brand_name: country.brandName,
    name: { en: country.names?.en || "", ar: country.names?.ar || "" },
    currency: country.currency,
    calling_code: country.callingCode,
    national_length: {
      min: country.nationalLength?.min,
      max: country.nationalLength?.max,
    },
    timezone: country.timezone,
    map_center: { lat: country.mapCenter?.lat, lng: country.mapCenter?.lng },
    payment_adapter: country.paymentAdapter,
  };
}

// ---------------------------------------------------------------------------
// Seeds
// ---------------------------------------------------------------------------

/**
 * Makes the Qatar row if there is none. Safe to call on every boot and from
 * both APIs: it only ever inserts ($setOnInsert), so nothing an admin has
 * edited is overwritten.
 *
 * @param {{ flags?: object }} [options]
 *   flags: the server's switches right now, in a market's shape
 *   (countryFlagsFromLaunchFlags). The customer API passes them, because it is
 *   the server those switches belong to; they are stored once as a record.
 */
async function seedQatarCountry({ flags } = {}) {
  const insert = { ...builtInDefault() };
  delete insert.code;
  delete insert.flags;
  if (flags) insert.flags = pickFlags(flags);

  await insertOnce(DEFAULT_COUNTRY_CODE, insert);
  if (flags) {
    // The admin API may have made the row first, without the switches.
    await Country.updateOne(
      { code: DEFAULT_COUNTRY_CODE, flags: { $exists: false } },
      { $set: { flags: pickFlags(flags) } }
    );
  }
  clearCountryCache();
  return Country.findOne({ code: DEFAULT_COUNTRY_CODE }).lean();
}

function pickFlags(flags) {
  const out = {};
  for (const key of FLAG_KEYS) out[key] = flags?.[key] === true;
  return out;
}

/** A rectangle as the GeoJSON polygon a drawn zone is stored as. */
function boxZone(id, name, { minLat, maxLat, minLng, maxLng }, at) {
  const shape = {
    type: "Polygon",
    coordinates: [
      [
        [minLng, minLat],
        [maxLng, minLat],
        [maxLng, maxLat],
        [minLng, maxLat],
        [minLng, minLat],
      ],
    ],
  };
  return { id, name, draft: shape, published: shape, publishedAt: at, publishedBy: null };
}

/**
 * Egypt and Abu Dhabi for a developer's machine or a staging server.
 *
 * Both are made CLOSED (active: false), cash only, with no packages and no
 * card switches, and with one city-sized zone each: New Cairo, and Abu Dhabi
 * city (which must not reach Dubai). Nothing here is a whole country.
 */
function stagingMarkets(now = new Date()) {
  const flags = pickFlags({ publicSos: true, publicSignup: true });
  return [
    {
      code: "EG",
      active: false,
      // One brand in every market (owner, 26 Nov 2026). The legal name is the
      // issuer on receipts; head office sets it when the market has its own.
      brandName: "Sanad RSA",
      legalName: "Sanad RSA",
      names: { en: "Egypt", ar: "مصر" },
      timezone: "Africa/Cairo",
      callingCode: "+20",
      nationalLength: { min: 10, max: 10 },
      currency: "EGP",
      mapCenter: { lat: 30.03, lng: 31.47 },
      supportPhone: "",
      paymentAdapter: "cash_only",
      flagsFromServer: false,
      flags,
      zones: [
        boxZone("eg-new-cairo", "New Cairo", { minLat: 29.9, maxLat: 30.15, minLng: 31.2, maxLng: 31.7 }, now),
      ],
    },
    {
      code: "AE",
      active: false,
      brandName: "Sanad RSA",
      legalName: "Sanad RSA",
      names: { en: "United Arab Emirates", ar: "الإمارات" },
      timezone: "Asia/Dubai",
      callingCode: "+971",
      nationalLength: { min: 9, max: 9 },
      currency: "AED",
      mapCenter: { lat: 24.45, lng: 54.38 },
      supportPhone: "",
      paymentAdapter: "cash_only",
      flagsFromServer: false,
      flags,
      zones: [
        boxZone("ae-abu-dhabi", "Abu Dhabi", { minLat: 24.2, maxLat: 24.6, minLng: 54.2, maxLng: 54.7 }, now),
      ],
    },
  ];
}

/**
 * Makes the staging markets if they do not exist ($setOnInsert, like the
 * Qatar seed: a row that is already there is left exactly as it is). Refuses
 * to run on production: a market is opened there by head office, on purpose,
 * never by a seed.
 */
async function seedStagingMarkets({ env = process.env } = {}) {
  if (env.NODE_ENV === "production") {
    throw new Error("seedStagingMarkets refuses to run with NODE_ENV=production");
  }
  const made = [];
  for (const market of stagingMarkets()) {
    const { code, ...insert } = market;
    made.push({ code, created: await insertOnce(code, insert) });
  }
  clearCountryCache();
  return made;
}

module.exports = {
  DEFAULT_COUNTRY_CODE,
  QATAR_COUNTRY,
  FLAG_KEYS,
  CARD_FLAG_KEYS,
  getCountry,
  countryOf,
  requireCountry,
  listCountries,
  listActiveCountries,
  countryCodeOf,
  qaOrLegacyFilter,
  countryMatch,
  withCountry,
  customersOfMarket,
  jobCountryFields,
  countryFlagsFromLaunchFlags,
  marketFlags,
  cardGatewayAllowed,
  assertCardGateway,
  marketPayload,
  seedQatarCountry,
  seedStagingMarkets,
  stagingMarkets,
  clearCountryCache,
  normalizeCode,
  countryId,
};
