/**
 * A document on a staff file, with its expiry.
 *
 * For a technician, the work permit and driving licence expiry dates are the
 * ones on the Technician account (what the admin portal and the app use):
 * HR reads them from there and writes changes back, so the two never differ.
 * A van's Istimara is not here at all: it is read from Vehicles.
 */
const mongoose = require("mongoose");

const { ObjectId } = mongoose.Schema.Types;
const DOCUMENT_TYPES = [
  "qid",
  "passport",
  "work_permit",
  "driving_licence",
  // Not everyone holds a residence ID: some work on a visa, and outside Qatar
  // the residence card and the national ID have other names.
  "business_visa",
  "work_visa",
  "visit_visa",
  "residence_permit",
  "national_id",
  "health_card",
  "contract",
  "medical",
  "certificate",
  "other",
];
/** Kinds a person can hold any number of. Every other kind is kept once: adding it again replaces it. */
const MANY_TYPES = ["certificate", "other"];

const HrDocumentSchema = new mongoose.Schema(
  {
    employee: { type: ObjectId, ref: "HrEmployee", required: true, index: true },
    type: { type: String, enum: DOCUMENT_TYPES, required: true },
    title: { type: String, default: "", trim: true },
    number: { type: String, default: "", trim: true },
    issuedAt: { type: Date, default: null },
    expiresAt: { type: Date, default: null },
    front: { type: ObjectId, ref: "HrFile", default: null },
    back: { type: ObjectId, ref: "HrFile", default: null },
    /** The front scan is one picture or page showing both faces (a card copied front above back). */
    bothSides: { type: Boolean, default: false },
    note: { type: String, default: "" },
    /**
     * What was read off this document's scan, when HR read it and saved it:
     * the reading as the reader gave it (a contract's pay included, answered
     * only to those who see pay). Cleared when the scan is replaced without
     * being read again, so it always describes the scan on file. The staff
     * file is checked against it.
     */
    read: {
      type: new mongoose.Schema(
        {
          at: { type: Date, required: true },
          by: { type: String, default: "" },
          fields: { type: mongoose.Schema.Types.Mixed, default: {} },
        },
        { _id: false }
      ),
      default: null,
    },
    /** HR lets the person keep working past the expiry until this day. */
    override: {
      until: { type: Date, default: null },
      reason: { type: String, default: "" },
      by: { type: String, default: "" },
      at: { type: Date, default: null },
    },
  },
  { timestamps: true }
);

HrDocumentSchema.index({ countryCode: 1, expiresAt: 1 });

// The market this row belongs to. Inside a market every query only sees that
// market's rows, and a new row is given that market.
HrDocumentSchema.add({ countryCode: { type: String, index: true } });
HrDocumentSchema.plugin(require("./plugins/countryScope"), { stamp: true });

module.exports = mongoose.model("HrDocument", HrDocumentSchema);
module.exports.DOCUMENT_TYPES = DOCUMENT_TYPES;
module.exports.MANY_TYPES = MANY_TYPES;
