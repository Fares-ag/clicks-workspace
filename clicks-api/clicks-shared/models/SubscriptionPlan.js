const mongoose = require("mongoose");

const IncludedSchema = new mongoose.Schema(
  {
    serviceTypes: { type: [String], default: [] },
    quota: { type: Number, required: true, min: 0 },
    bucket: { type: String, default: "", trim: true },
    /**
     * What the quantity is for: the whole package ("period"), each package
     * week, or each package month. Weeks and months start on the day the
     * package started; what is not used by the reset lapses.
     */
    per: { type: String, enum: ["period", "week", "month"], default: "period" },
  },
  { _id: false }
);

const IntervalSchema = new mongoose.Schema(
  {
    interval: { type: String, enum: ["month", "year"], required: true },
    durationMonths: { type: Number, required: true, min: 1 },
    priceQar: { type: Number, required: true, min: 0 },
    included: { type: [IncludedSchema], default: [] },
  },
  { _id: false }
);

const SubscriptionPlanSchema = new mongoose.Schema(
  {
    /**
     * The market this row belongs to (see models/Country.js).
     * The default only keeps old code paths working: every new row sets it.
     * Rows from before markets existed have no value and are read as "QA".
     */
    countryCode: { type: String, default: "QA", index: true },
    code: { type: String, required: true, unique: true, trim: true, lowercase: true },
    name_en: { type: String, required: true, trim: true },
    name_ar: { type: String, default: "", trim: true },
    /**
     * What kind of package this is ("wash", "maintenance", ...). Customers
     * browse by it, and a car holds one live package per category. Plans
     * from before categories are "general".
     */
    category: { type: String, default: "general", trim: true, lowercase: true },
    /** A line or two shown under the name where packages are browsed. */
    description_en: { type: String, default: "", trim: true, maxlength: 600 },
    description_ar: { type: String, default: "", trim: true, maxlength: 600 },
    discountPercent: { type: Number, default: 0, min: 0, max: 100 },
    eligibleServiceTypes: { type: [String], default: [] },
    /**
     * Emergency service types (SOS, towing, jump start, breakdown) are excluded
     * from membership cover unless an admin turns this on for the plan.
     */
    coversEmergency: { type: Boolean, default: false },
    intervals: { type: [IntervalSchema], default: [] },
    active: { type: Boolean, default: true },
    sortOrder: { type: Number, default: 0 },
  },
  { timestamps: true }
);

// Inside a market, every query on this model only sees that market's rows.
SubscriptionPlanSchema.plugin(require("./plugins/countryScope"));

module.exports = mongoose.model("SubscriptionPlan", SubscriptionPlanSchema);
