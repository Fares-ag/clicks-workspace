/**
 * One person's pay for one month, as worked out by a payroll run.
 *
 * Everything the printed payslip shows is copied here (name, title, bank,
 * every line), so a payslip from a locked month reads the same years later,
 * whatever has changed on the staff file since.
 */
const mongoose = require("mongoose");

const { ObjectId, Mixed } = mongoose.Schema.Types;

const LineSchema = new mongoose.Schema(
  {
    code: { type: String, required: true },
    label: { type: String, required: true },
    labelAr: { type: String, default: "" },
    amount: { type: Number, required: true },
    reasonCode: { type: String, default: "" },
    note: { type: String, default: "" },
    /** The salary advance a deduction pays back. */
    advance: { type: ObjectId, ref: "HrAdvance", default: undefined },
  },
  { _id: false }
);

const HrPayslipSchema = new mongoose.Schema(
  {
    run: { type: ObjectId, ref: "HrPayrollRun", required: true, index: true },
    month: { type: String, required: true },
    employee: { type: ObjectId, ref: "HrEmployee", required: true, index: true },
    snapshot: { type: Mixed, default: {} },
    earnings: { type: [LineSchema], default: [] },
    deductions: { type: [LineSchema], default: [] },
    totalEarnings: { type: Number, default: 0 },
    totalDeductions: { type: Number, default: 0 },
    net: { type: Number, default: 0 },
    /** Days in the month, days employed, unpaid and half-paid days. */
    days: { type: Mixed, default: {} },
    /** The audited jobs the commission line was worked out from. */
    commission: {
      percent: { type: Number, default: 0 },
      profit: { type: Number, default: 0 },
      jobs: { type: [ObjectId], default: [] },
    },
    /** Deductions the limits pushed into next month. */
    carried: { type: [Mixed], default: [] },
    warnings: { type: [String], default: [] },
    /** A leaver's end of service and unused leave, as worked out. */
    leaving: { type: Mixed, default: null },
  },
  { timestamps: true }
);

HrPayslipSchema.index({ run: 1, employee: 1 }, { unique: true });
HrPayslipSchema.index({ employee: 1, month: -1 });

// The market this row belongs to. Inside a market every query only sees that
// market's rows, and a new row is given that market.
HrPayslipSchema.add({ countryCode: { type: String, index: true } });
HrPayslipSchema.plugin(require("./plugins/countryScope"), { stamp: true });

module.exports = mongoose.model("HrPayslip", HrPayslipSchema);
