const {
  parseJobLocation,
  parseJobLocationDetailed,
  toGeoPoint,
  isExpandableMapsUrl,
  extractGeocodeQuery,
  extractFirstUrl,
  unwrapRedirectUrl,
  locationLabelFromInput,
} = require("./parseJobLocation");

const GOOGLE_MAPS_BASE = "https://maps.googleapis.com/maps/api";
const EXPAND_TIMEOUT_MS = 8000;
const GEOCODE_TIMEOUT_MS = 8000;
const MAX_REDIRECTS = 5;

const LOCATION_RESOLVE_ERROR =
  "Could not resolve location. Paste a Google Maps / Waze link, lat/lng (e.g. 25.27, 51.51), or a full address.";

function locationResolveError(message = LOCATION_RESOLVE_ERROR) {
  const err = new Error(message);
  err.status = 400;
  err.code = "LOCATION_UNRESOLVABLE";
  return err;
}

function getMapsKey() {
  return (process.env.GOOGLE_MAPS_API_KEY || "").trim();
}

/**
 * Follow redirects for short Maps links and return the final URL.
 * Stops at Google's cookie-consent page and returns the map link it wraps
 * (servers outside Qatar are sent there; its page has no coordinates).
 * @param {string} url
 * @returns {Promise<string>}
 */
async function expandShortUrl(url) {
  let current = String(url).trim();
  for (let i = 0; i < MAX_REDIRECTS; i += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), EXPAND_TIMEOUT_MS);
    try {
      const res = await fetch(current, {
        method: "GET",
        redirect: "manual",
        signal: controller.signal,
        headers: {
          "User-Agent": "ClicksLocationResolver/1.0",
        },
      });
      if (res.status >= 300 && res.status < 400) {
        const next = res.headers.get("location");
        if (!next) break;
        current = new URL(next, current).href;
        const unwrapped = unwrapRedirectUrl(current);
        if (unwrapped !== current) return unwrapped;
        continue;
      }
      break;
    } catch (err) {
      console.warn(
        "[resolveJobLocation] expandShortUrl failed:",
        current,
        err?.message || err
      );
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }
  return unwrapRedirectUrl(current);
}

/**
 * Geocode an address or place query. Returns the point plus how sure Google
 * is: `approximate` when it only knows the area (an area centre, a road, a
 * partial match), so dispatch can be warned before a technician is sent there.
 * @param {string} query
 * @returns {Promise<{ lat: number, lng: number, approximate: boolean, formatted_address: string } | null>}
 */
async function geocodeQueryDetailed(query) {
  const key = getMapsKey();
  if (!key) return null;

  // Prefer places in the country being worked in: "Nasr City" from the
  // Egypt office is the one in Cairo. Outside a country scope, Qatar.
  const { currentCountryCode } = require("./countryContext");
  const params = new URLSearchParams({
    address: String(query).trim(),
    region: String(currentCountryCode() || "QA").toLowerCase(),
    key,
  });
  const url = `${GOOGLE_MAPS_BASE}/geocode/json?${params.toString()}`;

  // Bounded like expandShortUrl — this runs inside job creation, so a stalled
  // upstream must not hold the dispatch request open.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GEOCODE_TIMEOUT_MS);
  let data;
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return null;
    data = await res.json();
  } catch {
    // abort / network failure / malformed body — no coordinates
    return null;
  } finally {
    clearTimeout(timer);
  }

  if (!data || data.status !== "OK" || !Array.isArray(data.results) || !data.results.length) {
    return null;
  }

  const first = data.results[0];
  const loc = first?.geometry?.location;
  if (!loc || !Number.isFinite(loc.lat) || !Number.isFinite(loc.lng)) {
    return null;
  }

  const coords = parseJobLocation(`${loc.lat}, ${loc.lng}`);
  if (!coords) return null;
  const type = String(first?.geometry?.location_type || "");
  return {
    ...coords,
    approximate: Boolean(first?.partial_match) || type === "APPROXIMATE" || type === "GEOMETRIC_CENTER",
    formatted_address: String(first?.formatted_address || ""),
  };
}

