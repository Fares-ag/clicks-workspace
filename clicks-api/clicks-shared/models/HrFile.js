/**
 * A scan or photo kept for HR: a QID, a passport, a signed contract.
 *
 * The bytes live in the database, not in public storage: there is no link to
 * a file, only GET /api/hr/files/:id, which checks the HR sign-in and writes
 * the view to the audit log. `data` is never read by default.
 */
const mongoose = require("mongoose");

const { ObjectId } = mongoose.Schema.Types;

const HrFileSchema = new mongoose.Schema(
  {
    employee: { type: ObjectId, ref: "HrEmployee", default: null, index: true },
    applicant: { type: ObjectId, ref: "HrApplicant", default: null, index: true },
    filename: { type: String, default: "file" },
    mime: { type: String, required: true },
    size: { type: Number, required: true },
    data: { type: Buffer, required: true, select: false },
    uploadedBy: { type: String, default: "" },
  },
  { timestamps: true }
);

// The market this row belongs to. Inside a market every query only sees that
// market's rows, and a new row is given that market.
HrFileSchema.add({ countryCode: { type: String, index: true } });
HrFileSchema.plugin(require("./plugins/countryScope"), { stamp: true });

module.exports = mongoose.model("HrFile", HrFileSchema);
