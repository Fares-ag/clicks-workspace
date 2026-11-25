/**
 * Operating zones: draw, save as a draft, publish.
 *
 * A zone lives on its Country row with two shapes. `draft` is what head
 * office is working on and changes nothing. `published` is the only shape
 * customers, the apps and countryFromPoint ever use. Publishing copies the
 * draft across and keeps a numbered version, so an earlier one can be
 * published again.
 */
const Country = require("../models/Country");
const CountryZoneVersion = require("../models/CountryZoneVersion");
const { clearCountryCache, normalizeCode } = require("./countryRegistry");
const { shapeProblem } = require("../utils/geoShapes");

const KEEP_VERSIONS = 20;
const ZONE_ID_RE = /^[a-z0-9][a-z0-9-]{0,47}$/;

function zoneError(status, code, message) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  return err;
}

async function loadCountry(code) {
  const country = await Country.findOne({ code: normalizeCode(code) });
  if (!country) throw zoneError(404, "COUNTRY_NOT_FOUND", "Country not found");
  return country;
}

function findZone(country, zoneId) {
  return (country.zones || []).find((z) => z.id === zoneId) || null;
}

function sameShape(a, b) {
  return JSON.stringify(a || null) === JSON.stringify(b || null);
}

/** Coverage changed: the next request must see it, not a cached copy. */
function coverageChanged() {
  clearCountryCache();
  require("../utils/serviceAreas").resetServiceAreasSnapshotForTests();
}

/** A country's zones, with the earlier published versions of each. */
async function listZones(code) {
  const country = await loadCountry(code);
  const versions = await CountryZoneVersion.find({ countryCode: country.code })
    .sort({ version: -1 })
    .populate("publishedBy", "firstName lastName")
    .lean();
  return (country.zones || []).map((zone) => ({
    id: zone.id,
    name: zone.name,
    draft: zone.draft || null,
    published: zone.published || null,
    publishedAt: zone.publishedAt || null,
    updatedAt: zone.updatedAt || null,
    hasUnpublishedChanges: Boolean(zone.draft) && !sameShape(zone.draft, zone.published),
    versions: versions
      .filter((v) => v.zoneId === zone.id)
      .map((v) => ({
        version: v.version,
        name: v.name,
        publishedAt: v.publishedAt,
        publishedByName: v.publishedBy
          ? `${v.publishedBy.firstName || ""} ${v.publishedBy.lastName || ""}`.trim()
          : "",
      })),
  }));
}

/** Saves what head office has drawn. Customers see no change. */
async function saveDraft(code, zoneId, { name, draft }) {
  const id = String(zoneId || "").trim().toLowerCase();
  if (!ZONE_ID_RE.test(id)) {
    throw zoneError(400, "INVALID_ZONE", "A zone id is lowercase letters, digits and dashes");
  }
  const title = String(name || "").trim();
  if (!title || title.length > 60) {
    throw zoneError(400, "INVALID_ZONE", "A zone needs a name (1 to 60 characters)");
  }
  const problem = shapeProblem(draft);
  if (problem) throw zoneError(400, "INVALID_ZONE", problem);

  const country = await loadCountry(code);
  const zone = findZone(country, id);
  if (zone) {
    zone.name = title;
    zone.draft = draft;
    country.markModified("zones");
  } else {
    if (!country.zones) country.zones = [];
    country.zones.push({ id, name: title, draft, published: null });
  }
  await country.save();
  clearCountryCache();
  return { country, zone: findZone(country, id) };
}

async function recordVersion(country, zone, adminId) {
  const last = await CountryZoneVersion.findOne({ countryCode: country.code, zoneId: zone.id })
    .sort({ version: -1 })
    .select("version")
    .lean();
  const version = (last?.version || 0) + 1;
  await CountryZoneVersion.create({
    countryCode: country.code,
    zoneId: zone.id,
    version,
    name: zone.name,
    shape: zone.published,
    publishedAt: zone.publishedAt,
    publishedBy: adminId || null,
  });
  // Keep the last twenty.
  const stale = await CountryZoneVersion.find({ countryCode: country.code, zoneId: zone.id })
    .sort({ version: -1 })
    .skip(KEEP_VERSIONS)
    .select("_id")
    .lean();
  if (stale.length) {
    await CountryZoneVersion.deleteMany({ _id: { $in: stale.map((s) => s._id) } });
  }
  return version;
}

/** Makes the draft the shape customers use, and keeps it as a version. */
async function publishZone(code, zoneId, adminId) {
  const country = await loadCountry(code);
  const zone = findZone(country, String(zoneId || "").toLowerCase());
  if (!zone) throw zoneError(404, "ZONE_NOT_FOUND", "Zone not found");
  if (!zone.draft) throw zoneError(400, "ZONE_HAS_NO_DRAFT", "Save a draft before publishing");
  const problem = shapeProblem(zone.draft);
  if (problem) throw zoneError(400, "INVALID_ZONE", problem);

  zone.published = zone.draft;
  zone.publishedAt = new Date();
  zone.publishedBy = adminId || null;
  country.markModified("zones");
  await country.save();
  const version = await recordVersion(country, zone, adminId);
  coverageChanged();
  return { country, zone, version };
}

/** Publishes an earlier version again. That is how a publish is undone. */
async function restoreZoneVersion(code, zoneId, versionNumber, adminId) {
  const country = await loadCountry(code);
  const zone = findZone(country, String(zoneId || "").toLowerCase());
  if (!zone) throw zoneError(404, "ZONE_NOT_FOUND", "Zone not found");
  const earlier = await CountryZoneVersion.findOne({
    countryCode: country.code,
    zoneId: zone.id,
    version: Number(versionNumber),
  }).lean();
  if (!earlier) throw zoneError(404, "ZONE_VERSION_NOT_FOUND", "That version was not found");

  zone.published = earlier.shape;
  zone.draft = earlier.shape;
  zone.publishedAt = new Date();
  zone.publishedBy = adminId || null;
  country.markModified("zones");
  await country.save();
  const version = await recordVersion(country, zone, adminId);
  coverageChanged();
  return { country, zone, version, restoredFrom: earlier.version };
}

/** Takes a zone out of use. Its draft and its versions stay. */
async function unpublishZone(code, zoneId) {
  const country = await loadCountry(code);
  const zone = findZone(country, String(zoneId || "").toLowerCase());
  if (!zone) throw zoneError(404, "ZONE_NOT_FOUND", "Zone not found");
  zone.published = null;
  zone.publishedAt = null;
  zone.publishedBy = null;
  country.markModified("zones");
  await country.save();
  coverageChanged();
  return { country, zone };
}

module.exports = {
  KEEP_VERSIONS,
  listZones,
  saveDraft,
  publishZone,
  restoreZoneVersion,
  unpublishZone,
};
