const mongoose = require("mongoose");

/**
 * One photo of a paper: a job card, an invoice, a card slip, a receipt.
 *
 * The bytes are in the private photo storage (services/photoStorage.js) under
 * `storage_key`, or in `data` when there is no storage or it could not be
 * reached. There is no public link, only endpoints that check who is asking.
 * `data` is never read by default. The phone makes `client_id` before it sends the photo, so a photo
 * sent twice on a bad connection is one row, and a submission can name its
 * photos before they have arrived anywhere.
 */
const PAPER_PHOTO_KINDS = [
  "job_card",
  "invoice",
  "card_slip",
  "fawran_shot",
  "receipt",
  "van_receipt",
  "office_scan",
];

const PaperPhotoSchema = new mongoose.Schema(
  {
    client_id: { type: String, required: true, maxlength: 64 },
    technician_id: { type: mongoose.Schema.Types.ObjectId, ref: "Technician", required: true },
    job_id: { type: mongoose.Schema.Types.ObjectId, ref: "Job", default: null },
    kind: { type: String, enum: PAPER_PHOTO_KINDS, required: true },
    mime: { type: String, required: true },
    size: { type: Number, required: true },
    /** The same file used twice has the same hash. */
    sha256: { type: String, required: true },
    storage_key: { type: String, default: "" },
    data: {
      type: Buffer,
      select: false,
      required() {
        return !this.storage_key;
      },
    },
  },
  { timestamps: true }
);

PaperPhotoSchema.index({ technician_id: 1, client_id: 1 }, { unique: true });
PaperPhotoSchema.index({ sha256: 1 });

PaperPhotoSchema.add({ countryCode: { type: String, index: true } });
PaperPhotoSchema.plugin(require("./plugins/countryScope"), { stamp: true });

module.exports = mongoose.model("PaperPhoto", PaperPhotoSchema);
module.exports.PAPER_PHOTO_KINDS = PAPER_PHOTO_KINDS;
