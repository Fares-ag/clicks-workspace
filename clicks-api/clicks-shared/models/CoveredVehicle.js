const mongoose = require("mongoose");

/**
 * A car an insurer has covered (services/insurerCover.js). The insurer, or
 * our own staff for it, uploads these rows; a job for the car's plate inside
 * the cover dates is the insurer's case.
 *
 * One row per insurer and plate: uploading the plate again updates the row
 * (a renewal moves the dates, and visits are counted inside the dates).
 */
const CoveredVehicleSchema = new mongoose.Schema(
  {
    /** The market this row belongs to: its insurer's. */
    countryCode: { type: String, default: "QA", index: true },
    insurer_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Insurer",
      required: true,
      index: true,
    },
    /** The plate as it was given, for display. */
    plate: { type: String, required: true, trim: true, maxlength: 40 },
    /** The plate with only its letters and digits, for matching. */
    plateKey: { type: String, required: true, index: true },
    policyNumber: { type: String, default: "", trim: true, maxlength: 80 },
    holderName: { type: String, default: "", trim: true, maxlength: 200 },
    holderPhone: { type: String, default: "", trim: true, maxlength: 40 },
    vehicleMake: { type: String, default: "", trim: true, maxlength: 80 },
    vehicleModel: { type: String, default: "", trim: true, maxlength: 80 },
    vehicleYear: { type: Number, default: null },
    vinNumber: { type: String, default: "", trim: true, maxlength: 40 },
    coverStart: { type: Date, required: true },
    coverEnd: { type: Date, required: true },
    /** "cancelled": taken off cover before its end date. Never deleted. */
    status: { type: String, enum: ["active", "cancelled"], default: "active" },
    cancelled_at: { type: Date, default: null },
    added_by: { type: String, default: "" },
  },
  { timestamps: true }
);

CoveredVehicleSchema.index({ insurer_id: 1, plateKey: 1 }, { unique: true });
CoveredVehicleSchema.index({ insurer_id: 1, policyNumber: 1 });
CoveredVehicleSchema.index({ insurer_id: 1, status: 1, coverEnd: 1 });

// Inside a market, every query on this model only sees that market's rows.
CoveredVehicleSchema.plugin(require("./plugins/countryScope"));

module.exports = mongoose.model("CoveredVehicle", CoveredVehicleSchema);
