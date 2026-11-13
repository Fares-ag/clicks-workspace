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

/** Throws OUTSIDE_COVERAGE / SERVICE_NOT_AVAILABLE_IN_AREA; returns the area. */
async function assertInServiceArea(lat, lng, kind = "sos") {
  const { getServiceAreas } = require("../services/opsSettings");
  const areas = await getServiceAreas();
  rememberAreas(areas);
  const result = checkServiceArea(areas, lat, lng, kind);
  if (!result.ok) throw serviceAreaError(result, kind);
  return result.area;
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
  serviceAreasSnapshot,
  isInAnyServiceAreaSync,
  resetServiceAreasSnapshotForTests,
};
