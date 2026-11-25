/**
 * Ops settings resolver: admin-set OpsSetting rows override env defaults.
 *
 *   oncall_phones  <- OpsSetting "oncall_phones"  || env ONCALL_PHONE (comma-separated E.164)
 *   support_phone  <- OpsSetting "support_phone"  || env SUPPORT_PHONE
 *   phone_countries <- OpsSetting "phone_countries" || env OTP_ALLOWED_PREFIXES || "+974"
 *                      which countries' phone numbers customers may register
 *                      and receive codes on: { mode: "list", codes } or { mode: "all" }
 *   service_areas  <- OpsSetting "service_areas"  || Qatar
 *                      where customers may request SOS / book services
 *   service_booking <- OpsSetting "service_booking" || defaults
 *                      which services can be booked, which of them can be
 *                      asked for "now", how many bookings one time slot takes,
 *                      and when reminders / unanswered alerts go out
 *
 * Reads are cached briefly; the escalation sweeper runs every 30 seconds and
 * every customer session asks for the support number.
 */
const OpsSetting = require("../models/OpsSetting");
const { isKnownDialCode, SERVICE_AREA_PRESETS } = require("../utils/countries");
const { BOOKABLE_SERVICES, findBookableService } = require("../constants/bookableServices");

const OPS_SETTING_KEYS = [
  "oncall_phones",
  "support_phone",
  "phone_countries",
  "service_areas",
  "service_booking",
];
const MAX_SERVICE_AREAS = 50;
const E164 = /^\+[1-9]\d{7,14}$/;
const CACHE_MS = 15_000;

let cache = null; // { at, values }

function normalizePhone(raw) {
  if (raw == null) return null;
  const compact = String(raw).replace(/[\s()-]/g, "").trim();
  if (!compact) return null;
  return E164.test(compact) ? compact : null;
}

/** Accepts an array or a comma-separated string; drops anything not E.164. */
function parsePhoneList(raw) {
  const parts = Array.isArray(raw)
    ? raw
    : String(raw == null ? "" : raw).split(",");
  const out = [];
  for (const part of parts) {
    const phone = normalizePhone(part);
    if (phone && !out.includes(phone)) out.push(phone);
  }
  return out;
}

/** Same as parsePhoneList but reports the entries that are not valid E.164. */
function validatePhoneList(raw) {
  const parts = Array.isArray(raw)
    ? raw
    : String(raw == null ? "" : raw).split(",");
  const invalid = [];
  for (const part of parts) {
    const trimmed = String(part == null ? "" : part).trim();
    if (!trimmed) continue;
    if (!normalizePhone(trimmed)) invalid.push(trimmed);
  }
  return { phones: parsePhoneList(raw), invalid };
}

// ---------------------------------------------------------------------------
// Customer phone policy
// ---------------------------------------------------------------------------

/** Env default: OTP_ALLOWED_PREFIXES (comma-separated; "+" alone = all). */
function envPhonePolicy(env = process.env) {
  const raw = env.OTP_ALLOWED_PREFIXES;
  const list = String(raw == null || raw === "" ? "+974" : raw)
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => (p.startsWith("+") ? p : `+${p}`));
  if (list.includes("+")) return { mode: "all", codes: [] };
  return { mode: "list", codes: list.length ? [...new Set(list)] : ["+974"] };
}

/**
 * @returns {{ ok: true, value: {mode: "all"|"list", codes: string[]} | null } | { ok: false, error: string }}
 *   value null = clear the admin setting (fall back to env).
 */
function validatePhoneCountries(raw) {
  if (raw == null || raw === "") return { ok: true, value: null };
  if (typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "phone_countries must be { mode, codes }" };
  }
  if (raw.mode === "all") return { ok: true, value: { mode: "all", codes: [] } };
  if (raw.mode !== "list") return { ok: false, error: 'mode must be "list" or "all"' };
  const codes = Array.isArray(raw.codes)
    ? [...new Set(raw.codes.map((c) => String(c ?? "").trim()).filter(Boolean))]
    : [];
  if (!codes.length) return { ok: false, error: "Choose at least one country" };
  const unknown = codes.filter((c) => !isKnownDialCode(c));
  if (unknown.length) return { ok: false, error: `Unknown country codes: ${unknown.join(", ")}` };
  return { ok: true, value: { mode: "list", codes } };
}

// ---------------------------------------------------------------------------
// Service areas
// ---------------------------------------------------------------------------

/** The coverage before this setting existed: Qatar, SOS and services on. */
function defaultServiceAreas() {
  const qatar = SERVICE_AREA_PRESETS.find((p) => p.id === "qa");
  return [{ ...qatar, bounds: { ...qatar.bounds }, sos: true, services: true }];
}

const AREA_ID_RE = /^[a-z0-9][a-z0-9-]{0,31}$/;

