/**
 * Technician photos for the office, read once and kept in this process.
 *
 * Without file storage a profile photo is saved inside the technician's
 * record as text (140-320 KB each on production, 3 Dec 2026). The photo used
 * to ride on every read that named a technician: the roster, the live map,
 * each row of the job list (3 MB for 40 rows), every job page. The primary
 * database node sends large answers at about 90 KB a second, so each of those
 * reads stalled for up to 8 seconds.
 *
 * Now no list or job answer carries a photo. The website asks for all photos
 * once (GET /api/technicians/avatars) and shows them by technician id.
 *
 *  - A cheap read (length and last characters of each photo, a few bytes per
 *    technician) says which photos changed; it is kept for a minute.
 *  - Only a photo that changed is read, and from a replica when there is one:
 *    replicas answer about 14 times faster for large results, and a photo
 *    that is a moment old is fine.
 *  - A photo that is already a link (file storage configured) is short and
 *    comes back with the cheap read itself.
 */
const crypto = require("crypto");
const Technician = require("../models/Technician");
const { perMarketState, currentCountryMatch } = require("./countryContext");

const VERSIONS_MAX_AGE_MS = 60 * 1000;
/** Shorter than this, the photo is a link and rides with the version read. */
const LINK_MAX_BYTES = 2048;
const TAIL_CHARS = 24;

/** One list of versions per market; photos are kept by technician id. */
const versionState = perMarketState(() => ({ at: 0, versions: null, loading: null }));
const photos = new Map();
let photoLoad = null;

const PHOTO = { $ifNull: ["$profilePicture", ""] };

/** The same mark the database works out in `readVersions`. */
function versionOf(photo) {
  const tail = Array.from(photo.slice(-2 * TAIL_CHARS)).slice(-TAIL_CHARS).join("");
  return `${Buffer.byteLength(photo, "utf8")}:${tail}`;
}

async function readVersions() {
  const match = currentCountryMatch() || {};
  const rows = await Technician.collection
    .aggregate([
      { $match: { ...match, profilePicture: { $type: "string", $ne: "" } } },
      { $project: { bytes: { $strLenBytes: PHOTO }, chars: { $strLenCP: PHOTO }, photo: PHOTO } },
      {
        $project: {
          bytes: 1,
          tail: {
            $cond: [
              { $gt: ["$chars", TAIL_CHARS] },
              { $substrCP: ["$photo", { $subtract: ["$chars", TAIL_CHARS] }, TAIL_CHARS] },
              "$photo",
            ],
          },
          link: { $cond: [{ $lte: ["$bytes", LINK_MAX_BYTES] }, "$photo", null] },
        },
      },
    ])
    .toArray();
  const versions = new Map();
  for (const row of rows) {
    versions.set(String(row._id), {
      version: `${row.bytes}:${row.tail}`,
      link: typeof row.link === "string" && row.link ? row.link : null,
    });
  }
  return versions;
}

async function getVersions() {
  const state = versionState.value;
  if (state.versions && Date.now() - state.at < VERSIONS_MAX_AGE_MS) return state.versions;
  if (state.loading) return state.loading;
  const loading = readVersions()
    .then((versions) => {
      // A change made while this read was on its way: do not keep the answer.
      if (state.loading === loading) {
        state.versions = versions;
        state.at = Date.now();
      }
      return versions;
    })
    .finally(() => {
      if (state.loading === loading) state.loading = null;
    });
  state.loading = loading;
  return loading;
}

async function loadPhotos(wanted) {
  const { ObjectId } = require("mongoose").Types;
  const rows = await Technician.collection
    .find(
      { _id: { $in: wanted.map((id) => new ObjectId(id)) } },
      { projection: { profilePicture: 1 }, readPreference: "secondaryPreferred" }
    )
    .toArray();
  for (const row of rows) {
    const photo = row.profilePicture;
    // Kept under the mark of what was read: a replica that has not caught up
    // yet gives the old photo, and the next request reads it again.
    if (typeof photo === "string" && photo) {
      photos.set(String(row._id), { version: versionOf(photo), photo });
    }
  }
}

/**
 * Every technician photo of the market in force, by technician id, with a
 * mark that changes when any of them does.
 * @returns {Promise<{ avatars: Record<string, string>, etag: string }>}
 */
async function getTechnicianAvatars() {
  const versions = await getVersions();
  const wanted = [...versions]
    .filter(([id, info]) => !info.link && photos.get(id)?.version !== info.version)
    .map(([id]) => id);
  if (wanted.length) {
    // One read at a time: a second caller waits for the first, then looks again.
    if (photoLoad) {
      await photoLoad.catch(() => {});
    } else {
      photoLoad = loadPhotos(wanted).finally(() => {
        photoLoad = null;
      });
      await photoLoad;
    }
  }
  const avatars = {};
  const hash = crypto.createHash("sha1");
  for (const id of [...versions.keys()].sort()) {
    const info = versions.get(id);
    const kept = photos.get(id);
    const photo = info.link || (kept ? kept.photo : null);
    if (!photo) continue;
    avatars[id] = photo;
    hash.update(`${id}=${info.link ? info.version : kept.version};`);
  }
  return { avatars, etag: `W/"avatars-${hash.digest("base64url")}"` };
}

/** After the office changes a technician: look at the photos again at once. */
function invalidateTechnicianAvatars() {
  versionState.forEach((state) => {
    state.at = 0;
    state.versions = null;
    state.loading = null;
  });
}

/** Between tests. */
function clearTechnicianAvatars() {
  invalidateTechnicianAvatars();
  photos.clear();
  photoLoad = null;
}

module.exports = {
  getTechnicianAvatars,
  invalidateTechnicianAvatars,
  clearTechnicianAvatars,
};
