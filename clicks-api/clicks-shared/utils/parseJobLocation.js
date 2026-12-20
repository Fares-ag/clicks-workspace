/**
 * Parse job location strings into lat/lng coordinates inside a market.
 *
 * What dispatch pastes, and where the pin really is:
 *   - plain "lat, lng", "lat lng", "25.28° N, 51.53° E", LatLng(...), and the
 *     degrees-minutes-seconds Google shows for a dropped pin
 *     (25°17'07.6"N 51°31'51.8"E);
 *   - Google Maps links: the place pin (!3d/!4d, or the coordinates in a
 *     /place/ or /search/ path) wins over the "@lat,lng" part, which is only
 *     the centre of the map on the sender's screen and can be hundreds of
 *     metres away from the pin (dispatcher QA, 28 Nov 2026);
 *   - destination / daddr / q / query parameters (Google, Apple), ll (Waze,
 *     Apple), Waze "to=ll.lat,lng";
 *   - a link inside a longer message ("Here is my location: https://...").
 *
 * The coordinates must be in Qatar, in the country the work is for (its rough
 * box, see COUNTRY_BOXES), or in a service area or published zone.
 * A pair typed the wrong way round (lng, lat) is turned round when only the
 * turned pair is in Qatar: the two ranges do not overlap (Egypt's do, so an
 * Egyptian pair is read as typed).
 */

/** Rough Qatar bounding box to reject garbage / wrong-country points */
const QATAR_BOUNDS = {
  minLat: 24.0,
  maxLat: 26.5,
  minLng: 50.0,
  maxLng: 52.5,
};

function isWithinQatar(lat, lng) {
  return (
    lat >= QATAR_BOUNDS.minLat &&
    lat <= QATAR_BOUNDS.maxLat &&
    lng >= QATAR_BOUNDS.minLng &&
    lng <= QATAR_BOUNDS.maxLng
  );
}

function inBox(box, lat, lng) {
  return Boolean(box) && lat >= box.minLat && lat <= box.maxLat && lng >= box.minLng && lng <= box.maxLng;
}

/**
 * Inside the box of the country the work is for: the request's own country
 * when there is one (an Egypt office: anywhere in Egypt), or any market's
 * when there is none (socket events and scripts read stored job places of
 * every country). Egypt's office jobs were all refused before (18 Dec 2026).
 */
function isWithinWorkingCountry(lat, lng) {
  const { COUNTRY_BOXES } = require("./countries");
  const { currentCountryCode } = require("./countryContext");
  const code = currentCountryCode();
  if (code) return inBox(COUNTRY_BOXES[code], lat, lng);
  return Object.values(COUNTRY_BOXES).some((box) => inBox(box, lat, lng));
}

/**
 * @param {number} lat
 * @param {number} lng
 * @returns {{ lat: number, lng: number } | null}
 */
function validateCoords(lat, lng) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (!isWithinQatar(lat, lng) && !isWithinWorkingCountry(lat, lng)) {
    // Anywhere else is still valid inside a service area or a published zone.
    const { isInAnyServiceAreaSync } = require("./serviceAreas");
    if (!isInAnyServiceAreaSync(lat, lng)) return null;
  }
  return { lat, lng };
}

/** A pair in either order: (lng, lat) is turned round only into Qatar. */
function validatePair(a, b) {
  const straight = validateCoords(a, b);
  if (straight) return straight;
  if (isWithinQatar(b, a)) return { lat: b, lng: a };
  return null;
}

const NUM = "(-?\\d{1,3}(?:\\.\\d+)?)";

/** Degrees, minutes, seconds pair: 25°17'07.6"N 51°31'51.8"E (seconds optional). */
const DMS_RE = new RegExp(
  "(\\d{1,3})\\s*°\\s*(\\d{1,2}(?:\\.\\d+)?)\\s*['′’]\\s*(?:(\\d{1,2}(?:\\.\\d+)?)\\s*(?:\"|″|”|''))?\\s*([NSns])" +
    "[\\s,;]*" +
    "(\\d{1,3})\\s*°\\s*(\\d{1,2}(?:\\.\\d+)?)\\s*['′’]\\s*(?:(\\d{1,2}(?:\\.\\d+)?)\\s*(?:\"|″|”|''))?\\s*([EWew])"
);

function dmsToDecimal(deg, min, sec, hemi) {
  const value = Number(deg) + Number(min || 0) / 60 + Number(sec || 0) / 3600;
  return /[SWsw]/.test(hemi) ? -value : value;
}

function parseDms(text) {
  const m = String(text || "").match(DMS_RE);
  if (!m) return null;
  return validatePair(dmsToDecimal(m[1], m[2], m[3], m[4]), dmsToDecimal(m[5], m[6], m[7], m[8]));
}