/**
 * @returns {{ ok: true, value: object[] | null } | { ok: false, error: string }}
 *   value null = clear the admin setting (back to Qatar only). An empty list
 *   is treated as "clear": it would switch SOS off everywhere; to switch an
 *   area off, turn its own toggles off.
 */
function validateServiceAreas(raw) {
  if (raw == null || raw === "" || (Array.isArray(raw) && raw.length === 0)) {
    return { ok: true, value: null };
  }
  if (!Array.isArray(raw)) return { ok: false, error: "service_areas must be a list" };
  if (raw.length > MAX_SERVICE_AREAS) {
    return { ok: false, error: `At most ${MAX_SERVICE_AREAS} service areas` };
  }
  const seen = new Set();
  const out = [];
  for (const row of raw) {
    if (!row || typeof row !== "object") return { ok: false, error: "Each area must be an object" };
    const name = String(row.name ?? "").trim();
    if (!name || name.length > 60) return { ok: false, error: "Each area needs a name (1-60 characters)" };
    const id = String(row.id ?? "").trim().toLowerCase();
    if (!AREA_ID_RE.test(id)) {
      return { ok: false, error: `${name}: id must be lowercase letters, digits or dashes` };
    }
    if (seen.has(id)) return { ok: false, error: `Two areas share the id "${id}"` };
    seen.add(id);
    const b = row.bounds || {};
    const bounds = {
      minLat: Number(b.minLat),
      maxLat: Number(b.maxLat),
      minLng: Number(b.minLng),
      maxLng: Number(b.maxLng),
    };
    if (!Object.values(bounds).every(Number.isFinite)) {
      return { ok: false, error: `${name}: the four boundary values must be numbers` };
    }
    if (bounds.minLat < -90 || bounds.maxLat > 90 || bounds.minLng < -180 || bounds.maxLng > 180) {
      return { ok: false, error: `${name}: latitude is -90..90 and longitude -180..180` };
    }
    if (bounds.minLat >= bounds.maxLat || bounds.minLng >= bounds.maxLng) {
      return { ok: false, error: `${name}: south must be below north, and west below east` };
    }
    const country = String(row.country ?? "").trim().toUpperCase();
    if (country && !/^[A-Z]{2}$/.test(country)) {
      return { ok: false, error: `${name}: country must be a 2-letter code (e.g. QA)` };
    }
    out.push({
      id,
      name,
      country,
      bounds,
      sos: row.sos === true,
      services: row.services === true,
    });
  }
  return { ok: true, value: out };
}

/**
 * Booking rules before an admin changes anything: every service on, "now"
 * as the catalogue says, no limit per time slot, a reminder an hour ahead
 * and a staff alert when a booking has waited ten minutes.
 */
const BOOKING_NUMBER_RULES = {
  slot_capacity: { fallback: 0, max: 50 }, // bookings per time slot; 0 = no limit
  unanswered_minutes: { fallback: 10, max: 240 }, // 0 = never alert
  reminder_minutes: { fallback: 60, max: 1440 }, // 0 = no reminder
};

function defaultServiceBooking() {
  const out = {
    services: BOOKABLE_SERVICES.map((s) => ({
      type: s.type,
      enabled: true,
      allow_now: s.allow_now,
    })),
  };
  for (const [key, rule] of Object.entries(BOOKING_NUMBER_RULES)) out[key] = rule.fallback;
  return out;
}

/**
 * @returns {{ok: true, value: object|null} | {ok: false, error: string}}
 *   value null = clear the admin setting (back to the defaults). Services the
 *   admin did not mention keep their defaults, so the stored value always
 *   lists every bookable service.
 */
function validateServiceBooking(raw) {
  if (raw == null) return { ok: true, value: null };
  if (typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "service_booking must be an object" };
  }
  const value = defaultServiceBooking();

  if (raw.services != null) {
    if (!Array.isArray(raw.services)) {
      return { ok: false, error: "service_booking.services must be a list" };
    }
    for (const row of raw.services) {
      const known = findBookableService(row?.type);
      if (!known) {
        return { ok: false, error: `Not a bookable service: ${row?.type}` };
      }
      const target = value.services.find((s) => s.type === known.type);
      if (row.enabled != null) target.enabled = row.enabled === true;
      if (row.allow_now != null) target.allow_now = row.allow_now === true;
    }
    if (!value.services.some((s) => s.enabled)) {
      return { ok: false, error: "At least one service must stay on" };
    }
  }

  for (const [key, rule] of Object.entries(BOOKING_NUMBER_RULES)) {
    if (raw[key] == null || raw[key] === "") continue;
    const n = Number(raw[key]);
    if (!Number.isInteger(n) || n < 0 || n > rule.max) {
      return { ok: false, error: `${key} must be a whole number from 0 to ${rule.max}` };
    }
    value[key] = n;
  }
  return { ok: true, value };
}

