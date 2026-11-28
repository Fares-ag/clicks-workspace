const mongoose = require("mongoose");

/**
 * Cash that left or corrected the accountant's cash box. Cash coming IN is
 * not stored here: it is the amount collected on each closed technician
 * settlement. This holds what happens to it afterwards.
 *
 * - deposit: cash paid into the bank (amount is positive).
 * - adjustment: an opening balance or a correction (amount may be negative).
 */
const FinanceCashMovementSchema = new mongoose.Schema(
  {
    type: { type: String, enum: ["deposit", "adjustment"], required: true },
    amount: { type: Number, required: true },
    // Qatar calendar day, YYYY-MM-DD.
    date: { type: String, required: true },
    // Bank slip / transfer reference.
    reference: { type: String, default: "", trim: true, maxlength: 120 },
    note: { type: String, default: "", maxlength: 500 },
    created_by: { type: mongoose.Schema.Types.ObjectId, ref: "FinanceUser", default: null },
    // Removed entries are kept, struck out, so the trail stays complete.
    is_void: { type: Boolean, default: false },
    voided_by: { type: mongoose.Schema.Types.ObjectId, ref: "FinanceUser", default: null },
    voided_at: { type: Date, default: null },
  },
  { timestamps: true }
);

FinanceCashMovementSchema.index({ is_void: 1, date: -1 });

// The market this row belongs to: the finance portal whose cash box this is.
// Rows from before markets have none and are Qatar's.
FinanceCashMovementSchema.add({ countryCode: { type: String, index: true } });
// Inside a market, every query on this model only sees that market's rows,
// and a new row is given that market.
FinanceCashMovementSchema.plugin(require("./plugins/countryScope"), { stamp: true });

module.exports = mongoose.model("FinanceCashMovement", FinanceCashMovementSchema);
