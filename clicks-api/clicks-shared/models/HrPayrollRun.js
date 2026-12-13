/**
 * One month's payroll for one country.
 *
 * draft -> review (HR sent it to finance) -> approved (finance approved it:
 * locked for good). Finance can send a run in review back to draft with a
 * note. A locked month is never changed: a correction is an item in the
 * next month.
 */
const mongoose = require("mongoose");

const RUN_STATUSES = ["draft", "review", "approved"];

const HrPayrollRunSchema = new mongoose.Schema(
  {
    month: { type: String, required: true, match: /^\d{4}-\d{2}$/ },
    status: { type: String, enum: RUN_STATUSES, default: "draft" },
    currency: { type: String, default: "QAR" },
    totals: {
      people: { type: Number, default: 0 },
      earnings: { type: Number, default: 0 },
      deductions: { type: Number, default: 0 },
      net: { type: Number, default: 0 },
    },
    /** What HR should look at before sending: missing pay, missing bank. */
    warnings: { type: [mongoose.Schema.Types.Mixed], default: [] },
    calculatedAt: { type: Date, default: null },
    lockedAt: { type: Date, default: null },
    paidAt: { type: Date, default: null },
    history: {
      type: [
        new mongoose.Schema(
          { action: String, by: String, at: { type: Date, default: Date.now }, note: { type: String, default: "" } },
          { _id: false }
        ),
      ],
      default: [],
    },
  },
  { timestamps: true }
);

HrPayrollRunSchema.index({ countryCode: 1, month: 1 }, { unique: true });

// The market this row belongs to. Inside a market every query only sees that
// market's rows, and a new row is given that market.
HrPayrollRunSchema.add({ countryCode: { type: String, index: true } });
HrPayrollRunSchema.plugin(require("./plugins/countryScope"), { stamp: true });

module.exports = mongoose.model("HrPayrollRun", HrPayrollRunSchema);
module.exports.RUN_STATUSES = RUN_STATUSES;
