/**
 * What a person is paid, from a date on. A raise is a new row with a later
 * `effectiveFrom`; old rows are kept, so last year's payslip can always be
 * explained. HR managers and head office only.
 */
const mongoose = require("mongoose");

const HrCompensationSchema = new mongoose.Schema(
  {
    employee: { type: mongoose.Schema.Types.ObjectId, ref: "HrEmployee", required: true, index: true },
    effectiveFrom: { type: Date, required: true },
    basic: { type: Number, required: true, min: 0 },
    allowances: {
      type: [
        new mongoose.Schema(
          { name: { type: String, required: true, trim: true }, amount: { type: Number, required: true, min: 0 } },
          { _id: false }
        ),
      ],
      default: [],
    },
    note: { type: String, default: "" },
    createdBy: { type: String, default: "" },
  },
  { timestamps: true }
);

HrCompensationSchema.index({ employee: 1, effectiveFrom: -1 });

// The market this row belongs to. Inside a market every query only sees that
// market's rows, and a new row is given that market.
HrCompensationSchema.add({ countryCode: { type: String, index: true } });
HrCompensationSchema.plugin(require("./plugins/countryScope"), { stamp: true });

module.exports = mongoose.model("HrCompensation", HrCompensationSchema);
