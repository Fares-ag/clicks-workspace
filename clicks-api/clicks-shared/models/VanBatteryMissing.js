const mongoose = require("mongoose");

/**
 * Batteries that should have been in a van and were not. The technician pays
 * for them out of the next money request (owner, Dec 2026), unless finance
 * finds them or decides not to charge, and says why.
 *
 *   open → charged → deducted (the money request it came off)
 *        → found | not_charged
 */
const { ObjectId } = mongoose.Schema.Types;

const VanBatteryMissingSchema = new mongoose.Schema(
  {
    technician_id: { type: ObjectId, ref: "Technician", required: true },
    size: { type: String, required: true, maxlength: 40 },
    quantity: { type: Number, required: true, min: 1 },
    lots: {
      type: [new mongoose.Schema({ lot_id: ObjectId, quantity: Number, unit_cost: Number, receipt_no: String }, { _id: false })],
      default: [],
    },
    value: { type: Number, required: true, min: 0 },
    status: { type: String, enum: ["open", "charged", "deducted", "found", "not_charged"], default: "open" },
    reason: { type: String, default: "", maxlength: 300 },
    found_by: { type: String, default: "" },
    decided_by: { type: String, default: "" },
    decided_at: { type: Date, default: null },
    money_request_id: { type: ObjectId, ref: "MoneyRequest", default: null },
    deducted_at: { type: Date, default: null },
  },
  { timestamps: true }
);

VanBatteryMissingSchema.index({ technician_id: 1, status: 1 });
VanBatteryMissingSchema.add({ countryCode: { type: String, index: true } });
VanBatteryMissingSchema.plugin(require("./plugins/countryScope"), { stamp: true });

module.exports = mongoose.model("VanBatteryMissing", VanBatteryMissingSchema);
