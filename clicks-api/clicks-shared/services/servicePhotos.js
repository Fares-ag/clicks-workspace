/**
 * Photos for the services on the app's Services tab (see models/ServicePhoto).
 * The admin API stores them; both APIs serve them to anyone, since they are
 * the same pictures every customer sees.
 */
const mongoose = require("mongoose");
const ServicePhoto = require("../models/ServicePhoto");

/** Largest photo accepted, after the admin site has shrunk it. */
const MAX_PHOTO_BYTES = 500 * 1024;
const ID = /^[a-f0-9]{24}$/;
// A photo saved but never used in a saved list is removed after this long.
const UNUSED_PHOTO_MS = 24 * 60 * 60 * 1000;

/** The type a file really is, read from its first bytes; null if none of ours. */
function sniffImageType(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return "image/png";
  }
  if (buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WEBP") {
    return "image/webp";
  }
  return null;
}

function photoError(message, code, status = 400) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  return err;
}

/**
 * Stores a photo sent as a data URL or bare base64.
 * @returns {Promise<{id: string, bytes: number, content_type: string}>}
 */
async function saveServicePhoto(raw, adminId = null) {
  if (typeof raw !== "string" || !raw.trim()) {
    throw photoError("Send the photo as base64 in `data`", "PHOTO_MISSING");
  }
  const base64 = raw.replace(/^data:[^;,]+;base64,/, "").replace(/\s+/g, "");
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) {
    throw photoError("The photo is not valid base64", "PHOTO_INVALID");
  }
  if ((base64.length * 3) / 4 > MAX_PHOTO_BYTES + 4) {
    throw photoError("The photo is too large (500 KB at most)", "PHOTO_TOO_LARGE", 413);
  }
  const data = Buffer.from(base64, "base64");
  if (data.length > MAX_PHOTO_BYTES) {
    throw photoError("The photo is too large (500 KB at most)", "PHOTO_TOO_LARGE", 413);
  }
  const contentType = sniffImageType(data);
  if (!contentType) {
    throw photoError("Use a JPEG, PNG or WebP photo", "PHOTO_TYPE");
  }
  const doc = await ServicePhoto.create({
    data,
    content_type: contentType,
    bytes: data.length,
    uploaded_by: adminId && mongoose.isValidObjectId(adminId) ? adminId : null,
  });
  return { id: String(doc._id), bytes: data.length, content_type: contentType };
}

/** Express handler: GET .../service-photos/:id, open to anyone. */
async function sendServicePhoto(req, res) {
  const id = String(req.params.id || "");
  if (!ID.test(id)) return res.status(404).end();
  try {
    const photo = await ServicePhoto.findById(id).select("data content_type").lean();
    if (!photo) return res.status(404).end();
    // A photo never changes (a new one has a new id), so phones keep it.
    res.set("Cache-Control", "public, max-age=31536000, immutable");
    res.set("Content-Type", photo.content_type);
    res.set("X-Content-Type-Options", "nosniff");
    const body = Buffer.isBuffer(photo.data) ? photo.data : Buffer.from(photo.data.buffer || photo.data);
    return res.send(body);
  } catch (_err) {
    return res.status(404).end();
  }
}

/**
 * Removes photos no saved service uses, once they are a day old (an admin
 * who uploads and then does not save leaves one behind).
 * @param {Array<{photo?: string|null}>} services the list just saved
 */
async function removeUnusedServicePhotos(services) {
  const used = (services || []).map((s) => s && s.photo).filter((id) => id && ID.test(id));
  const cutoff = new Date(Date.now() - UNUSED_PHOTO_MS);
  const result = await ServicePhoto.deleteMany({ _id: { $nin: used }, createdAt: { $lt: cutoff } });
  return result.deletedCount || 0;
}

/** The address the customer app loads a photo from (tech API). */
function publicServicePhotoPath(id) {
  return id && ID.test(id) ? `/api/config/service-photos/${id}` : null;
}

module.exports = {
  MAX_PHOTO_BYTES,
  saveServicePhoto,
  sendServicePhoto,
  removeUnusedServicePhotos,
  publicServicePhotoPath,
  sniffImageType,
};
