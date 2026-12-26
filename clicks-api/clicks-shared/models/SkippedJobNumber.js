const mongoose = require("mongoose");

/**
 * A number in a technician's job card book that never came in, once somebody
 * asked about it or explained it. A gap nobody has touched has no row: it is
 * worked out from the Job IDs (services/jobPapersNumbers.js).
 */
const SKIPPED_NUMBER_ANSWERS = ["spoiled", "free_inspection", "cancelled", "lost", "other_job"];

const SkippedJobNumberSchema = new mongoose.Schema(
  {
    technician_id: { type: mongoose.Schema.Types.ObjectId, ref: "Technician", required: true },
    number: { type: Number, required: true },
    asked_at: { type: Date, default: null },
    asked_by: { type: String, default: "" },
    answer: { type: String, enum: ["", ...SKIPPED_NUMBER_ANSWERS], default: "" },
    note: { type: String, default: "", maxlength: 300 },
    /** The technician's own answer waits for finance to close it. */
    answered_by_technician: { type: Boolean, default: false },
    answered_by: { type: String, default: "" },
    answered_at: { type: Date, default: null },
    closed: { type: Boolean, default: false },
    closed_by: { type: String, default: "" },
    closed_at: { type: Date, default: null },
  },
  { timestamps: true }
);

SkippedJobNumberSchema.index({ technician_id: 1, number: 1 }, { unique: true });
SkippedJobNumberSchema.add({ countryCode: { type: String, index: true } });
SkippedJobNumberSchema.plugin(require("./plugins/countryScope"), { stamp: true });

module.exports = mongoose.model("SkippedJobNumber", SkippedJobNumberSchema);
module.exports.SKIPPED_NUMBER_ANSWERS = SKIPPED_NUMBER_ANSWERS;
