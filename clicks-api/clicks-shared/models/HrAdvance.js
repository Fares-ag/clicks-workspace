/**
 * A salary advance an employee asked for.
 *
 * Recording the request prints the salary advance request form (an
 * HrIssuedDocument of type salary_advance, with the same reference number)
 * for the employee to sign. An HR manager then approves or refuses it. An
 * approved advance is paid back through payroll: one deduction (reason 04,
 * advances) starting in `firstMonth`. Payroll takes at most the legal limit
 * for advances each month, or `perMonth` when HR set a smaller amount, and
 * carries the rest into the next month until it is all paid back.
 *
 * How much is paid back is never stored: it is read off the payslips of the
 * months finance approved, so it is always what was really taken off pay.
 */
const mongoose = require("mongoose");

const { ObjectId } = mongoose.Schema.Types;
const ADVANCE_STATUSES = ["requested", "approved", "refused", "cancelled"];

const HrAdvanceSchema = new mongoose.Schema(
  {
    employee: { type: ObjectId, ref: "HrEmployee", required: true, index: true },
    refNo: { type: String, required: true },
    /** The printed request form. */
    form: { type: ObjectId, ref: "HrIssuedDocument", default: null },
    amount: { type: Number, required: true, min: 0.01 },
    /** The date on the form, YYYY-MM-DD. */
    requestedOn: { type: String, required: true },
    recordedBy: { type: String, default: "" },

    status: { type: String, enum: ADVANCE_STATUSES, default: "requested" },
    approvedAmount: { type: Number, default: 0 },
    /** The first month it comes off pay, YYYY-MM. */
    firstMonth: { type: String, default: "" },
    /** The most taken in one month; 0 means as much as the legal limit allows. */
    perMonth: { type: Number, default: 0 },
    /** Approved while another advance was still being paid back (term 4: the company's discretion). */
    exception: { type: Boolean, default: false },
    decisionNote: { type: String, default: "" },
    decidedBy: { type: String, default: "" },
    decidedAt: { type: Date, default: null },

    /** What was still owed when HR closed it some other way: paid back in cash, or written off. */
    settled: {
      amount: { type: Number, default: 0 },
      note: { type: String, default: "" },
      by: { type: String, default: "" },
      at: { type: Date, default: null },
    },
  },
  { timestamps: true }
);

// The market this row belongs to. Inside a market every query only sees that
// market's rows, and a new row is given that market.
HrAdvanceSchema.add({ countryCode: { type: String, index: true } });
HrAdvanceSchema.plugin(require("./plugins/countryScope"), { stamp: true });

module.exports = mongoose.model("HrAdvance", HrAdvanceSchema);
module.exports.ADVANCE_STATUSES = ADVANCE_STATUSES;
