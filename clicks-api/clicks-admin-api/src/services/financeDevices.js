/**
 * Sanad Finance, the finance team's phone app: the phones that get finance
 * alerts, and which alerts each wants. A person only ever sees and changes
 * their own phones. The full push token is never answered back; the app
 * keeps its own.
 */
const { FinanceDevice } = require("../../../clicks-shared/models");
const { countryCodeOf } = require("../../../clicks-shared/services/countryRegistry");

const PLATFORMS = ["android", "ios"];
const LANGUAGES = ["en", "ar"];
const isId = (value) => /^[0-9a-f]{24}$/i.test(String(value || ""));
const clean = (value, max) => String(value ?? "").trim().slice(0, max);

const DEFAULT_PREFS = { moneyRequests: true, packageSales: true, refunds: true };

/** Answer key → stored key. */
const PREF_KEYS = [
  ["money_requests", "moneyRequests"],
  ["package_sales", "packageSales"],
  ["refunds", "refunds"],
];

function shape(row) {
  const prefs = row.prefs || {};
  return {
    id: String(row._id),
    platform: row.platform,
    model: row.model || "",
    app_version: row.appVersion || "",
    language: row.language || "en",
    token_end: String(row.token || "").slice(-6),
    prefs: {
      money_requests: prefs.moneyRequests !== false,
      package_sales: prefs.packageSales !== false,
      refunds: prefs.refunds !== false,
    },
    last_seen_at: row.lastSeenAt || null,
    created_at: row.createdAt || null,
  };
}

/**
 * Registers the caller's phone, or brings an already known one up to date
 * (the app calls this on every start). A token another person had moves to
 * the caller, with the default alerts.
 */
async function register(body, user) {
  const token = clean(body?.token, 4096);
  if (token.length < 10) return { error: "The push token is missing" };
  const platform = clean(body?.platform, 10).toLowerCase();
  if (!PLATFORMS.includes(platform)) return { error: "Platform must be android or ios" };
  const language = clean(body?.language, 5).toLowerCase() || "en";
  if (!LANGUAGES.includes(language)) return { error: "Language must be en or ar" };
  const fields = {
    financeUser: user._id,
    platform,
    model: clean(body?.model, 80),
    appVersion: clean(body?.appVersion ?? body?.app_version, 40),
    language,
    // The owner's home country, for the record. Which alerts the phone gets
    // follows its owner's countries as they are at the time of the alert
    // (services/financeAlertWatcher.js), not this.
    countryCode: countryCodeOf(user),
    lastSeenAt: new Date(),
  };

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const existing = await FinanceDevice.findOne({ token }).lean();
    if (existing) {
      const moved = String(existing.financeUser) !== String(user._id);
      const row = await FinanceDevice.findByIdAndUpdate(
        existing._id,
        { $set: { ...fields, ...(moved ? { prefs: DEFAULT_PREFS } : {}) } },
        { new: true }
      ).lean();
      if (row) return { device: shape(row), created: false, moved };
      continue;
    }
    try {
      const row = await FinanceDevice.create({ ...fields, token });
      return { device: shape(row.toObject()), created: true, moved: false };
    } catch (err) {
      // Registered at the same moment from a second request: take that row.
      if (err?.code !== 11000) throw err;
    }
  }
  return { error: "The phone was not registered, try again" };
}

async function listFor(user) {
  const rows = await FinanceDevice.find({ financeUser: user._id }).sort({ lastSeenAt: -1 }).lean();
  return { devices: rows.map(shape) };
}

/** Changes which alerts one of the caller's own phones gets, or its language. */
async function setPrefs(id, body, user) {
  if (!isId(id)) return { error: "That phone is not registered", status: 404 };
  const set = {};
  for (const [key, field] of PREF_KEYS) {
    if (body?.[key] === undefined) continue;
    if (typeof body[key] !== "boolean") return { error: `${key} must be true or false` };
    set[`prefs.${field}`] = body[key];
  }
  if (body?.language !== undefined) {
    if (!LANGUAGES.includes(body.language)) return { error: "Language must be en or ar" };
    set.language = body.language;
  }
  if (!Object.keys(set).length) return { error: "Nothing to change" };
  const row = await FinanceDevice.findOneAndUpdate({ _id: id, financeUser: user._id }, { $set: set }, { new: true }).lean();
  if (!row) return { error: "That phone is not registered", status: 404 };
  return { device: shape(row) };
}

/** Takes one of the caller's own phones off (signing out of the app). */
async function remove(id, user) {
  if (!isId(id)) return { error: "That phone is not registered", status: 404 };
  const row = await FinanceDevice.findOneAndDelete({ _id: id, financeUser: user._id }).lean();
  if (!row) return { error: "That phone is not registered", status: 404 };
  return { removed: true, id: String(row._id) };
}

module.exports = { register, listFor, setPrefs, remove, shape, DEFAULT_PREFS };
