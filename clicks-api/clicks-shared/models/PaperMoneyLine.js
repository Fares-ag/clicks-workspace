const mongoose = require("mongoose");

/**
 * What a counted receipt puts into the technician's settlement: money they
 * paid from customers' cash, or from their own pocket. One per receipt, ever.
 * `settlement_id` null means it waits for the next settlement created.
 */
const { ObjectId } = mongoose.Schema.Types;

const PaperMoneyLineSchema = new mongoose.Schema(
  {
    technician_id: { type: ObjectId, ref: "Technician", required: true },
    /** The receipt inside a job's papers, or the van receipt. */
    receipt_id: { type: ObjectId, required: true },
    source: { type: String, enum: ["job", "van"], required: true },
    job_id: { type: ObjectId, ref: "Job", default: null },
    type: { type: String, enum: ["battery_restock_cash", "petrol", "work_expense_cash"], required: true },
    amount: { type: Number, required: true, min: 0 },
    date: { type: String, default: "" },
    note: { type: String, default: "", maxlength: 500 },
    own_money: { type: Boolean, default: false },
    settlement_id: { type: ObjectId, ref: "TechnicianSettlement", default: null },
  },
  { timestamps: true }
);

PaperMoneyLineSchema.index({ receipt_id: 1 }, { unique: true });
PaperMoneyLineSchema.index({ technician_id: 1, settlement_id: 1 });

PaperMoneyLineSchema.add({ countryCode: { type: String, index: true } });
PaperMoneyLineSchema.plugin(require("./plugins/countryScope"), { stamp: true });

module.exports = mongoose.model("PaperMoneyLine", PaperMoneyLineSchema);
