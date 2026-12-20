/**
 * Proof of the job on the insurance portal (14 Dec 2026): the driver's
 * signature and the technician's photos of one of the insurer's own finished
 * cases, served through the portal's API with the insurer's sign-in.
 *
 * The picture is decoded (inline data: URL) or fetched here from our blob
 * storage, so the portal never holds a public link. Rules and shapes are in
 * clicks-shared/services/jobProof.js.
 */
const mongoose = require("mongoose");
const { Job } = require("../../../clicks-shared/models");
const { str } = require("../../../clicks-shared/utils/coerce");
const proof = require("../../../clicks-shared/services/jobProof");
const { handler, refuse } = require("./insurerPortalController");

/** A read token for a blob on a private container, when this API can make one. */
async function signBlobUrl(url) {
  if (!process.env.AZURE_STORAGE_CONNECTION_STRING) return url;
  const { extractBlobName } = require("../utils/sasHelper");
  const { generateSASUrl } = require("../utils/azureStorage");
  const blobName = extractBlobName(url);
  return blobName ? generateSASUrl(blobName) : url;
}

/** The insurer's own finished job, with only the fields asked for. */
async function finishedJobOf(req, select) {
  const id = str(req.params.id, { maxLength: 40 });
  if (!mongoose.isValidObjectId(id)) throw refuse(404, "NOT_FOUND", "That case was not found");
  const job = await Job.findOne({ _id: id, "insurer.insurer_id": req.insurer._id, job_status: "completed" })
    .select(select)
    .lean();
  if (!job) throw refuse(404, "NOT_FOUND", "That case was not found");
  return job;
}

async function serve(res, url) {
  const image = await proof.loadStoredImage(url, { signUrl: signBlobUrl });
  if (!image) throw refuse(404, "NO_PICTURE", "This picture is not available");
  return proof.sendImage(res, image);
}

/** GET /cases/:id/signature */
const caseSignature = handler(async (req, res) => {
  const job = await finishedJobOf(req, "customerSignatureUrl customerSignedAt customerSignatureInvalidatedAt");
  if (!proof.hasValidSignature(job)) throw refuse(404, "NO_SIGNATURE", "This case has no signature");
  await serve(res, job.customerSignatureUrl);
});

/** GET /cases/:id/photos/:photoId */
const casePhoto = handler(async (req, res) => {
  const photoId = str(req.params.photoId, { maxLength: 40 });
  if (!mongoose.isValidObjectId(photoId)) throw refuse(404, "NOT_FOUND", "That photo was not found");
  const job = await finishedJobOf(req, { job_photos: { $elemMatch: { _id: new mongoose.Types.ObjectId(photoId) } } });
  const photo = (job.job_photos || [])[0];
  if (!photo || !photo.url) throw refuse(404, "NOT_FOUND", "That photo was not found");
  await serve(res, photo.url);
});

module.exports = { caseSignature, casePhoto, signBlobUrl };
