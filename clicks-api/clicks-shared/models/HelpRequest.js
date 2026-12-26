const mongoose = require("mongoose");

/**
 * One request sent from a car's QR sticker (services/carStickers.js). The
 * phone that sent it keeps a secret and reads only its own request with it;
 * the secret is stored here as its sha256. Rows go after 30 days: the lead
 * and the job keep the case.
 */
const HelpRequestSchema = new mongoose.Schema(
  {
    vehicle_id: { type: mongoose.Schema.Types.ObjectId, ref: "CoveredVehicle", required: true },
    insurer_id: { type: mongoose.Schema.Types.ObjectId, ref: "Insurer", required: true },
    lead_id: { type: mongoose.Schema.Types.ObjectId, ref: "Lead", required: true },
    secretHash: { type: String, required: true, unique: true },
    created_at: { type: Date, default: Date.now },
  },
  { versionKey: false }
);

HelpRequestSchema.index({ vehicle_id: 1, created_at: -1 });
HelpRequestSchema.index({ created_at: 1 }, { expireAfterSeconds: 30 * 24 * 60 * 60 });

module.exports = mongoose.model("HelpRequest", HelpRequestSchema);