async function loadStoredValues() {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.values;
  const rows = await OpsSetting.find({ key: { $in: OPS_SETTING_KEYS } }).lean();
  const values = {};
  for (const row of rows) values[row.key] = row;
  cache = { at: Date.now(), values };
  return values;
}

function clearOpsSettingsCache() {
  cache = null;
}

/**
 * Effective settings with their source, for the admin screen and for callers.
 * @returns {Promise<{ oncall_phones: {value: string[], source: string},
 *                     support_phone: {value: string|null, source: string} }>}
 */
async function getEffectiveOpsSettings() {
  let stored = {};
  try {
    stored = await loadStoredValues();
  } catch (err) {
    console.error("[ops-settings] read failed, using env:", err.message);
  }

  const storedOncall = stored.oncall_phones
    ? parsePhoneList(stored.oncall_phones.value)
    : [];
  const envOncall = parsePhoneList(process.env.ONCALL_PHONE || "");
  const oncall = storedOncall.length
    ? { value: storedOncall, source: "admin" }
    : envOncall.length
      ? { value: envOncall, source: "env" }
      : { value: [], source: "none" };

  const storedSupport = stored.support_phone
    ? normalizePhone(stored.support_phone.value)
    : null;
  const envSupport = normalizePhone(process.env.SUPPORT_PHONE || "");
  const support = storedSupport
    ? { value: storedSupport, source: "admin" }
    : envSupport
      ? { value: envSupport, source: "env" }
      : { value: null, source: "none" };

  const storedPolicy = stored.phone_countries
    ? validatePhoneCountries(stored.phone_countries.value)
    : null;
  const phonePolicy =
    storedPolicy?.ok && storedPolicy.value
      ? { value: storedPolicy.value, source: "admin" }
      : {
          value: envPhonePolicy(),
          source: process.env.OTP_ALLOWED_PREFIXES ? "env" : "default",
        };

  const storedAreas = stored.service_areas
    ? validateServiceAreas(stored.service_areas.value)
    : null;
  const areas =
    storedAreas?.ok && storedAreas.value
      ? { value: storedAreas.value, source: "admin" }
      : { value: defaultServiceAreas(), source: "default" };

  const storedBooking = stored.service_booking
    ? validateServiceBooking(stored.service_booking.value)
    : null;
  const booking =
    storedBooking?.ok && storedBooking.value
      ? { value: storedBooking.value, source: "admin" }
      : { value: defaultServiceBooking(), source: "default" };

  return {
    service_booking: {
      ...booking,
      updated_at: stored.service_booking?.updatedAt || null,
      updated_by: stored.service_booking?.updatedBy || null,
    },
    phone_countries: {
      ...phonePolicy,
      updated_at: stored.phone_countries?.updatedAt || null,
      updated_by: stored.phone_countries?.updatedBy || null,
    },
    service_areas: {
      ...areas,
      updated_at: stored.service_areas?.updatedAt || null,
      updated_by: stored.service_areas?.updatedBy || null,
    },
    oncall_phones: {
      ...oncall,
      updated_at: stored.oncall_phones?.updatedAt || null,
      updated_by: stored.oncall_phones?.updatedBy || null,
    },
    support_phone: {
      ...support,
      updated_at: stored.support_phone?.updatedAt || null,
      updated_by: stored.support_phone?.updatedBy || null,
    },
  };
}

async function getOncallPhones() {
  return (await getEffectiveOpsSettings()).oncall_phones.value;
}

async function getSupportPhone() {
  return (await getEffectiveOpsSettings()).support_phone.value;
}

/** @returns {Promise<{mode: "all"|"list", codes: string[]}>} */
async function getPhonePolicy() {
  return (await getEffectiveOpsSettings()).phone_countries.value;
}

/** @returns {Promise<Array<{id, name, country, bounds, sos, services}>>} */
async function getServiceAreas() {
  return (await getEffectiveOpsSettings()).service_areas.value;
}

/**
 * @returns {Promise<{services: Array<{type, enabled, allow_now}>,
 *   slot_capacity: number, unanswered_minutes: number, reminder_minutes: number}>}
 */
async function getServiceBooking() {
  return (await getEffectiveOpsSettings()).service_booking.value;
}

module.exports = {
  OPS_SETTING_KEYS,
  defaultServiceBooking,
  validateServiceBooking,
  getServiceBooking,
  envPhonePolicy,
  validatePhoneCountries,
  defaultServiceAreas,
  validateServiceAreas,
  getPhonePolicy,
  getServiceAreas,
  normalizePhone,
  parsePhoneList,
  validatePhoneList,
  getEffectiveOpsSettings,
  getOncallPhones,
  getSupportPhone,
  clearOpsSettingsCache,
};
