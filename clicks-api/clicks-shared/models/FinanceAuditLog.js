const mongoose = require("mongoose");

const FinanceAuditLogSchema = new mongoose.Schema({
  job_id: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Job",
    required: true,
    index: true,
  },
  action: {
    type: String,
    // "job_id_change": finance corrected the Job ID; notes say from what to what.
    enum: ["update", "audit", "reopen", "reaudit", "flag_issue", "clear_issue", "job_id_change"],
    required: true,
  },
  finance_revenue: { type: Number, default: null },
  finance_cost_total: { type: Number, default: null },
  finance_net_profit: { type: Number, default: null },
  finance_user_id: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "FinanceUser",
    required: true,
  },
  notes: { type: String, maxlength: 2000 },
  // Mandatory on action "reaudit"; blank on every other action.
  reason: { type: String, default: "", maxlength: 1000 },
  // Charged total (customer price) before/after this action. Null when the
  // price was not changed. job_price_* is Job.price; repair_price_changes
  // lists each technician line whose charged amount moved.
  price_before: { type: Number, default: null },
  price_after: { type: Number, default: null },
  job_price_before: { type: Number, default: null },
  job_price_after: { type: Number, default: null },
  repair_price_changes: {
    type: [
      {
        _id: false,
        id: { type: String, default: "" },
        name: { type: String, default: "" },
        from: { type: Number, default: null },
        to: { type: Number, default: null },
      },
    ],
    default: undefined,
  },
  // How the customer paid, when finance corrected the technician's method.
  payment_method_before: { type: String, default: null },
  payment_method_after: { type: String, default: null },
  // Auditor-raised issue on the job (flag / clear).
  issue_type: { type: String, default: null },
  issue_note: { type: String, default: null, maxlength: 500 },
  issue_id: { type: String, default: null },
  at: { type: Date, default: Date.now },
});

FinanceAuditLogSchema.index({ job_id: 1, at: -1 });

// The market this row belongs to: the finance portal that did this.
// Rows from before markets have none and are Qatar's.
FinanceAuditLogSchema.add({ countryCode: { type: String, index: true } });
// Inside a market, every query on this model only sees that market's rows,
// and a new row is given that market.
FinanceAuditLogSchema.plugin(require("./plugins/countryScope"), { stamp: true });

module.exports = mongoose.model("FinanceAuditLog", FinanceAuditLogSchema);
