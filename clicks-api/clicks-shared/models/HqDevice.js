const mongoose = require("mongoose");

/**
 * A phone running QTree HQ, the head office app, and what its owner wants
 * pushed to it. One row per push token: a token that is registered again by
 * someone else moves to them. Head office belongs to no country, so this
 * carries no country scope.
 */
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

const HqDeviceSchema = new mongoose.Schema(
  {
    admin: { type: mongoose.Schema.Types.ObjectId, ref: "Admin", required: true, index: true },
    /** The Firebase Cloud Messaging token. */
    token: { type: String, required: true, unique: true, trim: true, maxlength: 4096 },
    platform: { type: String, enum: ["android", "ios"], required: true },
    model: { type: String, default: "", trim: true, maxlength: 80 },
    appVersion: { type: String, default: "", trim: true, maxlength: 40 },
    prefs: {
      urgent: { type: Boolean, default: true },
      warnings: { type: Boolean, default: true },
      summary: { type: Boolean, default: true },
      /** Quiet hours by Qatar's clock. Equal times mean no quiet hours. */
      quietFrom: { type: String, default: "23:00", match: HHMM },
      quietTo: { type: String, default: "07:00", match: HHMM },
      /** An urgent alert still rings during quiet hours. */
      urgentInQuiet: { type: Boolean, default: true },
    },
    lastSeenAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

HqDeviceSchema.statics.HHMM = HHMM;

module.exports = mongoose.model("HqDevice", HqDeviceSchema);