/**
 * Geocode an address or place query to Qatar-bounded coordinates.
 * @param {string} query
 * @returns {Promise<{ lat: number, lng: number } | null>}
 */
async function geocodeQuery(query) {
  const d = await geocodeQueryDetailed(query);
  return d ? { lat: d.lat, lng: d.lng } : null;
}

/**
 * Resolve what dispatch typed to a point, and say how it was found:
 *   source "coords"  — typed coordinates (exact);
 *   source "link"    — a map link's pin (exact), or its map centre
 *                      (approximate: the link had no pin);
 *   source "address" — Google's geocoding of an address or place name
 *                      (approximate when Google only knows the area).
 * `label` is the words the technician should read beside the pin.
 * @param {unknown} raw
 * @returns {Promise<{ geo: { type: 'Point', coordinates: [number, number] }, source: string, approximate: boolean, formatted_address: string, label: string } | null>}
 */
async function resolveJobLocationDetailed(raw) {
  if (raw == null) return null;
  const s = String(raw).trim();
  if (!s) return null;
  const label = locationLabelFromInput(s);
  // The check below reads the zones without waiting; load them first after a
  // restart, or the first job of the day outside Qatar is refused.
  await require("./serviceAreas").ensureServiceAreasSnapshot();

  const direct = parseJobLocationDetailed(s);
  if (direct) {
    return {
      geo: toGeoPoint(direct),
      source: direct.kind,
      approximate: Boolean(direct.viewport),
      formatted_address: "",
      label,
    };
  }

  const url = extractFirstUrl(s);
  let expanded = s;
  if (url && isExpandableMapsUrl(url)) {
    try {
      expanded = await expandShortUrl(url);
      const fromLink = parseJobLocationDetailed(expanded);
      if (fromLink) {
        return {
          geo: toGeoPoint(fromLink),
          source: "link",
          approximate: Boolean(fromLink.viewport),
          formatted_address: "",
          label: label || locationLabelFromInput(expanded),
        };
      }
    } catch (err) {
      console.warn(
        "[resolveJobLocation] short link expand/parse failed:",
        url,
        err?.message || err
      );
      // fall through to geocode the place name in the link when possible
    }
  }

  const geocodeInput = extractGeocodeQuery(expanded) || extractGeocodeQuery(s);
  if (!geocodeInput) return null;

  try {
    const g = await geocodeQueryDetailed(geocodeInput);
    if (!g) return null;
    return {
      geo: toGeoPoint(g),
      source: url ? "link" : "address",
      approximate: g.approximate,
      formatted_address: g.formatted_address,
      label: label || geocodeInput.slice(0, 500),
    };
  } catch {
    return null;
  }
}

/**
 * Resolve a location string to GeoJSON Point (async: expands short links + geocodes).
 * @param {unknown} raw
 * @returns {Promise<{ type: 'Point', coordinates: [number, number] } | null>}
 */
async function resolveJobLocationToGeoPoint(raw) {
  const d = await resolveJobLocationDetailed(raw);
  return d ? d.geo : null;
}

/**
 * Resolve location or throw 400 — used on job create/update so dispatch never
 * saves a job that technicians cannot navigate to.
 * @param {unknown} raw
 * @returns {Promise<{ type: 'Point', coordinates: [number, number] }>}
 */
async function resolveJobLocationToGeoPointRequired(raw) {
  const d = await resolveJobLocationDetailedRequired(raw);
  return d.geo;
}

/** Same as resolveJobLocationDetailed, or a 400 the website shows. */
async function resolveJobLocationDetailedRequired(raw) {
  const s = String(raw ?? "").trim();
  if (!s) {
    const err = new Error("Location is required");
    err.status = 400;
    throw err;
  }
  const d = await resolveJobLocationDetailed(s);
  if (!d) throw locationResolveError();
  return d;
}

module.exports = {
  LOCATION_RESOLVE_ERROR,
  locationResolveError,
  expandShortUrl,
  geocodeQuery,
  geocodeQueryDetailed,
  resolveJobLocationDetailed,
  resolveJobLocationDetailedRequired,
  resolveJobLocationToGeoPoint,
  resolveJobLocationToGeoPointRequired,
};
