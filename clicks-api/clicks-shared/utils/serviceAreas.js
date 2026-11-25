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

const KINDS = ["sos", "services"];

function contains(area, lat, lng) {
  const b = area?.bounds;
  if (!b) return false;
  return lat >= b.minLat && lat <= b.maxLat && lng >= b.minLng && lng <= b.maxLng;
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
  const { getServiceAreas } = require("../services/opsSettings");
  const areas = await getServiceAreas();
  rememberAreas(areas);
  const scoped = countryCode
    ? areasOfMarket(areas, countryCode, await loadMarkets())
    : areas;
  const result = checkServiceArea(scoped, lat, lng, kind);
  if (!result.ok) throw serviceAreaError(result, kind);
  return result.area;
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
  const { getServiceAreas } = require("../services/opsSettings");
  const areas = await getServiceAreas();
  rememberAreas(areas);
  const markets = await loadMarkets();

  const everywhere = checkServiceArea(areas, lat, lng, kind);
  if (!everywhere.ok && everywhere.code === "OUTSIDE_COVERAGE") {
    throw serviceAreaError(everywhere, kind);
  }
  const latitude = Number(lat);
  const longitude = Number(lng);
  const inside = areas.filter((a) => contains(a, latitude, longitude));
  const open = inside.filter((a) => markets.get(marketCodeOfArea(a, markets))?.active === true);
  if (!open.length) {
    throw countryInactiveError(markets.get(marketCodeOfArea(inside[0], markets)));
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
  const { getServiceAreas } = require("../services/opsSettings");
  const areas = await getServiceAreas();
  const markets = await loadMarkets();
  for (const area of areas) {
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
let refreshing = false;

function rememberAreas(areas) {
  snapshot = { at: Date.now(), areas };
}

/**
 * The last known service areas, without waiting. Starts a background refresh
 * when the copy is older than a minute (only while Mongo is connected, so
 * unit tests and scripts never hang on it). Null until the first load.
 */
function serviceAreasSnapshot() {
  const stale = Date.now() - snapshot.at > SNAPSHOT_MAX_AGE_MS;
  if (stale && !refreshing && mongoose.connection.readyState === 1) {
    refreshing = true;
    const { getServiceAreas } = require("../services/opsSettings");
    getServiceAreas()
      .then(rememberAreas)
      .catch(() => {})
      .finally(() => {
        refreshing = false;
      });
  }
  return snapshot.areas;
}

/** True when the point is inside any configured area (switches ignored). */
function isInAnyServiceAreaSync(lat, lng) {
  const areas = serviceAreasSnapshot();
  if (!areas) return false;
  return areas.some((a) => contains(a, Number(lat), Number(lng)));
}

function resetServiceAreasSnapshotForTests() {
  snapshot = { at: 0, areas: null };
  refreshing = false;
}

module.exports = {
  SERVICE_AREA_PRESETS,
  checkServiceArea,
  serviceAreaError,
  assertInServiceArea,
  countryFromPoint,
  activeCountryAtPoint,
  areasOfMarket,
  marketCodeOfArea,
  serviceAreasSnapshot,
  isInAnyServiceAreaSync,
  resetServiceAreasSnapshotForTests,
};
