const mongoose = require("mongoose");

const BusinessSchema = new mongoose.Schema(
  {
    /**
     * The market this row belongs to (see models/Country.js).
     * The default only keeps old code paths working: every new row sets it.
     * Rows from before markets existed have no value and are read as "QA".
     */
    countryCode: { type: String, default: "QA", index: true },
    name: { type: String, required: true, trim: true },
    phone: { type: String, default: "" },
    email: { type: String, default: "" },
    address: { type: String, default: "" },
    cutType: {
      type: String,
      enum: ["revenue", "profit"],
      default: "revenue",
    },
    cutPercent: { type: Number, min: 0, max: 100, default: 0 },
    isActive: { type: Boolean, default: true },
    defaultSource: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Source",
      default: null,
    },
  },
  { timestamps: true }
);

BusinessSchema.index({ name: 1 });
BusinessSchema.index({ isActive: 1 });

// Inside a market, every query on this model only sees that market's rows.
BusinessSchema.plugin(require("./plugins/countryScope"));

module.exports = mongoose.model("Business", BusinessSchema);
