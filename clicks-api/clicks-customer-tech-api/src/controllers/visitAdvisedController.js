/**
 * A technician advises the owner of a dealership's car to visit the workshop
 * (15 Dec 2026).
 *
 *   POST /api/jobs/:id/visit-advised { note }
 *
 * Only the technician assigned to the job, and only on a dealership's car
 * (Job.insurer.insurer_id is an Insurer of kind "dealer"). The advice goes to
 * the dealership's portal (Visits advised), where After-sales calls the owner
 * and records how it went. The dealership never sees who the technician is.
 */
const { Job, Insurer } = require("../../../clicks-shared/models");
const { str } = require("../../../clicks-shared/utils/coerce");
const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");
const { assertJobAccess } = require("../utils/ownership");

class Refusal extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
const refuse = (status, code, message) => new Refusal(status, code, message);

function answerRefusal(res, err) {
  return res.status(err.status).json({ error: err.message, code: err.code });
}

/** Wraps a handler: a refusal becomes its answer, anything else a 500 that is reported. */
function handler(fn) {
  return async (req, res) => {
    let refusal = null;
    try {
      await fn(req, res);
      return;
    } catch (err) {
      if (err instanceof Refusal) {
        refusal = err;
      } else {
        console.error("Visit advised error:", err);
        captureHandledError(err, req);
        return res.status(500).json({ error: "Something went wrong on our side. Try again.", code: "SERVER" });
      }
    }
    answerRefusal(res, refusal);
  };
}

const adviseVisit = handler(async (req, res) => {
  const note = str(req.body?.note, { maxLength: 1000 }).trim();
  if (note.length < 3) throw refuse(400, "NO_NOTE", "Say what the workshop should look at");

  const job = await Job.findById(req.params.id).select("assignedTechnician job_status insurer.insurer_id workshopVisitAdvised").lean();
  if (!job) throw refuse(404, "NOT_FOUND", "Job not found");
  if (!assertJobAccess(job, req.user)) throw refuse(403, "FORBIDDEN", "This job is not assigned to you");
  if (job.job_status === "cancelled") throw refuse(409, "CANCELLED", "This job was cancelled");

  const insurerId = job.insurer?.insurer_id;
  const dealer = insurerId ? await Insurer.findById(insurerId).select("kind").lean() : null;
  if (!dealer || dealer.kind !== "dealer") {
    throw refuse(409, "NOT_DEALER_CAR", "Only a dealership's car can be sent back to its workshop");
  }

  const advice = {
    note,
    at: new Date(),
    by_technician: req.user.id,
    // A new piece of advice is a new follow-up for the dealership.
    status: "new",
    status_note: "",
    status_at: null,
    status_by: null,
  };
  await Job.updateOne({ _id: job._id }, { $set: { workshopVisitAdvised: advice } });

  res.json({
    message: "Sent to the dealership. Its after-sales team will call the owner.",
    workshopVisitAdvised: { note: advice.note, at: advice.at, status: advice.status },
  });
});

module.exports = { adviseVisit };
