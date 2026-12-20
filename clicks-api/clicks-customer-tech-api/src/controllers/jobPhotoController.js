/**
 * The technician's photos of a job, as proof of the work (14 Dec 2026).
 *
 * POST /api/jobs/:id/photos   multipart: photo (the picture), stage
 * ("arrival" | "end"), taken_at (ISO time, optional), lat / lng (optional).
 *
 * Only the job's own technician, only while the job is under way, at most
 * MAX_JOB_PHOTOS. Blob storage is used when it is set up; otherwise the
 * picture is kept inline and one too large for that is refused. The rules
 * and the completion check are in clicks-shared/services/jobProof.js.
 */
const { Job } = require("../../../clicks-shared/models");
const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");
const proof = require("../../../clicks-shared/services/jobProof");
const { sameId } = require("../utils/ownership");

/** Job statuses in which a photo of each stage may be added. */
const STAGE_STATUSES = {
  arrival: ["en_route", "arrived", "in_progress"],
  end: ["arrived", "in_progress"],
};

function readPoint(rawLat, rawLng) {
  const read = (v) => (typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN);
  const lat = read(rawLat);
  const lng = read(rawLng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180 || (lat === 0 && lng === 0)) return null;
  return { lat, lng };
}

/** When the photo was taken, as the phone says; never in the future, never before the job. */
function readTakenAt(raw, job, now) {
  if (!raw) return now;
  const at = new Date(String(raw));
  if (Number.isNaN(at.getTime())) return now;
  if (at.getTime() > now.getTime() + 5 * 60 * 1000) return now;
  const created = job.createdAt ? new Date(job.createdAt).getTime() : 0;
  if (created && at.getTime() < created - 60 * 60 * 1000) return now;
  return at;
}

const uploadJobPhoto = async (req, res) => {
  try {
    const { id } = req.params;
    const job = await Job.findById(id).select("assignedTechnician job_status createdAt insurer.insurer_id").lean();
    if (!job) return res.status(404).json({ error: "Job not found", code: "NOT_FOUND" });
    if (!sameId(job.assignedTechnician, req.user.id)) {
      return res.status(403).json({ error: "This job is not assigned to you", code: "NOT_YOUR_JOB" });
    }
    const body = req.body || {};
    const stage = String(body.stage || "").trim().toLowerCase();
    if (!proof.PHOTO_STAGES.includes(stage)) {
      return res.status(400).json({ error: 'Say which photo this is: "arrival" or "end"', code: "BAD_STAGE" });
    }
    if (!STAGE_STATUSES[stage].includes(job.job_status)) {
      return res.status(400).json({
        error: stage === "arrival" ? "Arrival photos are taken once you are on your way or there" : "End photos are taken once you have arrived",
        code: "PHOTO_NOT_NOW",
        job_status: job.job_status,
      });
    }
    if (!req.file || !String(req.file.mimetype || "").startsWith("image/")) {
      return res.status(400).json({ error: "A photo is required", code: "PHOTO_REQUIRED" });
    }

    const counted = await Job.findById(id).select("job_photos._id").lean();
    if ((counted?.job_photos || []).length >= proof.MAX_JOB_PHOTOS) {
      return res.status(400).json({ error: `At most ${proof.MAX_JOB_PHOTOS} photos per job`, code: "PHOTO_LIMIT" });
    }

    const fileUploadService = require("../services/fileUploadService");
    const ext = (req.file.mimetype.split("/")[1] || "jpg").replace("jpeg", "jpg");
    const filename = `jobs/${id}/photo-${stage}-${Date.now()}.${ext}`;
    const url = await fileUploadService.uploadFile(req.file, filename);
    if (url.startsWith("data:") && url.length > proof.MAX_INLINE_PHOTO_CHARS) {
      return res.status(413).json({
        error: "This photo is too large to keep. Take it again at a lower size (under about 450 KB).",
        code: "PHOTO_TOO_LARGE",
        max_kb: Math.floor((proof.MAX_INLINE_PHOTO_CHARS * 3) / 4 / 1024),
      });
    }

    const now = new Date();
    const point = readPoint(body.lat ?? body.latitude, body.lng ?? body.longitude);
    const photo = {
      stage,
      url,
      mimetype: req.file.mimetype,
      taken_at: readTakenAt(body.taken_at, job, now),
      lat: point ? point.lat : null,
      lng: point ? point.lng : null,
      uploaded_at: now,
      by_technician: req.user.id,
    };
    // The count is in the filter, so two uploads at once cannot pass the limit.
    const updated = await Job.findOneAndUpdate(
      {
        _id: id,
        assignedTechnician: req.user.id,
        job_status: { $in: STAGE_STATUSES[stage] },
        [`job_photos.${proof.MAX_JOB_PHOTOS - 1}`]: { $exists: false },
      },
      { $push: { job_photos: photo } },
      { new: true, projection: proof.PHOTO_META_FIELDS }
    ).lean();
    if (!updated) {
      return res.status(400).json({
        error: `At most ${proof.MAX_JOB_PHOTOS} photos per job, while the job is under way`,
        code: "PHOTO_LIMIT",
      });
    }
    const photos = (updated.job_photos || []).map(proof.photoForTechnician);
    res.status(201).json({
      message: "Photo saved",
      photo: photos[photos.length - 1],
      photos,
      required: proof.photosRequired() && proof.isInsurerCase(job),
      missing: proof.missingPhotoStages(job, photos),
    });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ error: "Failed to save the photo", code: "PHOTO_FAILED" });
  }
};

module.exports = { uploadJobPhoto, STAGE_STATUSES };
