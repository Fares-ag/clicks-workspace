/**
 * A pin that was refused because it is outside every zone.
 *
 * This is demand the business turned away, and it shows head office where to
 * draw next. Only the place, the kind of request and the nearest market are
 * kept: no customer, no phone, nothing that says who asked.
 */
const mongoose = require("mongoose");

const CoverageMissSchema = new mongoose.Schema(
  {
    /** The nearest market, when one is reasonably near; null otherwise. */
    countryCode: { type: String, default: null, index: true },
    kind: { type: String, enum: ["sos", "services"], default: "sos" },
    location: {
      type: { type: String, enum: ["Point"], default: "Point" },
      coordinates: { type: [Number], required: true }, // [lng, lat]
    },
    at: { type: Date, default: Date.now, index: true },
  },
  { timestamps: false }
);

module.exports = mongoose.model("CoverageMiss", CoverageMissSchema);
