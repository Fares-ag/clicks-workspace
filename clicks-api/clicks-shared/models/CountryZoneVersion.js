/**
 * Every shape a zone has been published with, oldest to newest.
 *
 * Publishing is the only thing that changes where customers can book, so
 * each publish is kept: "undo" is publishing an earlier version again. The
 * last twenty per zone are kept (see services/countryZones.js).
 */
const mongoose = require("mongoose");

const CountryZoneVersionSchema = new mongoose.Schema(
  {
    countryCode: { type: String, required: true, uppercase: true, trim: true },
    zoneId: { type: String, required: true, trim: true, lowercase: true },
    /** 1, 2, 3... per zone. */
    version: { type: Number, required: true, min: 1 },
    name: { type: String, default: "", trim: true },
    /** GeoJSON Polygon or MultiPolygon, exactly as it was published. */
    shape: { type: mongoose.Schema.Types.Mixed, required: true },
    publishedAt: { type: Date, default: Date.now },
    publishedBy: { type: mongoose.Schema.Types.ObjectId, ref: "Admin", default: null },
  },
  { timestamps: false }
);

CountryZoneVersionSchema.index({ countryCode: 1, zoneId: 1, version: -1 }, { unique: true });

module.exports = mongoose.model("CountryZoneVersion", CountryZoneVersionSchema);
