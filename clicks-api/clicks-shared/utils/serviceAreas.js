/**
 * Where customers may request SOS or book a service.
 *
 * The areas come from the admin setting "service_areas" (see
 * services/opsSettings.js); with no setting it is Qatar, as before. Each area
 * is a rectangle with two switches: `sos` and `services`.
 *
 *   OUTSIDE_COVERAGE                 the point is in no area
 *   SERVICE_NOT_AVAILABLE_IN_AREA    it is in an area, but that area has
 *                                    this kind of request switched off
 *   COUNTRY_INACTIVE                 it is in an area of a market that is
 *                                    not open yet
 *
 * Every area belongs to one market (see models/Country.js): the market named
 * by its `country`, when such a market exists. An area whose country has no
 * market row (the Saudi or Bahrain preset an admin switched on, or an area
 * with no country at all) is served by the default market, as it was before
 * markets existed.
 */
const mongoose = require("mongoose");
const { SERVICE_AREA_PRESETS } = require("./countries");
const { shapeContains, shapeArea, shapeBounds } = require("./geoShapes");

const KINDS = ["sos", "services"];

function contains(area, lat, lng) {
  // A drawn zone is its shape; a service area from App Settings is a rectangle.
  if (area?.shape) return shapeContains(area.shape, lat, lng);
  const b = area?.bounds;
  if (!b) return false;
  return lat >= b.minLat && lat <= b.maxLat && lng >= b.minLng && lng <= b.maxLng;
}

/** How big an area is, only to tell a smaller one from a larger one. */
function sizeOf(area) {
  if (area?.shape) return shapeArea(area.shape);
  const b = area?.bounds;
  return b ? Math.abs((b.maxLat - b.minLat) * (b.maxLng - b.minLng)) : Infinity;
}

/**
 * Pure check against a list of areas.
 * @param {"sos"|"services"} kind
 * @returns {{ ok: true, area: object } | { ok: false, code: string, area: object|null }}
 */
function checkServiceArea(areas, lat, lng, kind = "sos") {
  const latitude = Number(lat);
  const longitude = Number(lng);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    return { ok: false, code: "OUTSIDE_COVERAGE", area: null };
  }
  const flag = KINDS.includes(kind) ? kind : "sos";
  const inside = (areas || []).filter((a) => contains(a, latitude, longitude));
  if (!inside.length) return { ok: false, code: "OUTSIDE_COVERAGE", area: null };
  // Areas may overlap (Bahrain's rectangle touches Qatar's): any area that
  // has the request switched on is enough.
  const open = inside.find((a) => a[flag] === true);
  if (open) return { ok: true, area: open };
  return { ok: false, code: "SERVICE_NOT_AVAILABLE_IN_AREA", area: inside[0] };
}

function serviceAreaError(result, kind) {
  const message =
    result.code === "SERVICE_NOT_AVAILABLE_IN_AREA"
      ? `${kind === "sos" ? "SOS" : "This service"} is not available in ${result.area?.name || "this area"} yet`
      : "This location is outside Clicks coverage";
  const err = new Error(message);
  err.status = 400;
  err.code = result.code;
  err.area = result.area ? { id: result.area.id, name: result.area.name } : null;
  return err;
}

// ---------------------------------------------------------------------------
// Markets
// ---------------------------------------------------------------------------

function countryRegistry() {
  return require("../services/countryRegistry");
}

/**
 * The market an area belongs to.
 * @param {Map<string, object>} markets  code -> Country, every market that exists
 */
function marketCodeOfArea(area, markets) {
  const { DEFAULT_COUNTRY_CODE } = countryRegistry();
  const code = String(area?.country || "").trim().toUpperCase();
  return code && markets.has(code) ? code : DEFAULT_COUNTRY_CODE;
}

async function loadMarkets() {
  const countries = await countryRegistry().listCountries();
  return new Map(countries.map((c) => [c.code, c]));
}

/**
 * Where requests can be made, for every market.
 *
 * A market whose head office has PUBLISHED at least one zone is covered by
 * those zones and nothing else (a draft never counts). A market with no
 * published zone keeps the service-area rectangles from App Settings, which
 * is how Qatar works today.
 *
 * @returns {Promise<{ areas: object[], markets: Map<string, object> }>}
 *   each area: { id, name, country, sos, services, bounds, shape? }
 */
