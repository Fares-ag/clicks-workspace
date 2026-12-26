const mongoose = require("mongoose");

/** A technician's batteries of one size, counted by finance on one day. */
const VanBatteryCountSchema = new mongoose.Schema(
  {
    technician_id: { type: mongoose.Schema.Types.ObjectId, ref: "Technician", required: true },
    size: { type: String, required: true, maxlength: 40 },
    expected: { type: Number, required: true },
    counted: { type: Number, required: true },
    by: { type: String, default: "" },
  },
  { timestamps: true }
);
VanBatteryCountSchema.index({ technician_id: 1, size: 1, createdAt: -1 });
VanBatteryCountSchema.add({ countryCode: { type: String, index: true } });
VanBatteryCountSchema.plugin(require("./plugins/countryScope"), { stamp: true });

module.exports = mongoose.model("VanBatteryCount", VanBatteryCountSchema);
