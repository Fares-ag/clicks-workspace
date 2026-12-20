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
    /**
     * Carried in every finance sign-in (website and phone app). Resetting the
     * password raises it, which ends every sign-in made before.
     */
    sessionVersion: { type: Number, default: 0 },
    /**
     * Every country this login works in, with its role there
     * (services/staffAccess.js). The first entry is its home: `countryCode`
     * and `role` above always equal it. Rows from before have no list and
     * work in their own country with their own role. Head office sets the
     * list; every entry is admin or operator.
     */
    access: {
      type: [
        {
          _id: false,
          countryCode: { type: String, required: true },
          role: { type: String, enum: ["admin", "operator"], required: true },
        },
      ],
      default: undefined,
    },
  },
  { timestamps: true }
);

FinanceUserSchema.index({ phone: 1 });

// The market this row belongs to: the country whose books this person keeps.
// Rows from before markets have none and are Qatar's.
FinanceUserSchema.add({ countryCode: { type: String, index: true } });
// Inside a market, every query on this model only sees that market's rows,
// and a new row is given that market.
// A login that works in several countries is seen in each of them.
FinanceUserSchema.plugin(require("./plugins/countryScope"), { stamp: true, accessList: true });

module.exports = mongoose.model("FinanceUser", FinanceUserSchema);
