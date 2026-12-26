const mongoose = require("mongoose");

/**
 * One upload of an insurer's covered-car list (services/insurerCover.js
 * importVehicles): when, by whom, and what it changed. The portal's Covered
 * cars page lists them, newest first, so the insurer can see that each
 * day's file went in.
 */
const CoverUploadSchema = new mongoose.Schema(
  {
    countryCode: { type: String, default: "QA", index: true },
    insurer_id: { type: mongoose.Schema.Types.ObjectId, ref: "Insurer", required: true },
    /** "portal" (the insurer's staff), "office" (Sanad's staff) or "api" (their system). */
    via: { type: String, enum: ["portal", "office", "api"], default: "portal" },
    by_name: { type: String, default: "", maxlength: 120 },
    fileName: { type: String, default: "", maxlength: 200 },
    rows: { type: Number, default: 0 },
    added: { type: Number, default: 0 },
    updated: { type: Number, default: 0 },
    rejected: { type: Number, default: 0 },
    /** The first rejected rows, for the page (row number, plate, reason). */
    rejectedRows: {
      type: [
        new mongoose.Schema(
          { row: Number, plate: { type: String, maxlength: 40 }, reason: { type: String, maxlength: 200 } },
          { _id: false }
        ),
      ],
      default: [],
    },
  },
  { timestamps: true }
);

CoverUploadSchema.index({ insurer_id: 1, createdAt: -1 });

CoverUploadSchema.plugin(require("./plugins/countryScope"));

module.exports = mongoose.model("CoverUpload", CoverUploadSchema);
