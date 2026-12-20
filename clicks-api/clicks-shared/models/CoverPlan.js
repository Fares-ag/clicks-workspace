const mongoose = require("mongoose");

/**
 * A dealership's roadside cover plan (services/dealerCover.js): what a car
 * sold with this plan is covered for, for how long from its handover, and
 * what Sanad charges the dealership for each car. Sanad's staff set plans on
 * the admin site (the price is a commercial term); the dealership reads them.
 *
 * A car on a plan is checked against the plan's services and yearly limits
 * instead of the dealership's own contract terms.
 */
const CoverPlanSchema = new mongoose.Schema(
  {
    countryCode: { type: String, default: "QA", index: true },
    insurer_id: { type: mongoose.Schema.Types.ObjectId, ref: "Insurer", required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    /** Car brands the plan is for ("Toyota", "Lexus"); empty: every brand the dealership sells. */
    brands: { type: [String], default: [] },
    /** Months of cover from the handover day. */
    months: { type: Number, required: true, min: 1, max: 120 },
    /** Job types a car on the plan may have. */
    coveredServices: { type: [String], default: [] },
    /** Covered visits per car in each year of cover. null: no limit. */
    visitLimit: { type: Number, default: null, min: 0 },
    /** Of those, how many may be tows in each year. null: no separate limit. */
    towLimit: { type: Number, default: null, min: 0 },
    /** Parts (a battery, a tyre) are paid by the dealership, not the owner. */
    partsIncluded: { type: Boolean, default: false },
    /** What Sanad charges the dealership for one car enrolled on the plan. */
    pricePerCar: { type: Number, default: 0, min: 0 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

CoverPlanSchema.index({ insurer_id: 1, isActive: 1, name: 1 });

CoverPlanSchema.plugin(require("./plugins/countryScope"));

module.exports = mongoose.model("CoverPlan", CoverPlanSchema);
