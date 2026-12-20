/**
 * Proof of the job (14 Dec 2026): the driver's signature and the technician's
 * photos, and what an insurer is shown of them.
 *
 *   - The technician app sends photos to POST /api/jobs/:id/photos (tech API,
 *     controllers/jobPhotoController.js): "arrival" ones when they get there,
 *     "end" ones when the work is done. At most MAX_JOB_PHOTOS per job.
 *   - Without blob storage (production today) a photo is kept inline in the
 *     job as a data: URL, so one larger than MAX_INLINE_PHOTO_CHARS is refused.
 *   - With INSURER_PHOTOS_REQUIRED=true an insurer's case cannot be completed
 *     by the technician without one arrival and one end photo. Off by default,
 *     so the technician app of today keeps working.
 *   - An insurer sees the signature and the photos of its own finished cases
 *     only, through its portal's API, never as a public link. It never sees
 *     who the technician is.
 */

const PHOTO_STAGES = ["arrival", "end"];
const STAGE_TEXT = { arrival: "On arrival", end: "At the end" };
const MAX_JOB_PHOTOS = 10;
/** About 450 KB of picture once written out as base64. */
const MAX_INLINE_PHOTO_CHARS = 600 * 1024;
/** A picture fetched from blob storage larger than this is not served. */
const MAX_FETCHED_IMAGE_BYTES = 8 * 1024 * 1024;
/** Picture types that are served back; anything else (SVG included) is not. */
const SERVED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif", "image/heic", "image/heif"];

/** The photo list's fields without the picture itself (the list is select: false). */
const PHOTO_META_FIELDS =
  "job_photos._id job_photos.stage job_photos.mimetype job_photos.taken_at job_photos.lat job_photos.lng job_photos.uploaded_at";

function photosRequired() {
  return String(process.env.INSURER_PHOTOS_REQUIRED || "").trim().toLowerCase() === "true";
}

function isInsurerCase(job) {
  return Boolean(job && job.insurer && job.insurer.insurer_id);
}

/**
 * The photo stages a job still needs before the technician may complete it:
 * [] when the rule is off, when the job is not an insurer's case, or when
 * every stage has a photo.
 */
function missingPhotoStages(job, photos) {
  if (!photosRequired() || !isInsurerCase(job)) return [];
  const have = new Set((photos || []).map((p) => p && p.stage));
  return PHOTO_STAGES.filter((stage) => !have.has(stage));
}

const MISSING_TEXT = {
  arrival: "a photo on arrival",
  end: "a photo of the finished work",
};

/** "Take a photo on arrival and a photo of the finished work before completing this job." */
function missingPhotosMessage(missing) {
  const parts = missing.map((s) => MISSING_TEXT[s] || s);
  const list = parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}` : parts[0];
  return `This is an insurer's case: take ${list} before completing the job.`;
}

function finiteOrNull(value) {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN;
  return Number.isFinite(n) ? n : null;
}

/** A photo as the technician app is told about it (no picture, no URL). */
function photoForTechnician(p) {
  return {
    id: String(p._id),
    stage: p.stage,
    mimetype: p.mimetype || "image/jpeg",
    taken_at: p.taken_at || null,
    lat: finiteOrNull(p.lat),
    lng: finiteOrNull(p.lng),
    uploaded_at: p.uploaded_at || null,
  };
}

function pointOfPhoto(p) {
  const lat = finiteOrNull(p.lat);
  const lng = finiteOrNull(p.lng);
  if (lat == null || lng == null || (lat === 0 && lng === 0)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng };
}

/** A photo as the insurer is shown it: when, where, and the portal path of its picture. */
function photoForInsurer(jobId, p) {
  return {
    id: String(p._id),
    stage: p.stage,
    stage_text: STAGE_TEXT[p.stage] || "",
    taken_at: p.taken_at || p.uploaded_at || null,
    uploaded_at: p.uploaded_at || null,
    point: pointOfPhoto(p),
    image: `/cases/${jobId}/photos/${p._id}`,
  };
}

/** True when the job holds a signature that has not been cleared since it was given. */
function hasValidSignature(job) {
  if (!job || !job.customerSignatureUrl || !job.customerSignedAt) return false;
  const signedAt = new Date(job.customerSignedAt).getTime();
  if (!Number.isFinite(signedAt)) return false;
  if (job.customerSignatureInvalidatedAt) {
    const cleared = new Date(job.customerSignatureInvalidatedAt).getTime();
    if (Number.isFinite(cleared) && cleared >= signedAt) return false;
  }
  return true;
}

function pointOfJob(job) {
  const c = job?.locationCoordinates?.coordinates;
  if (!Array.isArray(c) || c.length < 2) return null;
  const [lng, lat] = c.map(Number);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) return null;
  return { lat, lng };
}

/** The fields proofForInsurer reads, for a query of one job. */
const PROOF_FIELDS =
  "job_status customerSignatureUrl customerSignedAt customerSignatureInvalidatedAt clientName location_label " +
  `locationCoordinates insurer.insurer_id ${PHOTO_META_FIELDS}`;