/**
 * The whole text is a coordinate pair (no other words):
 * "25.28, 51.53", "25.28,51.53", "25.2854 51.5310", "25.28° N, 51.53° E".
 */
function parseBarePair(text) {
  const s = String(text || "").trim();
  if (!s) return null;
  // With a comma (or semicolon): any numbers, as before.
  let m = s.match(new RegExp(`^${NUM}\\s*°?\\s*([NSns])?\\s*[,;]\\s*${NUM}\\s*°?\\s*([EWew])?$`));
  // Space only: both need decimals, so "5047 5279" (part of a phone number)
  // never reads as a place.
  if (!m) {
    m = s.match(/^(-?\d{1,3}\.\d+)\s*°?\s*([NSns])?\s+(-?\d{1,3}\.\d+)\s*°?\s*([EWew])?$/);
  }
  if (!m) return null;
  let lat = Number(m[1]);
  let lng = Number(m[3]);
  if (m[2] && /[Ss]/.test(m[2])) lat = -lat;
  if (m[4] && /[Ww]/.test(m[4])) lng = -lng;
  return validatePair(lat, lng);
}

/** Coordinates written inside a link parameter or path segment. */
function parseCoordinateText(text) {
  if (text == null) return null;
  const s = String(text).replace(/^ll\./i, "").replace(/\+/g, " ").trim();
  return parseBarePair(s) || parseDms(s);
}

function safeDecode(s) {
  try {
    return decodeURIComponent(String(s).replace(/\+/g, " "));
  } catch {
    return String(s).replace(/\+/g, " ");
  }
}

