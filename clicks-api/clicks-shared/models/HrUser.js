/**
 * A person who signs in to the HR portal (hr.clicks.qa). HR has its own
 * logins, as the finance portal does: an admin or finance login never opens
 * staff files.
 *
 *  - manager: one country; salaries, leave approval, payroll.
 *  - officer: one country; staff files, documents, hiring, leave. No salaries.
 *  - head_office: every country, reading only, and the payroll sign-off.
 */
const mongoose = require("mongoose");

const HR_ROLES = ["manager", "officer", "head_office"];

const HrUserSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    password: { type: String, required: true, select: false },
    role: { type: String, enum: HR_ROLES, default: "officer" },
    isActive: { type: Boolean, default: true },
    lastLoginAt: { type: Date, default: null },
    /** Carried in every sign-in. A password reset raises it and ends them all. */
    sessionVersion: { type: Number, default: 0 },
    /** Two-step sign-in with an authenticator app (utils/twoStep.js). */
    twoStep: {
      secret: { type: String, default: null, select: false },
      pending: { type: String, default: null, select: false },
      enabledAt: { type: Date, default: null },
      lastCounter: { type: Number, default: null, select: false },
    },
  },
  { timestamps: true }
);

// The market this row belongs to. Inside a market every query only sees that
// market's rows, and a new row is given that market.
HrUserSchema.add({ countryCode: { type: String, index: true } });
HrUserSchema.plugin(require("./plugins/countryScope"), { stamp: true });

module.exports = mongoose.model("HrUser", HrUserSchema);
module.exports.HR_ROLES = HR_ROLES;
