/**
 * POST /api/insurer/cases/:id/track-link : a fresh tracking link for the
 * insurer's staff to send the driver themselves (when the texts are off, or
 * the driver lost the text). A new link ends the old one. Answers { link }
 * once; the case page never shows it again (services/insurerTrackLinks.js).
 */
const mongoose = require("mongoose");
const { Job, Lead } = require("../../../clicks-shared/models");
const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");
const { recordInsurerActivity } = require("../../../clicks-shared/services/insurerActivity");
const track = require("../../../clicks-shared/services/insurerTrackLinks");

const JOB_SELECT = "insurer licensePlate job_status completed_at customer_id";

/** A refusal from the service: its own 4xx status and code. */
const refused = (res, err) => res.status(err.status).json({ code: err.code, message: err.message });

/** The case's job: the id may be the job's, or the portal case (lead) that became it. */
async function jobOfCase(insurer, id) {
  const job = await Job.findOne({ _id: id, "insurer.insurer_id": insurer._id }).select(JOB_SELECT).lean();
  if (job) return { job };
  const lead = await Lead.findOne({ _id: id, "insurer.insurer_id": insurer._id }).select("status job_id").lean();
  if (!lead) return {};
  if (lead.status === "converted" && lead.job_id) {
    const moved = await Job.findOne({ _id: lead.job_id, "insurer.insurer_id": insurer._id }).select(JOB_SELECT).lean();
    if (moved) return { job: moved };
  }
  return { waiting: true };
}

const makeTrackLink = async (req, res) => {
  try {
    const id = String(req.params.id || "").slice(0, 40);
    if (!mongoose.isValidObjectId(id)) return res.status(404).json({ code: "NOT_FOUND", message: "That case was not found" });
    const insurer = req.insurer;
    const { job, waiting } = await jobOfCase(insurer, id);
    if (waiting) {
      return res
        .status(409)
        .json({ code: "NO_JOB_YET", message: "The tracking link is ready once Sanad has sent a technician." });
    }
    if (!job) return res.status(404).json({ code: "NOT_FOUND", message: "That case was not found" });
    const made = await track.handOutLink(job, new Date());
    await recordInsurerActivity(req, {
      action: "cases.track_link",
      summary: `Got a new tracking link for case ${job.insurer?.caseNumber || ""} to send the driver`.replace(/\s+/g, " ").trim(),
      details: { plate: job.insurer?.plate || job.licensePlate || "" },
      target: { kind: "case", id: job._id, name: job.insurer?.caseNumber || "" },
    });
    res.status(201).json({ link: made.link });
  } catch (err) {
    if (err instanceof track.TrackRefusal) return refused(res, err);
    console.error("Insurer tracking link error:", err);
    captureHandledError(err, req);
    res.status(500).json({ code: "SERVER", message: "Something went wrong on our side. Try again." });
  }
};

module.exports = { makeTrackLink };
