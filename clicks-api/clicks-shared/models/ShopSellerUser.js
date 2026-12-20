const mongoose = require("mongoose");

/**
 * A login on the Sanad Parts seller centre: one of a seller's own staff.
 * Made by Sanad in the admin portal (controllers/shopSellerController.js).
 */
const ShopSellerUserSchema = new mongoose.Schema(
  {
    seller_id: { type: mongoose.Schema.Types.ObjectId, ref: "ShopSeller", required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    phone: { type: String, default: "", trim: true },
    password: { type: String, required: true, select: false },
    /** owner: everything, including prices and statements; staff: orders and stock. */
    role: { type: String, enum: ["owner", "staff"], default: "staff" },
    isActive: { type: Boolean, default: true },
    /** Raised to sign every device out (password reset, account switched off). */
    tokenVersion: { type: Number, default: 0 },
    lastLoginAt: { type: Date, default: null },
    failedLogins: { type: Number, default: 0 },
    lockedUntil: { type: Date, default: null },
  },
  { timestamps: true }
);

module.exports = mongoose.model("ShopSellerUser", ShopSellerUserSchema);
