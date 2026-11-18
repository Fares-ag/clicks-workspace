/**
 * The name of the area around a point ("Al Sadd"), for the heat map's
 * busiest-areas list. Asked from Google with the same server key that
 * resolves job locations, and remembered per ~1 km square so a square is
 * looked up once per process. Never throws: no key, a slow answer or an
 * unknown place all give null, and the list falls back to coordinates.
 */
const GOOGLE_MAPS_BASE = "https://maps.googleapis.com/maps/api";
const LOOKUP_TIMEOUT_MS = 2500;
const MAX_REMEMBERED = 2000;
/** A failed lookup is tried again after this long, not on every request. */
const RETRY_AFTER_MS = 10 * 60 * 1000;

/** Most local first: a neighbourhood beats the city it is in. */
const NAME_TYPES = [
  "neighborhood",
  "sublocality_level_1",
  "sublocality",
  "locality",
  "administrative_area_level_2",
];

const remembered = new Map(); // key -> { name: string|null, at: number }
const inflight = new Map();

function squareKey(lat, lng) {
  return `${Number(lat).toFixed(2)},${Number(lng).toFixed(2)}`;
}

/** The most local area name in a Google geocoding answer, or null. */
function pickAreaName(results) {
  let best = null;
  let bestRank = NAME_TYPES.length;
  for (const result of Array.isArray(results) ? results : []) {
    for (const part of result?.address_components || []) {
      const rank = NAME_TYPES.findIndex((t) => part.types?.includes(t));
      if (rank !== -1 && rank < bestRank && part.long_name) {
        best = String(part.long_name).trim();
        bestRank = rank;
      }
    }
  }
  return best || null;
}

async function googleLookup(lat, lng) {
  const key = (process.env.GOOGLE_MAPS_API_KEY || "").trim();
  if (!key) return null;
  const params = new URLSearchParams({
    latlng: `${lat},${lng}`,
    language: "en",
    key,
  });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), LOOKUP_TIMEOUT_MS);
  try {
    const res = await fetch(`${GOOGLE_MAPS_BASE}/geocode/json?${params}`, {
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data?.status === "OK" ? pickAreaName(data.results) : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

let lookup = googleLookup;

/** Tests swap the lookup; pass nothing to restore Google's. */
function setAreaLookupForTests(fn) {
  lookup = typeof fn === "function" ? fn : googleLookup;
  remembered.clear();
  inflight.clear();
}

/** @returns {Promise<string|null>} */
async function areaNameFor(lat, lng) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const key = squareKey(lat, lng);
  const hit = remembered.get(key);
  if (hit && (hit.name || Date.now() - hit.at < RETRY_AFTER_MS)) return hit.name;
  if (inflight.has(key)) return inflight.get(key);

  const job = (async () => {
    let name = null;
    try {
      name = (await lookup(lat, lng)) || null;
    } catch {
      name = null;
    }
    if (remembered.size >= MAX_REMEMBERED) {
      remembered.delete(remembered.keys().next().value);
    }
    remembered.set(key, { name, at: Date.now() });
    return name;
  })().finally(() => inflight.delete(key));
  inflight.set(key, job);
  return job;
}

module.exports = { areaNameFor, pickAreaName, setAreaLookupForTests };
