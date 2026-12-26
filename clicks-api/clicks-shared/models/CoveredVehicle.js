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
    /**
     * The plate as it was given, for display. An insurer's row always has one
     * (services/insurerCover.js refuses a row without). A dealership's new car
     * may have none yet: it is covered from handover, and the plate is saved
     * here when a job first records it (services/dealerCover.js).
     */
    plate: { type: String, default: "", trim: true, maxlength: 40 },
    /**
     * The plate with only its letters and digits, for matching. A car with no
     * plate yet keeps "~" and its VIN here, which no plate can ever match.
     */
    plateKey: { type: String, required: true, index: true },
    /** The VIN with only its letters and digits, and its last 6 characters, for matching. */
    vinKey: { type: String, default: "" },
    vinTail: { type: String, default: "" },
    // A dealership's car (Insurer.kind "dealer"): sold on this day, on this invoice, on this plan, at this showroom.
    handoverDate: { type: Date, default: null },
    invoiceNumber: { type: String, default: "", trim: true, maxlength: 80 },
    plan_id: { type: mongoose.Schema.Types.ObjectId, ref: "CoverPlan", default: null },
    branch_id: { type: mongoose.Schema.Types.ObjectId, ref: "DealerBranch", default: null },
    /** The salesperson's name, as their login is named. */
    soldBy: { type: String, default: "", trim: true, maxlength: 120 },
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
    /**
     * The car's QR sticker (services/carStickers.js): the code printed on it.
     * Never read by default, so no list or export carries it by accident.
     */
    sticker: {
      type: new mongoose.Schema(
        {
          code: { type: String, default: "" },
          made_at: { type: Date, default: null },
          /** A request is being sent right now: a second one waits. */
          busy_until: { type: Date, default: null },
        },
        { _id: false }
      ),
      default: undefined,
      select: false,
    },
  },
  { timestamps: true }
);

CoveredVehicleSchema.index({ insurer_id: 1, plateKey: 1 }, { unique: true });
CoveredVehicleSchema.index({ insurer_id: 1, policyNumber: 1 });
CoveredVehicleSchema.index({ insurer_id: 1, status: 1, coverEnd: 1 });
// The customer app's "covered by" on a car found by its VIN (services/customerInsurerCover.js).
CoveredVehicleSchema.index({ vinNumber: 1 }, { partialFilterExpression: { vinNumber: { $gt: "" } } });
// A dealership's car found by its VIN, all of it or its last 6 characters (services/dealerCover.js).
CoveredVehicleSchema.index({ vinKey: 1 }, { partialFilterExpression: { vinKey: { $gt: "" } } });
CoveredVehicleSchema.index({ vinTail: 1 }, { partialFilterExpression: { vinTail: { $gt: "" } } });
CoveredVehicleSchema.index({ insurer_id: 1, branch_id: 1, createdAt: -1 });
CoveredVehicleSchema.index({ "sticker.code": 1 }, { unique: true, partialFilterExpression: { "sticker.code": { $gt: "" } } });

// Inside a market, every query on this model only sees that market's rows.
CoveredVehicleSchema.plugin(require("./plugins/countryScope"));

module.exports = mongoose.model("CoveredVehicle", CoveredVehicleSchema);
