const mongoose = require("mongoose");

/**
 * Batteries of one size bought at one price, in one technician's van. `left`
 * is what should still be there: finance checks it against a count.
 */
const { ObjectId } = mongoose.Schema.Types;

const VanBatteryLotSchema = new mongoose.Schema(
  {
    technician_id: { type: ObjectId, ref: "Technician", required: true },
    size: { type: String, required: true, trim: true, maxlength: 40 },
    quantity: { type: Number, required: true, min: 1 },
    left: { type: Number, required: true, min: 0 },
    unit_cost: { type: Number, required: true, min: 0 },
    /** Null for the first count, and for batteries finance added by hand. */
    van_receipt_id: { type: ObjectId, ref: "VanReceipt", default: null },
    shop: { type: String, default: "", maxlength: 120 },
    receipt_no: { type: String, default: "", maxlength: 60 },
    bought_on: { type: String, default: "" },
    note: { type: String, default: "", maxlength: 300 },
    added_by: { type: String, default: "" },
    uses: {
      type: [
        new mongoose.Schema(
          { job_id: ObjectId, job_reference: String, at: Date, by: String },
          { _id: false }
        ),
      ],
      default: [],
    },
  },
  { timestamps: true }
);

VanBatteryLotSchema.index({ technician_id: 1, size: 1, createdAt: 1 });
VanBatteryLotSchema.index(
  { van_receipt_id: 1, size: 1, unit_cost: 1 },
  { unique: true, partialFilterExpression: { van_receipt_id: { $type: "objectId" } } }
);

VanBatteryLotSchema.add({ countryCode: { type: String, index: true } });
VanBatteryLotSchema.plugin(require("./plugins/countryScope"), { stamp: true });

module.exports = mongoose.model("VanBatteryLot", VanBatteryLotSchema);
