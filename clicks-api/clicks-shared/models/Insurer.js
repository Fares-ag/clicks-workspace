const mongoose = require("mongoose");

/**
 * An insurance company that pays for its own customers' visits under a
 * contract (services/insurerCover.js). It has its own portal and its own
 * logins (models/InsurerUser.js), a list of covered cars
 * (models/CoveredVehicle.js) and the terms below. It is not a Business:
 * a business sends us customers for a share of the job, an insurer buys
 * cover for cars it names.
 */
const InsurerSchema = new mongoose.Schema(
  {
    /** The market this insurer works in (see models/Country.js). */
    countryCode: { type: String, default: "QA", index: true },
    name: { type: String, required: true, trim: true, maxlength: 200 },
    phone: { type: String, default: "", trim: true },
    email: { type: String, default: "", trim: true, lowercase: true },
    isActive: { type: Boolean, default: true },
    /** Job types a covered car may have under the contract. */
    coveredServices: { type: [String], default: [] },
    /** Covered visits per car in one cover period. null: no limit. */
    visitLimit: { type: Number, default: null, min: 0 },
    /** Of those, how many may be tows. null: no separate limit. */
    towLimit: { type: Number, default: null, min: 0 },
    contractStart: { type: Date, default: null },
    contractEnd: { type: Date, default: null },
    /** Minutes from request to arrival the contract promises. */
    responseTargetMinutes: { type: Number, default: 60, min: 1 },
    /** What the insurer is charged; the monthly statement is built on it. */
    feePerVisit: { type: Number, default: 0, min: 0 },
    feePerTow: { type: Number, default: 0, min: 0 },
    feePerCarPerYear: { type: Number, default: 0, min: 0 },
    /** The number the insurer's customers call, shown on its portal. */
    hotline: { type: String, default: "", trim: true },
    /** The last case number given out; the next case takes the one after. */
    caseSeq: { type: Number, default: 0 },
    /** Where its cases are counted in our source reports. */
    source: { type: mongoose.Schema.Types.ObjectId, ref: "Source", default: null },
  },
  { timestamps: true }
);

InsurerSchema.index({ name: 1 });

// Inside a market, every query on this model only sees that market's rows.
InsurerSchema.plugin(require("./plugins/countryScope"));

module.exports = mongoose.model("Insurer", InsurerSchema);
