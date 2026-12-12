const mongoose = require("mongoose");

const AdminAuditLogSchema = new mongoose.Schema({
  /** The market this row belongs to (see models/Country.js). Rows from
   *  before markets have no value and are read as "QA". */
  countryCode: { type: String, default: "QA", index: true },
  admin_id: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Admin",
    required: true,
    index: true,
  },
  admin_role: { type: String, default: "" },
  action: { type: String, required: true, index: true },
  entity_type: { type: String, required: true },
  entity_id: {
    type: mongoose.Schema.Types.ObjectId,
    required: true,
    index: true,
  },
  changes: { type: mongoose.Schema.Types.Mixed, default: null },
  ip: { type: String, default: "" },
  /** Which app did it, when not the website: "qtree-hq" (head office phone app). */
  source: { type: String, default: undefined },
  /** The browser or app that sent it (from 12 Dec 2026), so the website and
   *  the phone apps can be told apart in Dispatcher Logs. */
  user_agent: { type: String, default: undefined },
  at: { type: Date, default: Date.now, index: true },
});

AdminAuditLogSchema.index({ entity_id: 1, at: -1 });
AdminAuditLogSchema.index({ admin_id: 1, at: -1 });
AdminAuditLogSchema.index({ at: -1 });

// Inside a market, every query on this model only sees that market's rows.
AdminAuditLogSchema.plugin(require("./plugins/countryScope"));

module.exports = mongoose.model("AdminAuditLog", AdminAuditLogSchema);