/** First http(s) link in a message, without trailing punctuation. */
function extractFirstUrl(raw) {
  if (raw == null) return null;
  // Apostrophes stay: Google writes a dropped pin's minutes and seconds
  // (25°15'37.6"N) straight into the link.
  const m = String(raw).match(/https?:\/\/[^\s<>"()]+/i);
  if (!m) return null;
  return m[0].replace(/[.,;:!?]+$/, "");
}

/**
 * Links that wrap the real map link: Google's cookie consent page
 * (consent.google.com/...?continue=<maps url>) and app links (?link=<url>).
 */
function unwrapRedirectUrl(url) {
  let current = url;
  for (let i = 0; i < 3; i += 1) {
    let u;
    try {
      u = new URL(current);
    } catch {
      return current;
    }
    const host = u.hostname.replace(/^www\./i, "");
    const inner =
      (/^consent\./i.test(host) && u.searchParams.get("continue")) ||
      u.searchParams.get("link") ||
      null;
    if (!inner || !/^https?:\/\//i.test(inner)) return current;
    current = inner;
  }
  return current;
}

/**
 * Coordinates from a map link, best evidence first. `viewport` is true when
 * only the map centre ("@lat,lng" / ll on Google) was found: close to the
 * place, but not the pin.
 * @returns {{ lat: number, lng: number, viewport?: boolean } | null}
 */
function parseMapsUrl(rawUrl) {
  const url = unwrapRedirectUrl(rawUrl);
  let u;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  const host = u.hostname.replace(/^www\./i, "").toLowerCase();
  const decoded = safeDecode(url);
  const isWaze = host.endsWith("waze.com");
  const isApple = host.endsWith("maps.apple.com") || host === "maps.apple";
  const param = (k) => {
    const v = u.searchParams.get(k);
    return v == null ? null : v;
  };

  // 1. Google's own place pin.
  let m = decoded.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/i);
  if (m) {
    const pin = validatePair(Number(m[1]), Number(m[2]));
    if (pin) return pin;
  }

  // 2. Where the link says to go: destination / daddr, Waze and Apple pins,
  //    then q / query when they hold coordinates.
  const pinParams = ["destination", "daddr"];
  if (isWaze || isApple) pinParams.push("ll", "to");
  pinParams.push("q", "query", "to");
  for (const key of pinParams) {
    const v = param(key);
    if (!v) continue;
    const c = parseCoordinateText(v);
    if (c) return c;
  }
  // Waze "to=ll.25.28%2C51.53" inside the raw text (older links).
  m =
    decoded.match(/ll\.(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/i) ||
    url.match(/ll\.(-?\d+(?:\.\d+)?)%2C(-?\d+(?:\.\d+)?)/i);
  if (m) {
    const c = validatePair(Number(m[1]), Number(m[2]));
    if (c) return c;
  }

  // 3. Coordinates written in the path: /maps/place/<pin>, /maps/search/<pin>,
  //    the last stop of /maps/dir/a/b/<pin>.
  const segments = u.pathname.split("/").filter(Boolean).map(safeDecode);
  const mapsIdx = segments.findIndex((seg) => /^(place|search)$/i.test(seg));
  if (mapsIdx >= 0 && segments[mapsIdx + 1]) {
    const c = parseCoordinateText(segments[mapsIdx + 1]);
    if (c) return c;
  }
  const dirIdx = segments.findIndex((seg) => /^dir$/i.test(seg));
  if (dirIdx >= 0) {
    const stops = segments.slice(dirIdx + 1).filter((seg) => !seg.startsWith("@") && !seg.startsWith("data="));
    for (let i = stops.length - 1; i >= 0; i -= 1) {
      const c = parseCoordinateText(stops[i]);
      if (c) return c;
    }
  }

  // 4. Only the map's centre: close, but not the pin.
  for (const key of ["ll", "sll", "center", "cbll"]) {
    const c = parseCoordinateText(param(key));
    if (c) return { ...c, viewport: true };
  }
  m = decoded.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/);
  if (m) {
    const c = validatePair(Number(m[1]), Number(m[2]));
    if (c) return { ...c, viewport: true };
  }
  return null;
}

/**
 * Coordinates plus how they were found.
 * kind: "coords" (typed coordinates), "link" (from a map link).
 * @returns {{ lat: number, lng: number, kind: "coords"|"link", viewport?: boolean } | null}
 */
function parseJobLocationDetailed(raw) {
  if (raw == null) return null;
  const s = String(raw).trim();
  if (!s) return null;

  // LatLng(25.15, 51.58)
  let m = s.match(/LatLng\s*\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\)/i);
  if (m) {
    const c = validatePair(Number(m[1]), Number(m[2]));
    return c ? { ...c, kind: "coords" } : null;
  }

  const url = extractFirstUrl(s);
  if (url) {
    const c = parseMapsUrl(url);
    if (c) return { ...c, kind: "link" };
    return null;
  }

  // Whole text is a pair, or a DMS pair.
  const bare = parseBarePair(s) || parseDms(s);
  if (bare) return { ...bare, kind: "coords" };

  // Trailing "(lat, lng)" e.g. "Al Rayyan, Doha (25.260448, 51.497161)"
  m = s.match(/\((-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\)\s*$/);
  if (m) {
    const c = validatePair(Number(m[1]), Number(m[2]));
    return c ? { ...c, kind: "coords" } : null;
  }
  return null;
}

/**
 * @param {unknown} raw
 * @returns {{ lat: number, lng: number } | null}
 */
function parseJobLocation(raw) {
  const d = parseJobLocationDetailed(raw);
  return d ? { lat: d.lat, lng: d.lng } : null;
}

/** Short-link hosts that must be expanded before coordinate parsing */
const SHORT_MAPS_HOSTS = new Set([
  "maps.app.goo.gl",
  "goo.gl",
  "g.co",
  "waze.com",
]);

/**
 * @param {unknown} raw
 * @returns {boolean}
 */
function isExpandableMapsUrl(raw) {
  const s = extractFirstUrl(raw);
  if (!s) return false;
  try {
    const u = new URL(s);
    const host = u.hostname.replace(/^www\./i, "");
    if (host === "waze.com") return /^\/ul\/h/i.test(u.pathname); // waze.com/ul/h<code>
    return SHORT_MAPS_HOSTS.has(host) || host.endsWith(".goo.gl");
  } catch {
    return false;
  }
}

/** Names map apps give a pin that has no name; geocoding them finds nonsense. */
const GENERIC_PLACE_LABELS = /^(dropped pin|pinned location|shared location|current location|my location|location|marked location|unknown location)$/i;

/**
 * The place name a map link carries (q / query / destination, or the
 * /maps/place/<Name> segment), whether or not it also carries coordinates.
 * @returns {string | null}
 */
function placeNameFromUrl(url) {
  try {
    const u = new URL(unwrapRedirectUrl(url));
    for (const key of ["destination", "daddr", "q", "query"]) {
      const v = u.searchParams.get(key);
      if (v && !parseCoordinateText(v)) {
        const name = safeDecode(v).trim();
        if (name && !GENERIC_PLACE_LABELS.test(name)) return name;
      }
    }
    const placeMatch = u.pathname.match(/\/maps\/place\/([^/]+)/i);
    if (placeMatch) {
      const place = safeDecode(placeMatch[1]).replace(/@.*$/, "").trim();
      if (place && !GENERIC_PLACE_LABELS.test(place) && !parseCoordinateText(place)) return place;
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Extract a geocode-friendly query from a location string (address or place name).
 * Returns null when coords are already parseable or input is unusable.
 * @param {unknown} raw
 * @returns {string | null}
 */
function extractGeocodeQuery(raw) {
  if (raw == null) return null;
  const s = String(raw).trim();
  if (!s) return null;
  if (parseJobLocation(s)) return null;

  // Reject phone-like strings
  if (/^\+?\d[\d\s\-()]{6,}$/.test(s)) return null;

  const url = extractFirstUrl(s);
  if (url) {
    const name = placeNameFromUrl(url);
    if (name) return name;
    // A link with no place name: the words around it may still be an address.
    const words = s.replace(url, " ").replace(/\s+/g, " ").trim();
    if (words.length >= 4 && /[A-Za-z؀-ۿ]{3}/.test(words) && !GENERIC_PLACE_LABELS.test(words)) {
      return words;
    }
    return null;
  }

  if (GENERIC_PLACE_LABELS.test(s)) return null;
  // Plain address / place name
  return s;
}

/**
 * The words the technician should read beside the pin, from what dispatch
 * typed: an address as typed, a link's place name, nothing for bare
 * coordinates (the pin says it all).
 * @param {unknown} raw
 * @returns {string}
 */
function locationLabelFromInput(raw) {
  if (raw == null) return "";
  const s = String(raw).trim();
  if (!s) return "";
  const url = extractFirstUrl(s);
  if (url) {
    const name = placeNameFromUrl(url);
    if (name) return name.slice(0, 500);
    // The words around a link ("Villa 12 gate 3 https://...") are directions.
    const words = s.replace(url, " ").replace(/\s+/g, " ").trim();
    return words.length >= 3 && /[A-Za-z؀-ۿ]{2}/.test(words) ? words.slice(0, 500) : "";
  }
  const parsed = parseJobLocationDetailed(s);
  if (parsed) {
    // "Al Rayyan, Doha (25.26, 51.49)": keep the words, drop the numbers.
    const words = s.replace(/\(\s*-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?\s*\)\s*$/, "").trim();
    return words && !parseJobLocation(words) && /[A-Za-z؀-ۿ]/.test(words) ? words.slice(0, 500) : "";
  }
  return s.slice(0, 500);
}

/**
 * @param {{ lat: number, lng: number }} coords
 * @returns {{ type: 'Point', coordinates: [number, number] }}
 */
function toGeoPoint({ lat, lng }) {
  return {
    type: "Point",
    coordinates: [lng, lat],
  };
}

/**
 * Parse location string and return GeoJSON Point, or null.
 * @param {unknown} raw
 * @returns {{ type: 'Point', coordinates: [number, number] } | null}
 */
function parseJobLocationToGeoPoint(raw) {
  const coords = parseJobLocation(raw);
  if (!coords) return null;
  return toGeoPoint(coords);
}

/**
 * Format GeoJSON Point as "lat, lng" for display and storage.
 * @param {{ coordinates?: [number, number] } | null | undefined} geo
 * @returns {string | null}
 */
function formatGeoPointAsLocationString(geo) {
  const coords = geo?.coordinates;
  if (!Array.isArray(coords) || coords.length < 2) return null;
  const lng = Number(coords[0]);
  const lat = Number(coords[1]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return `${lat}, ${lng}`;
}

/**
 * Prefer stored coordinates; fall back to parseable location text.
 * @param {{ location?: unknown, locationCoordinates?: { coordinates?: number[] } } | null | undefined} job
 * @returns {string}
 */
function formatJobLocationDisplay(job) {
  const fromGeo = formatGeoPointAsLocationString(job?.locationCoordinates);
  if (fromGeo) return fromGeo;

  const raw = normalizeLocationString(job?.location);
  if (!raw) return "";

  const parsed = parseJobLocation(raw);
  if (parsed) return `${parsed.lat}, ${parsed.lng}`;

  return raw;
}

/**
 * Normalize location for display: LatLng → "lat, lng", else trimmed string.
 * @param {unknown} raw
 * @returns {string}
 */
function normalizeLocationString(raw) {
  if (raw == null) return "";
  const s = String(raw).trim();
  const m = s.match(
    /LatLng\s*\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\)/i
  );
  if (m) return `${m[1]}, ${m[2]}`;
  return s;
}

module.exports = {
  QATAR_BOUNDS,
  isWithinQatar,
  parseJobLocation,
  parseJobLocationDetailed,
  parseMapsUrl,
  parseDms,
  extractFirstUrl,
  unwrapRedirectUrl,
  locationLabelFromInput,
  toGeoPoint,
  parseJobLocationToGeoPoint,
  normalizeLocationString,
  formatGeoPointAsLocationString,
  formatJobLocationDisplay,
  isExpandableMapsUrl,
  extractGeocodeQuery,
  SHORT_MAPS_HOSTS,
};
