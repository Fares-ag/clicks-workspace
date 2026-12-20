const mongoose = require("mongoose");

/** A login on the insurance portal: one of an insurer's own staff. */
const InsurerUserSchema = new mongoose.Schema(
  {
    insurer_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Insurer",
      required: true,
      index: true,
    },
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    phone: { type: String, default: "", trim: true },
    password: { type: String, required: true, select: false },
    role: { type: String, enum: ["owner", "staff", "sales", "viewer"], default: "staff" }, // see services/insurerRights.js
    isActive: { type: Boolean, default: true },
    /**
     * A dealership login's showroom (Sales: sees that showroom's cars) or
     * service centre (After-sales: sees the cars towed there). null: all of them.
     */
    branch_id: { type: mongoose.Schema.Types.ObjectId, ref: "DealerBranch", default: null },
    /** Raised to sign every device out (password reset, account switched off). */
    tokenVersion: { type: Number, default: 0 },
    lastLoginAt: { type: Date, default: null },
    /** This login's own alert choices { event: { portal, email, text } }; null follows the account's (services/insurerAlerts.js). */
    alertPrefs: { type: mongoose.Schema.Types.Mixed, default: null },

    // ---- logins, invitations and two-step (controllers/insurerAccountController.js)
    /** Two-step sign-in with an authenticator app (utils/twoStep.js). The keys are sealed. */
    twoStep: {
      secret: { type: String, default: null, select: false },
      pending: { type: String, default: null, select: false },
      enabledAt: { type: Date, default: null },
      lastCounter: { type: Number, default: null, select: false },
    },
    /** Wrong passwords (and wrong two-step codes) in a row; five pause the login. */
    failedLogins: { type: Number, default: 0 },
    /** Until then the login cannot sign in, even with the right password. */
    lockedUntil: { type: Date, default: null },
    /**
     * A one-use link to set the password: a password reset (30 minutes) or an
     * invitation (7 days). Only the token's SHA-256 is kept.
     */
    passwordLink: {
      hash: { type: String, default: null, select: false },
      purpose: { type: String, enum: ["reset", "invite", null], default: null },
      expiresAt: { type: Date, default: null },
    },
    /** Invited by email: cannot sign in until the invitation's link sets a password. */
    invitedAt: { type: Date, default: null },
    invitedBy: { type: String, default: "" },
    /** When the login last set its own password from a link. */
    passwordSetAt: { type: Date, default: null },
  },
  { timestamps: true }
);

InsurerUserSchema.index(
  { "passwordLink.hash": 1 },
  { partialFilterExpression: { "passwordLink.hash": { $type: "string" } } }
);

module.exports = mongoose.model("InsurerUser", InsurerUserSchema);
