/**
 * What happened on an insurer's (or dealership's) account: who signed in,
 * who opened a case, who changed the covered cars, who downloaded a file,
 * who changed the team, and what Sanad's own staff did for the account.
 * Rows are only ever added (services/insurerActivity.js writes them).
 *
 * The account owner reads them on the portal's Activity page; Sanad's staff
 * read them on the admin insurer page.
 */
const mongoose = require("mongoose");

const InsurerAuditLogSchema = new mongoose.Schema(
  {
    insurer_id: { type: mongoose.Schema.Types.ObjectId, ref: "Insurer", required: true },
    actor: {
      /** insurer_user: one of the account's logins; sanad_staff: our office; system: nobody signed in. */
      kind: { type: String, enum: ["insurer_user", "sanad_staff", "system"], default: "system" },
      id: { type: String, default: "" },
      name: { type: String, default: "" },
    },
    /** "sign_in", "case.opened", "cars.imported", "team.role_changed"… (see services/insurerActivity.js) */
    action: { type: String, required: true },
    /** sign_in | security | cases | cars | downloads | team | alerts | account | other */
    group: { type: String, default: "other" },
    /** The sentence shown in the history, written when the row is made. */
    summary: { type: String, default: "" },
    details: { type: mongoose.Schema.Types.Mixed, default: null },
    /** What it was done to: a login, a car, a case, a file. */
    target: {
      kind: { type: String, default: "" },
      id: { type: String, default: "" },
      name: { type: String, default: "" },
    },
    ip: { type: String, default: "" },
    userAgent: { type: String, default: "" },
    createdAt: { type: Date, default: Date.now },
  },
  { versionKey: false }
);

InsurerAuditLogSchema.index({ insurer_id: 1, createdAt: -1 });
InsurerAuditLogSchema.index({ insurer_id: 1, "actor.id": 1, createdAt: -1 });

module.exports = mongoose.model("InsurerAuditLog", InsurerAuditLogSchema);
