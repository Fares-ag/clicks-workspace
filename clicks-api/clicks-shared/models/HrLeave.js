/**
 * A leave request. Days are whole calendar days, written as YYYY-MM-DD in
 * the country's own calendar, so a request never moves a day with the clock.
 *
 * requested -> manager_approved -> approved, or refused / cancelled.
 * Sick leave is split into fully paid, half paid and unpaid days when it is
 * approved (the country's rule at that time), and the split is kept.
 */
const mongoose = require("mongoose");

const LEAVE_TYPES = ["annual", "sick", "emergency", "unpaid"];
const LEAVE_STATUSES = ["requested", "manager_approved", "approved", "refused", "cancelled"];
const DAY = /^\d{4}-\d{2}-\d{2}$/;

const HrLeaveSchema = new mongoose.Schema(
  {
    employee: { type: mongoose.Schema.Types.ObjectId, ref: "HrEmployee", required: true, index: true },
    type: { type: String, enum: LEAVE_TYPES, required: true },
    from: { type: String, required: true, match: DAY },
    to: { type: String, required: true, match: DAY },
    days: { type: Number, required: true, min: 1 },
    reason: { type: String, default: "" },
    status: { type: String, enum: LEAVE_STATUSES, default: "requested" },
    /** Set at approval: how the days are paid, in the order they fall. */
    paidDays: { type: Number, default: 0 },
    halfPaidDays: { type: Number, default: 0 },
    unpaidDays: { type: Number, default: 0 },
    enteredBy: { type: String, default: "" },
    decisions: {
      type: [
        new mongoose.Schema(
          { step: String, by: String, at: { type: Date, default: Date.now }, note: { type: String, default: "" } },
          { _id: false }
        ),
      ],
      default: [],
    },
  },
  { timestamps: true }
);

HrLeaveSchema.index({ countryCode: 1, from: 1, to: 1 });
HrLeaveSchema.index({ employee: 1, status: 1, from: 1 });

// The market this row belongs to. Inside a market every query only sees that
// market's rows, and a new row is given that market.
HrLeaveSchema.add({ countryCode: { type: String, index: true } });
HrLeaveSchema.plugin(require("./plugins/countryScope"), { stamp: true });

module.exports = mongoose.model("HrLeave", HrLeaveSchema);
module.exports.LEAVE_TYPES = LEAVE_TYPES;
module.exports.LEAVE_STATUSES = LEAVE_STATUSES;
