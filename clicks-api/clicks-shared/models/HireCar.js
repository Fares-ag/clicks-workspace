const mongoose = require("mongoose");

/**
 * A hire car a dealership gives an owner while their own car is repaired
 * (services/dealerCars.js): one of the dealership's courtesy cars or one
 * from a rental company. One open hire car per towed case.
 */
const reading = {
  at: { type: Date, default: null },
  km: { type: Number, default: null, min: 0 },
  fuel: { type: String, default: "", maxlength: 20 },
  note: { type: String, default: "", maxlength: 500 },
  by_name: { type: String, default: "", maxlength: 120 },
};

const HireCarSchema = new mongoose.Schema(
  {
    countryCode: { type: String, default: "QA", index: true },
    insurer_id: { type: mongoose.Schema.Types.ObjectId, ref: "Insurer", required: true },
    /** The towed car's case (a Job) this hire car is for. */
    case_job_id: { type: mongoose.Schema.Types.ObjectId, ref: "Job", required: true },
    caseNumber: { type: String, default: "" },
    branch_id: { type: mongoose.Schema.Types.ObjectId, ref: "DealerBranch", default: null },
    supplier: { type: String, enum: ["own", "rental"], required: true },
    supplierName: { type: String, default: "", trim: true, maxlength: 120 },
    plate: { type: String, required: true, trim: true, maxlength: 40 },
    plateKey: { type: String, required: true },
    car: { type: String, default: "", trim: true, maxlength: 120 },
    driverName: { type: String, default: "", trim: true, maxlength: 120 },
    driverPhone: { type: String, default: "", trim: true, maxlength: 40 },
    deliverTo: { type: String, default: "", trim: true, maxlength: 400 },
    planned_at: { type: Date, default: null },
    /** Who takes it to the owner: the dealership itself, or a Sanad driver (models/DealerCarMove.js). */
    deliveredBy: { type: String, enum: ["own", "sanad"], default: "own" },
    status: { type: String, enum: ["booked", "out", "back", "cancelled"], default: "booked" },
    /** true while booked or out. */
    open: { type: Boolean, default: true },
    out: reading,
    back: reading,
    cancelled_at: { type: Date, default: null },
    created_by_name: { type: String, default: "", maxlength: 120 },
  },
  { timestamps: true }
);

HireCarSchema.index({ insurer_id: 1, status: 1, createdAt: -1 });
// One car cannot be with two owners at once.
HireCarSchema.index(
  { insurer_id: 1, plateKey: 1 },
  { unique: true, partialFilterExpression: { open: true }, name: "one_open_hire_per_plate" }
);

HireCarSchema.plugin(require("./plugins/countryScope"));

module.exports = mongoose.model("HireCar", HireCarSchema);
