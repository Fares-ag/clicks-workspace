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
    role: { type: String, enum: ["owner", "staff"], default: "staff" },
    isActive: { type: Boolean, default: true },
    /** Raised to sign every device out (password reset, account switched off). */
    tokenVersion: { type: Number, default: 0 },
    lastLoginAt: { type: Date, default: null },
  },
  { timestamps: true }
);

module.exports = mongoose.model("InsurerUser", InsurerUserSchema);
