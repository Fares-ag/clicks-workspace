/**
 * A one-off amount for one person in one month: a bonus, an advance being
 * paid back, a deduction for damage. A salary advance HR approved is one of
 * these, linked to its HrAdvance.
 *
 * A deduction carries the bank's reason code: 01 working hours, 02 work
 * arrangements, 03 harm or damage, 04 advances, 99 other (with a note).
 * Once its month's payroll is locked the item is locked with it.
 */
const mongoose = require("mongoose");

const DEDUCTION_REASONS = ["01", "02", "03", "04", "99"];

const HrPayItemSchema = new mongoose.Schema(
  {
    employee: { type: mongoose.Schema.Types.ObjectId, ref: "HrEmployee", required: true, index: true },
    month: { type: String, required: true, match: /^\d{4}-\d{2}$/ },
    kind: { type: String, enum: ["addition", "deduction"], required: true },
    label: { type: String, required: true, trim: true },
    amount: { type: Number, required: true, min: 0.01 },
    reasonCode: { type: String, enum: ["", ...DEDUCTION_REASONS], default: "" },
    note: { type: String, default: "" },
    /** Made by the payroll itself: the part of a deduction the limits pushed on. */
    carriedFrom: { type: String, default: "" },
    /** The salary advance this deduction pays back (and the part of it carried on). */
    advance: { type: mongoose.Schema.Types.ObjectId, ref: "HrAdvance", default: null, index: true },
    /** The most taken in one month, when HR set an instalment; 0 means as much as the limits allow. */
    perMonth: { type: Number, default: 0 },
    lockedIn: { type: mongoose.Schema.Types.ObjectId, ref: "HrPayrollRun", default: null },
    createdBy: { type: String, default: "" },
  },
  { timestamps: true }
);

HrPayItemSchema.index({ countryCode: 1, month: 1 });

// The market this row belongs to. Inside a market every query only sees that
// market's rows, and a new row is given that market.
HrPayItemSchema.add({ countryCode: { type: String, index: true } });
HrPayItemSchema.plugin(require("./plugins/countryScope"), { stamp: true });

module.exports = mongoose.model("HrPayItem", HrPayItemSchema);
module.exports.DEDUCTION_REASONS = DEDUCTION_REASONS;
