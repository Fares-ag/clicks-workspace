const mongoose = require("mongoose");

const FinanceUserSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    phone: { type: String, default: "", trim: true },
    password: { type: String, required: true, select: false },
    role: {
      type: String,
      enum: ["admin", "operator"],
      default: "operator",
    },
    isActive: { type: Boolean, default: true },
    /** The last time this person signed in (head office's access list). */
    lastLoginAt: { type: Date, default: null },
  },
  { timestamps: true }
);

FinanceUserSchema.index({ phone: 1 });

// The market this row belongs to: the country whose books this person keeps.
// Rows from before markets have none and are Qatar's.
FinanceUserSchema.add({ countryCode: { type: String, index: true } });
// Inside a market, every query on this model only sees that market's rows,
// and a new row is given that market.
FinanceUserSchema.plugin(require("./plugins/countryScope"), { stamp: true });

module.exports = mongoose.model("FinanceUser", FinanceUserSchema);
