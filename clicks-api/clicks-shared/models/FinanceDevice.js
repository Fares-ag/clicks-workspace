const mongoose = require("mongoose");

/**
 * A phone running Sanad Finance, the finance team's phone app, and which
 * alerts its owner wants. One row per push token: a token that is registered
 * again by someone else moves to them.
 *
 * The market is the finance user's, written when the phone registers, so a
 * request in one country never alerts another country's finance team. It is
 * kept explicitly rather than through the countryScope plugin: a phone moves
 * by its token, whatever market the lookup runs in.
 */
const FinanceDeviceSchema = new mongoose.Schema(
  {
    financeUser: { type: mongoose.Schema.Types.ObjectId, ref: "FinanceUser", required: true, index: true },
    /** The Firebase Cloud Messaging token. */
    token: { type: String, required: true, unique: true, trim: true, maxlength: 4096 },
    platform: { type: String, enum: ["android", "ios"], required: true },
    model: { type: String, default: "", trim: true, maxlength: 80 },
    appVersion: { type: String, default: "", trim: true, maxlength: 40 },
    /** The app's language: the alerts are written in it. */
    language: { type: String, enum: ["en", "ar"], default: "en" },
    countryCode: { type: String, default: "QA", index: true },
    prefs: {
      /** A technician asked for money. */
      moneyRequests: { type: Boolean, default: true },
      /** A package was sold for Fawran and finance has to see the money arrive. */
      packageSales: { type: Boolean, default: true },
      /** A refund was asked for (finance admins only: they approve them). */
      refunds: { type: Boolean, default: true },
    },
    lastSeenAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

module.exports = mongoose.model("FinanceDevice", FinanceDeviceSchema);