/**
 * What an insurer sees as proof of one of its finished jobs. `job` was read
 * with PROOF_FIELDS. Null for a job that is not finished.
 */
function proofForInsurer(job) {
  if (!job || job.job_status !== "completed") return null;
  const id = String(job._id);
  const signature = hasValidSignature(job)
    ? {
        signed_at: job.customerSignedAt,
        signed_by: job.clientName || "",
        place: job.location_label || "",
        point: pointOfJob(job),
        image: `/cases/${id}/signature`,
      }
    : null;
  const photos = (job.job_photos || [])
    .slice()
    .sort((a, b) => {
      const order = PHOTO_STAGES.indexOf(a.stage) - PHOTO_STAGES.indexOf(b.stage);
      if (order) return order;
      return new Date(a.taken_at || a.uploaded_at || 0) - new Date(b.taken_at || b.uploaded_at || 0);
    })
    .map((p) => photoForInsurer(id, p));
  return { signature, photos };
}

/** Load the proof of a job of this insurer, or null. */
async function loadProofForInsurer(jobId, insurerId) {
  const Job = require("../models/Job");
  const job = await Job.findOne({ _id: jobId, "insurer.insurer_id": insurerId }).select(PROOF_FIELDS).lean();
  return proofForInsurer(job);
}

// ---------------------------------------------------------------- pictures

/** A data: URL as { mimetype, buffer }, or null when it is not a picture we serve. */
function decodeDataUrl(url) {
  const text = String(url || "");
  if (!text.startsWith("data:")) return null;
  const comma = text.indexOf(",");
  if (comma < 0 || comma > 200) return null;
  const head = text.slice(5, comma).toLowerCase();
  const parts = head.split(";");
  const mimetype = parts[0].trim();
  if (!parts.includes("base64") || !SERVED_IMAGE_TYPES.includes(mimetype)) return null;
  const buffer = Buffer.from(text.slice(comma + 1), "base64");
  if (!buffer.length) return null;
  return { mimetype, buffer };
}

/** Blob storage hosts a stored picture may be fetched from (our own account only). */
function allowedImageHosts() {
  const fromString = /(?:^|;)AccountName=([^;]+)/i.exec(String(process.env.AZURE_STORAGE_CONNECTION_STRING || ""));
  const accounts = [process.env.AZURE_STORAGE_ACCOUNT_NAME, fromString && fromString[1]]
    .map((a) => String(a || "").trim().toLowerCase())
    .filter(Boolean);
  return [...new Set(accounts)].map((a) => `${a}.blob.core.windows.net`);
}

/**
 * A stored picture as { mimetype, buffer }: an inline data: URL is decoded,
 * a blob storage URL on our own account is fetched here, on the server.
 * `signUrl(url)` may return a URL with a read token for a private container.
 * Null when the picture cannot be had.
 */
async function loadStoredImage(url, { signUrl, fetchImpl } = {}) {
  const inline = decodeDataUrl(url);
  if (inline) return inline;
  let parsed;
  try {
    parsed = new URL(String(url || ""));
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" || !allowedImageHosts().includes(parsed.hostname.toLowerCase())) return null;
  const doFetch = fetchImpl || globalThis.fetch;
  if (typeof doFetch !== "function") return null;
  let target = parsed.toString();
  if (typeof signUrl === "function") {
    try {
      target = (await signUrl(target)) || target;
    } catch {
      // A plain URL is tried when no read token can be made.
    }
  }
  try {
    const res = await doFetch(target, { signal: AbortSignal.timeout(8000), redirect: "error" });
    if (!res || !res.ok) return null;
    const mimetype = String(res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    if (!SERVED_IMAGE_TYPES.includes(mimetype)) return null;
    const length = Number(res.headers.get("content-length") || 0);
    if (length > MAX_FETCHED_IMAGE_BYTES) return null;
    const buffer = Buffer.from(await res.arrayBuffer());
    if (!buffer.length || buffer.length > MAX_FETCHED_IMAGE_BYTES) return null;
    return { mimetype, buffer };
  } catch (err) {
    console.error("[jobProof] stored picture not fetched:", err.message);
    return null;
  }
}

/** Send a picture privately: kept by the browser for a few minutes, never by a shared cache. */
function sendImage(res, image) {
  res.setHeader("Content-Type", image.mimetype);
  res.setHeader("Content-Length", String(image.buffer.length));
  res.setHeader("Cache-Control", "private, max-age=300");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Content-Security-Policy", "default-src 'none'");
  res.setHeader("Content-Disposition", "inline");
  return res.end(image.buffer);
}

module.exports = {
  MAX_INLINE_PHOTO_CHARS,
  MAX_JOB_PHOTOS,
  PHOTO_META_FIELDS,
  PHOTO_STAGES,
  PROOF_FIELDS,
  STAGE_TEXT,
  decodeDataUrl,
  hasValidSignature,
  isInsurerCase,
  loadProofForInsurer,
  loadStoredImage,
  missingPhotoStages,
  missingPhotosMessage,
  photoForInsurer,
  photoForTechnician,
  photosRequired,
  proofForInsurer,
  sendImage,
};
