/**
 * A letter HR issued: a salary certificate, an employment certificate, an
 * end-of-service statement, a no-objection letter, or a salary advance
 * request form for the employee to sign (made with its HrAdvance). Everything
 * printed on it is copied into `data` the moment it is issued, with its
 * reference number, so the same letter can be printed again later and
 * checked against the number on it.
 */
const mongoose = require("mongoose");

const ISSUED_TYPES = ["salary_certificate", "employment_certificate", "end_of_service", "no_objection", "salary_advance"];

const HrIssuedDocumentSchema = new mongoose.Schema(
  {
    refNo: { type: String, required: true },
    type: { type: String, enum: ISSUED_TYPES, required: true },
    employee: { type: mongoose.Schema.Types.ObjectId, ref: "HrEmployee", required: true, index: true },
    data: { type: mongoose.Schema.Types.Mixed, default: {} },
    issuedBy: { type: String, default: "" },
    issuedAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

HrIssuedDocumentSchema.index({ countryCode: 1, refNo: 1 }, { unique: true });

// The market this row belongs to. Inside a market every query only sees that
// market's rows, and a new row is given that market.
HrIssuedDocumentSchema.add({ countryCode: { type: String, index: true } });
HrIssuedDocumentSchema.plugin(require("./plugins/countryScope"), { stamp: true });

module.exports = mongoose.model("HrIssuedDocument", HrIssuedDocumentSchema);
module.exports.ISSUED_TYPES = ISSUED_TYPES;
