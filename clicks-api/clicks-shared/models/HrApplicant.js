/**
 * Someone applying for a job, from the first contact to their first day.
 *
 * A technician who signs up in the technician app arrives here by itself
 * (source "technician_app", linked to that account). Approving the account
 * stays with the admin portal; HR runs the hiring steps and the first-day
 * checklist, and opens the staff file when the person starts.
 */
const mongoose = require("mongoose");

const { ObjectId } = mongoose.Schema.Types;
const APPLICANT_STAGES = ["applied", "interview", "offer", "accepted", "turned_down"];

const HrApplicantSchema = new mongoose.Schema(
  {
    opening: { type: ObjectId, ref: "HrOpening", default: null },
    role: { type: String, default: "", trim: true },
    kind: { type: String, enum: ["technician", "office"], default: "office" },
    name: { type: String, required: true, trim: true },
    phone: { type: String, default: "", trim: true },
    email: { type: String, default: "", trim: true, lowercase: true },
    nationality: { type: String, default: "", trim: true },
    source: { type: String, enum: ["manual", "technician_app"], default: "manual" },
    technician: { type: ObjectId, ref: "Technician", default: null },
    stage: { type: String, enum: APPLICANT_STAGES, default: "applied" },
    stageAt: { type: Date, default: Date.now },
    expectedStart: { type: Date, default: null },
    /** The pay offered. Manager only. */
    offer: {
      basic: { type: Number, default: 0, select: false },
      allowances: { type: Number, default: 0, select: false },
    },
    cv: { type: ObjectId, ref: "HrFile", default: null },
    notes: {
      type: [
        new mongoose.Schema(
          { text: String, by: String, at: { type: Date, default: Date.now } },
          { _id: false }
        ),
      ],
      default: [],
    },
    onboarding: {
      type: [
        new mongoose.Schema(
          {
            key: { type: String, required: true },
            label: { type: String, required: true },
            done: { type: Boolean, default: false },
            doneAt: { type: Date, default: null },
            doneBy: { type: String, default: "" },
          },
          { _id: false }
        ),
      ],
      default: [],
    },
    /** The staff file opened for this person, once they start. */
    employee: { type: ObjectId, ref: "HrEmployee", default: null },
  },
  { timestamps: true }
);

HrApplicantSchema.index({ technician: 1 }, { unique: true, partialFilterExpression: { technician: { $type: "objectId" } } });
HrApplicantSchema.index({ countryCode: 1, stage: 1 });

// The market this row belongs to. Inside a market every query only sees that
// market's rows, and a new row is given that market.
HrApplicantSchema.add({ countryCode: { type: String, index: true } });
HrApplicantSchema.plugin(require("./plugins/countryScope"), { stamp: true });

module.exports = mongoose.model("HrApplicant", HrApplicantSchema);
module.exports.APPLICANT_STAGES = APPLICANT_STAGES;
