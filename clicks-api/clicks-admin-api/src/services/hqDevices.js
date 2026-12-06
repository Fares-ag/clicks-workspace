/**
 * QTree HQ, the head office phone app: the phones that get head office's
 * pushes, and what each one wants. Every answer is snake_case like the rest
 * of head office. The full push token is never answered back; the app keeps
 * its own, and the People screen only needs to tell phones apart.
 */
const { Admin, HqDevice } = require("../../../clicks-shared/models");

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const PLATFORMS = ["android", "ios"];
const isId = (value) => /^[0-9a-f]{24}$/i.test(String(value || ""));
const clean = (value, max) => String(value ?? "").trim().slice(0, max);

function shape(row) {
  const prefs = row.prefs || {};
  return {
    id: String(row._id),
    admin_id: String(row.admin),
    platform: row.platform,
    model: row.model || "",
    app_version: row.appVersion || "",
    token_end: String(row.token || "").slice(-6),
    prefs: {
      urgent: prefs.urgent !== false,
      warnings: prefs.warnings !== false,
      summary: prefs.summary !== false,
      quiet_from: prefs.quietFrom || "23:00",
      quiet_to: prefs.quietTo || "07:00",
      urgent_in_quiet: prefs.urgentInQuiet !== false,
    },
    last_seen_at: row.lastSeenAt || null,
    created_at: row.createdAt || null,
  };
}

const DEFAULT_PREFS = {
  urgent: true,
  warnings: true,
  summary: true,
  quietFrom: "23:00",
  quietTo: "07:00",
  urgentInQuiet: true,
};

/**
 * Registers the caller's phone, or brings an already known one up to date.
 * A token another person had moves to the caller, with fresh preferences.
 */
async function register(body = {}, adminId) {
  const token = clean(body.token, 4096);
  if (token.length < 10) return { error: "The push token is missing" };
  const platform = clean(body.platform, 10).toLowerCase();
  if (!PLATFORMS.includes(platform)) return { error: "Platform must be android or ios" };
  const model = clean(body.model, 80);
  const appVersion = clean(body.appVersion ?? body.app_version, 40);
  const now = new Date();

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const existing = await HqDevice.findOne({ token }).lean();
    if (existing) {
      const moved = String(existing.admin) !== String(adminId);
      const row = await HqDevice.findByIdAndUpdate(
        existing._id,
        {
          $set: {
            admin: adminId,
            platform,
            model,
            appVersion,
            lastSeenAt: now,
            ...(moved ? { prefs: DEFAULT_PREFS } : {}),
          },
        },
        { new: true }
      ).lean();
      if (row) return { device: shape(row), created: false, moved };
      continue;
    }
    try {
      const row = await HqDevice.create({ admin: adminId, token, platform, model, appVersion, lastSeenAt: now });
      return { device: shape(row.toObject()), created: true, moved: false };
    } catch (err) {
      // Registered at the same moment from a second request: take that row.
      if (err?.code !== 11000) throw err;
    }
  }
  return { error: "The phone was not registered, try again" };
}

async function listFor(adminId) {
  const rows = await HqDevice.find({ admin: adminId }).sort({ lastSeenAt: -1 }).lean();
  return { devices: rows.map(shape) };
}

/** A person's phones, for the People screen. */
async function listForPerson(personId) {
  if (!isId(personId)) return { error: "That person does not exist", status: 404 };
  const person = await Admin.findById(personId).select("_id").lean();
  if (!person) return { error: "That person does not exist", status: 404 };
  return listFor(personId);
}

const BOOL_KEYS = [
  ["urgent", "urgent"],
  ["warnings", "warnings"],
  ["summary", "summary"],
  ["urgent_in_quiet", "urgentInQuiet"],
  ["urgentInQuiet", "urgentInQuiet"],
];
const TIME_KEYS = [
  ["quiet_from", "quietFrom"],
  ["quietFrom", "quietFrom"],
  ["quiet_to", "quietTo"],
  ["quietTo", "quietTo"],
];

/** Changes the preferences of one of the caller's own phones. */
async function setPrefs(id, body = {}, adminId) {
  if (!isId(id)) return { error: "That phone is not registered", status: 404 };
  const set = {};
  for (const [key, field] of BOOL_KEYS) {
    if (body[key] === undefined) continue;
    if (typeof body[key] !== "boolean") return { error: `${key} must be true or false` };
    set[`prefs.${field}`] = body[key];
  }
  for (const [key, field] of TIME_KEYS) {
    if (body[key] === undefined) continue;
    if (typeof body[key] !== "string" || !HHMM.test(body[key])) return { error: `${key} must be a time like 23:00` };
    set[`prefs.${field}`] = body[key];
  }
  if (!Object.keys(set).length) return { error: "Nothing to change" };
  const row = await HqDevice.findOneAndUpdate({ _id: id, admin: adminId }, { $set: set }, { new: true }).lean();
  if (!row) return { error: "That phone is not registered", status: 404 };
  return { device: shape(row) };
}

/**
 * Takes a phone off. Without `personId` only the caller's own phone; with it,
 * a phone of that person (head office tidying up the People screen).
 */
async function remove(id, adminId, personId = null) {
  if (!isId(id) || (personId && !isId(personId))) return { error: "That phone is not registered", status: 404 };
  const row = await HqDevice.findOneAndDelete({ _id: id, admin: personId || adminId }).lean();
  if (!row) return { error: "That phone is not registered", status: 404 };
  return { removed: true, id: String(row._id), admin_id: String(row.admin) };
}

module.exports = { register, listFor, listForPerson, setPrefs, remove, shape, DEFAULT_PREFS };