async function coverage() {
  const { getServiceAreas } = require("../services/opsSettings");
  const [rectangles, markets] = await Promise.all([getServiceAreas(), loadMarkets()]);
  const zoned = new Set();
  const areas = [];
  for (const country of markets.values()) {
    const published = (country.zones || []).filter((z) => z && z.published);
    if (!published.length) continue;
    zoned.add(country.code);
    for (const zone of published) {
      areas.push({
        id: zone.id,
        name: zone.name,
        country: country.code,
        bounds: shapeBounds(zone.published),
        shape: zone.published,
        // A zone takes whatever its market takes; the market's own switches
        // (publicSos and the rest) decide that.
        sos: true,
        services: true,
      });
    }
  }
  for (const area of rectangles) {
    if (!zoned.has(marketCodeOfArea(area, markets))) areas.push(area);
  }
  rememberAreas(areas);
  return { areas, markets };
}

/**
 * The areas an app may be told about: those of open markets, as plain data.
 * A drawn zone is sent with its outline (`polygon`) and the rectangle around
 * it (`bounds`), which is what older app builds read.
 */
async function publicCoverage() {
  const { areas, markets } = await coverage();
  return areas
    .filter((a) => markets.get(marketCodeOfArea(a, markets))?.active === true)
    .map((a) => {
      if (!a.shape) return a;
      const { shape, ...rest } = a;
      return { ...rest, polygon: shape };
    });
}

/** The areas of one market. */
function areasOfMarket(areas, countryCode, markets) {
  const code = String(countryCode || "").trim().toUpperCase();
  return (areas || []).filter((a) => marketCodeOfArea(a, markets) === code);
}

function countryInactiveError(country) {
  const err = new Error(`${country?.brandName || "This service"} is not open here yet`);
  err.status = 403;
  err.code = "COUNTRY_INACTIVE";
  err.country = country?.code || null;
  return err;
}

/**
 * Throws OUTSIDE_COVERAGE / SERVICE_NOT_AVAILABLE_IN_AREA; returns the area.
 *
 * @param {string} [countryCode]  only this market's areas count. Callers that
 *   know the market of the request pass it; without it every area counts.
 */
async function assertInServiceArea(lat, lng, kind = "sos", countryCode) {
  const { areas, markets } = await coverage();
  const scoped = countryCode ? areasOfMarket(areas, countryCode, markets) : areas;
  const result = checkServiceArea(scoped, lat, lng, kind);
  if (!result.ok) throw serviceAreaError(result, kind);
  return result.area;
}

/** Kilometres between two points (haversine). */
function kmBetween(lat1, lng1, lat2, lng2) {
  const rad = (d) => (d * Math.PI) / 180;
  const a =
    Math.sin(rad(lat2 - lat1) / 2) ** 2 +
    Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lng2 - lng1) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** A refused pin counts towards a market only when it is this near its centre. */
const NEAR_MARKET_KM = 300;

/**
 * Remembers a pin that was outside every zone: where it was, what was asked
 * for, and the nearest market. Nothing about who asked. Head office reads the
 * count to see where to draw next. Never throws and is not waited for.
 */
function noteOutsidePin(lat, lng, kind, markets) {
  const latitude = Number(lat);
  const longitude = Number(lng);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return;
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return;
  let nearest = null;
  for (const country of markets.values()) {
    const c = country.mapCenter;
    if (!c || !Number.isFinite(c.lat) || !Number.isFinite(c.lng)) continue;
    const km = kmBetween(latitude, longitude, c.lat, c.lng);
    if (km <= NEAR_MARKET_KM && (!nearest || km < nearest.km)) nearest = { code: country.code, km };
  }
  try {
    require("../models/CoverageMiss")
      .create({
        countryCode: nearest ? nearest.code : null,
        kind: KINDS.includes(kind) ? kind : "sos",
        location: { type: "Point", coordinates: [longitude, latitude] },
      })
      .catch((err) => {
        console.error("coverage miss not recorded:", err.message);
      });
  } catch (err) {
    console.error("coverage miss not recorded:", err.message);
  }
}

/**
 * The market a pin is in. This is how a customer's request gets its country:
 * from where the pin is, never from what the app says.
 *
 * Throws OUTSIDE_COVERAGE (in no area), SERVICE_NOT_AVAILABLE_IN_AREA (the
 * area has this kind of request off) or COUNTRY_INACTIVE (the market is not
 * open). Where areas of two markets overlap, an open one wins.
 *
 * @param {"sos"|"services"} kind
 * @returns {Promise<{ country: object, area: object }>}
 */
