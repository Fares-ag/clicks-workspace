/**
 * What was read off a scan, kept for a day between reading it and saving the
 * document. Saving with its token puts the reading on the document, but only
 * when the scan saved is the scan read: the same uploaded files (by their
 * SHA-256), or, with nothing uploaded, the same files already on file.
 * Gone after a day, or once used.
 */
const mongoose = require("mongoose");

const { ObjectId } = mongoose.Schema.Types;

const HrReadingSchema = new mongoose.Schema({
  token: { type: String, required: true },
  employee: { type: ObjectId, ref: "HrEmployee", default: null },
  /** With nothing uploaded: the document whose stored scans were read, and those files. */
  document: { type: ObjectId, ref: "HrDocument", default: null },
  stored: { type: [ObjectId], default: [] },
  /** SHA-256 of each uploaded file read, front first. */
  hashes: { type: [String], default: [] },
  reading: { type: mongoose.Schema.Types.Mixed, default: {} },
  by: { type: String, default: "" },
  createdAt: { type: Date, default: Date.now },
});

HrReadingSchema.index({ token: 1 }, { unique: true });
HrReadingSchema.index({ createdAt: 1 }, { expireAfterSeconds: 24 * 60 * 60 });

// The market this row belongs to. Inside a market every query only sees that
// market's rows, and a new row is given that market.
HrReadingSchema.add({ countryCode: { type: String, index: true } });
HrReadingSchema.plugin(require("./plugins/countryScope"), { stamp: true });

module.exports = mongoose.model("HrReading", HrReadingSchema);
