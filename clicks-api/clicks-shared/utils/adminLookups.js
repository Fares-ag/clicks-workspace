/**
 * Slim technician + source lookups for admin lists.
 *
 * Technician documents in Atlas carry a huge unused `performance.earningsData`
 * array. Reading even 8 of them takes ~8s, so we:
 *   1. unset that array once per process
 *   2. keep the slim roster in process memory (~10 min)
 * Expired roster data is refreshed before serving lists; toggle-active warms cache after writes.
 *
 * The roster carries no profile photo (3 Dec 2026): photos are saved inside
 * the record as text, and reading them made every refresh take about 8
 * seconds. The website gets photos once, from utils/technicianAvatars.js.
 */
const Technician = require("../models/Technician");
const Source = require("../models/Source");

const { perMarketState, currentCountryMatch } = require("./countryContext");
const TECH_ROSTER_MAX_AGE_MS = 10 * 60 * 1000;
const SOURCE_ROSTER_MAX_AGE_MS = 30 * 60 * 1000;
const TECH_PROJECTION = {
  firstName: 1,
  lastName: 1,
  phone: 1,
  currentStatus: 1,
  applicationStatus: 1,
  isActive: 1,
  assignedVehicle: 1,
  expertise: 1,
  currentLocation: 1,
  lastLocationAt: 1,
  lastHeartbeatAt: 1,
};

/**
 * One roster per market: an admin only ever sees their own market's
 * technicians. `generation` is bumped on invalidate so an in-flight load
 * cannot overwrite a fresh write.
 */
const techRosterState = perMarketState(() => ({
  roster: null,
  at: 0,
  loading: null,
  generation: 0,
}));
let sourceRoster = null;
let sourceRosterAt = 0;
let sourceRosterLoading = null;
let shrinkStarted = false;

function toId(value) {
  if (!value) return "";
  if (typeof value === "string") return value;
  if (value._id) return String(value._id);
  return String(value);
}

function mapTech(tech) {
  return {
    _id: tech._id,
    firstName: tech.firstName,
    lastName: tech.lastName,
    phone: tech.phone,
    currentStatus: tech.currentStatus,
    applicationStatus: tech.applicationStatus,
    isActive: tech.isActive,
    assignedVehicle: tech.assignedVehicle,
    expertise: tech.expertise || [],
    currentLocation: tech.currentLocation,
    lastLocationAt: tech.lastLocationAt,
    lastHeartbeatAt: tech.lastHeartbeatAt,
  };
}

async function shrinkTechnicianDocuments() {
  if (shrinkStarted) return;
  shrinkStarted = true;
  const started = Date.now();
  try {
    const result = await Technician.updateMany(
      { "performance.earningsData": { $exists: true } },
      { $unset: { "performance.earningsData": 1 } }
    );
    console.log(
      JSON.stringify({
        msg: "tech_earningsData_unset",
        matched: result.matchedCount,
        modified: result.modifiedCount,
        ms: Date.now() - started,
      })
    );
  } catch (err) {
    shrinkStarted = false;
    console.error(
      JSON.stringify({
        msg: "tech_earningsData_unset_failed",
        error: err instanceof Error ? err.message : String(err),
      })
    );
  }
}

async function loadTechnicianRoster() {
  const state = techRosterState.value;
  const gen = state.generation;
  const started = Date.now();
  await shrinkTechnicianDocuments();
  // Read through the driver for speed, so the market filter the model layer
  // would add is given here by hand.
  const technicians = await Technician.collection
    .find(currentCountryMatch() || {}, { projection: TECH_PROJECTION })
    .toArray();
  if (gen !== state.generation) {
    return state.roster ?? technicians.map(mapTech);
  }
  console.log(
    JSON.stringify({
      msg: "tech_roster_load",
      ms: Date.now() - started,
      n: technicians.length,
    })
  );
  state.roster = technicians.map(mapTech);
  state.at = Date.now();
  return state.roster;
}

function refreshTechnicianRoster() {
  const state = techRosterState.value;
  if (state.loading) return state.loading;
  state.loading = loadTechnicianRoster().finally(() => {
    state.loading = null;
  });
  return state.loading;
}

async function getSlimTechnicianRoster() {
  const state = techRosterState.value;
  if (state.roster && Date.now() - state.at < TECH_ROSTER_MAX_AGE_MS) {
    return state.roster;
  }
  // Never serve an expired roster while a refresh runs in the background —
  // that returned stale isActive and made reactivation look like it failed
  // after a page refresh.
  return refreshTechnicianRoster();
}

function invalidateTechnicianRoster() {
  // A changed photo shows at once too.
  require("./technicianAvatars").invalidateTechnicianAvatars();
  // Every market's copy: the caller may be head office looking at another one.
  techRosterState.forEach((state) => {
    state.generation += 1;
    state.roster = null;
    state.at = 0;
    state.loading = null;
  });
}

function technicianRosterMap(roster) {
  const map = new Map();
  for (const tech of roster || []) {
    map.set(toId(tech._id), tech);
  }
  return map;
}

async function loadSourceRoster() {
  const sources = await Source.find({}).select("mainSourceName").lean();
  sourceRoster = sources.map((source) => ({
    _id: source._id,
    mainSourceName: source.mainSourceName,
  }));
  sourceRosterAt = Date.now();
  return sourceRoster;
}

async function getSourceRoster() {
  if (sourceRoster && Date.now() - sourceRosterAt < SOURCE_ROSTER_MAX_AGE_MS) {
    return sourceRoster;
  }
  if (sourceRosterLoading) return sourceRosterLoading;
  if (sourceRoster) {
    sourceRosterLoading = loadSourceRoster().finally(() => {
      sourceRosterLoading = null;
    });
    return sourceRoster;
  }
  sourceRosterLoading = loadSourceRoster().finally(() => {
    sourceRosterLoading = null;
  });
  return sourceRosterLoading;
}

function sourceRosterMap(roster) {
  const map = new Map();
  for (const source of roster || []) {
    map.set(toId(source._id), source);
  }
  return map;
}

async function warmAdminLookups() {
  await Promise.all([getSlimTechnicianRoster(), getSourceRoster()]);
}

module.exports = {
  getSlimTechnicianRoster,
  technicianRosterMap,
  getSourceRoster,
  sourceRosterMap,
  warmAdminLookups,
  invalidateTechnicianRoster,
  refreshTechnicianRoster,
  shrinkTechnicianDocuments,
  toId,
};