async function countryFromPoint(lat, lng, kind = "sos") {
  const { areas, markets } = await coverage();

  const everywhere = checkServiceArea(areas, lat, lng, kind);
  if (!everywhere.ok && everywhere.code === "OUTSIDE_COVERAGE") {
    noteOutsidePin(lat, lng, kind, markets);
    throw serviceAreaError(everywhere, kind);
  }
  const latitude = Number(lat);
  const longitude = Number(lng);
  // Smallest first: where shapes overlap, the tighter one is the one meant.
  const inside = areas
    .filter((a) => contains(a, latitude, longitude))
    .sort((a, b) => sizeOf(a) - sizeOf(b));
  const open = inside.filter((a) => markets.get(marketCodeOfArea(a, markets))?.active === true);
  if (!open.length) {
    throw countryInactiveError(markets.get(marketCodeOfArea(inside[0], markets)));
  }
  // One pin in two open markets is a drawing mistake: say so, and go on with
  // the smaller shape rather than refuse the customer.
  const claimed = new Set(open.map((a) => marketCodeOfArea(a, markets)));
  if (claimed.size > 1) {
    console.error(
      JSON.stringify({
        level: "error",
        msg: "coverage_overlap",
        message: "A pin is inside the zones of more than one market",
        markets: [...claimed],
        areas: open.map((a) => a.id),
      })
    );
  }
  const result = checkServiceArea(open, lat, lng, kind);
  if (!result.ok) throw serviceAreaError(result, kind);
  return { country: markets.get(marketCodeOfArea(result.area, markets)), area: result.area };
}

/**
 * The market a pin is in, or null: for "which market is this?" questions
 * (public config), where being outside every area is not an error. Only open
 * markets answer; the kind of request is not looked at.
 */
async function activeCountryAtPoint(lat, lng) {
  if (lat == null || lng == null || lat === "" || lng === "") return null;
  const latitude = Number(lat);
  const longitude = Number(lng);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  const { areas, markets } = await coverage();
  const inside = [...areas].sort((a, b) => sizeOf(a) - sizeOf(b));
  for (const area of inside) {
    if (!contains(area, latitude, longitude)) continue;
    const country = markets.get(marketCodeOfArea(area, markets));
    if (country?.active === true) return country;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Synchronous snapshot, for code that cannot await (job location parsing).
// ---------------------------------------------------------------------------

const SNAPSHOT_MAX_AGE_MS = 60 * 1000;
let snapshot = { at: 0, areas: null };
/** The refresh in flight, if any. */
let refreshing = null;

function rememberAreas(areas) {
  snapshot = { at: Date.now(), areas };
}

/**
 * Refresh the copy from coverage(): the published zones of zoned markets and
 * the App Settings rectangles of the rest. It used to refresh from the
 * rectangles alone, so drawn zones fell out of the copy a minute after they
 * were read and office jobs in Egypt were refused (18 Dec 2026).
 */
function refreshSnapshot() {
  if (refreshing) return refreshing;
  refreshing = coverage()
    .catch(() => {})
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

/**
 * The last known service areas, without waiting. Starts a background refresh
 * when the copy is older than a minute (only while Mongo is connected, so
 * unit tests and scripts never hang on it). Null until the first load.
 */
function serviceAreasSnapshot() {
  const stale = Date.now() - snapshot.at > SNAPSHOT_MAX_AGE_MS;
  if (stale && mongoose.connection.readyState === 1) refreshSnapshot();
  return snapshot.areas;
}

/**
 * Wait for the first load of the copy, so the first job after a restart is
 * checked against the zones and not against nothing. Returns at once once
 * there is a copy (stale ones refresh in the background as before).
 */
async function ensureServiceAreasSnapshot() {
  if (snapshot.areas || mongoose.connection.readyState !== 1) return;
  await refreshSnapshot();
}

/** True when the point is inside any configured area (switches ignored). */
function isInAnyServiceAreaSync(lat, lng) {
  const areas = serviceAreasSnapshot();
  if (!areas) return false;
  return areas.some((a) => contains(a, Number(lat), Number(lng)));
}

function resetServiceAreasSnapshotForTests() {
  snapshot = { at: 0, areas: null };
  refreshing = null;
}

module.exports = {
  SERVICE_AREA_PRESETS,
  checkServiceArea,
  serviceAreaError,
  assertInServiceArea,
  countryFromPoint,
  activeCountryAtPoint,
  coverage,
  publicCoverage,
  areasOfMarket,
  marketCodeOfArea,
  serviceAreasSnapshot,
  ensureServiceAreasSnapshot,
  isInAnyServiceAreaSync,
  resetServiceAreasSnapshotForTests,
};
