const mongoose = require("mongoose");

/**
 * Sanad Parts: the six-digit code a store customer is texted to sign in with
 * a phone number instead of a password (19 Dec 2026).
 *
 * Kept apart from OTPVerification on purpose: a code sent by the store must
 * never sign anyone into the Sanad RSA app, and the app's codes must never
 * open the store. Only a hash of the code is stored; a row dies after ten
 * minutes or five wrong guesses (controllers/storeController.js).
 */
const ShopSignInCodeSchema = new mongoose.Schema(
  {
    /** +97455123456 */
    phone: { type: String, required: true, index: true },
    codeHash: { type: String, required: true },
    attempts: { type: Number, default: 0 },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true, versionKey: false }
);

ShopSignInCodeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.models.ShopSignInCode || mongoose.model("ShopSignInCode", ShopSignInCodeSchema);
