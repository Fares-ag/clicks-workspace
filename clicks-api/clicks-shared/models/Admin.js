const mongoose = require("mongoose");

const AdminSchema = new mongoose.Schema(
  {
    /**
     * The market this row belongs to (see models/Country.js). Staff are hired into
     * one market; only a Super Admin can look at another.
     * The default only keeps old code paths working: every new row sets it.
     * Rows from before markets existed have no value and are read as "QA".
     */
    countryCode: { type: String, default: "QA", index: true },
    firstName: { type: String, required: true },
    lastName: { type: String, required: true },
    role: {
      type: String,
      required: true,
      enum: [
        "Admin",
        "Super Admin",
        // Runs one market: an Admin whose work stays inside their country.
        "Country GM",
        "Job Dispatcher",
        "Coordinator",
        "Call Center Agent",
        "Mobile Support Specialist"
      ]
    },
    email: { type: String, required: true, unique: true },
    phone: { type: String, required: true },
    profilePicture: { type: String },
    password: { type: String, required: true, select: false },
    isActive: { type: Boolean, default: true },
    /** The last time this person signed in (head office's access list). */
    lastLoginAt: { type: Date, default: null },
    /** Increment to invalidate all outstanding JWTs for this admin. */
    authTokenVersion: { type: Number, default: 0 },
    fcm_token: { type: String, default: null },
  },
  { timestamps: true }
);

module.exports = mongoose.model("Admin", AdminSchema);
