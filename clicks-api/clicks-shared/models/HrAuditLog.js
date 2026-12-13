/**
 * Who looked at or changed what in HR. Every view of a salary, a bank
 * account or a document scan is a row here, as is every change. Rows are
 * only ever added.
 */
const mongoose = require("mongoose");

const HrAuditLogSchema = new mongoose.Schema(
  {
    at: { type: Date, default: Date.now },
    actor: {
      id: { type: String, default: "" },
      name: { type: String, default: "" },
      role: { type: String, default: "" },
      /** hr | finance | admin (an HR login changed from the admin portal) | system */
      kind: { type: String, default: "hr" },
    },
    action: { type: String, required: true },
    employee: { type: mongoose.Schema.Types.ObjectId, ref: "HrEmployee", default: null },
    subject: { type: String, default: "" },
    detail: { type: mongoose.Schema.Types.Mixed, default: null },
    ip: { type: String, default: "" },
  },
  { versionKey: false }
);

HrAuditLogSchema.index({ countryCode: 1, at: -1 });
HrAuditLogSchema.index({ employee: 1, at: -1 });

// The market this row belongs to. Inside a market every query only sees that
// market's rows, and a new row is given that market.
HrAuditLogSchema.add({ countryCode: { type: String, index: true } });
HrAuditLogSchema.plugin(require("./plugins/countryScope"), { stamp: true });

module.exports = mongoose.model("HrAuditLog", HrAuditLogSchema);
