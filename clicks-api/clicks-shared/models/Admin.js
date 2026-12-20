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
    /** Head office asked for a new password: it is chosen at the next sign-in. */
    mustChangePassword: { type: Boolean, default: false },
    /**
     * Two-step sign-in with an authenticator app. `secret` is the key in use,
     * `pending` one being set up and not confirmed yet; both are kept
     * encrypted and never leave the server. `lastCounter` stops a code being
     * used twice.
     */
    twoStep: {
      secret: { type: String, default: null, select: false },
      pending: { type: String, default: null, select: false },
      enabledAt: { type: Date, default: null },
      lastCounter: { type: Number, default: null, select: false },
    },
    /**
     * Every country this login works in, with its role there
     * (services/staffAccess.js). The first entry is its home: `countryCode`
     * and `role` above always equal it. Rows from before have no list and
     * work in their own country with their own role. Head office sets the
     * list; a Super Admin has none and reaches every country.
     */
    access: {
      type: [
        {
          _id: false,
          countryCode: { type: String, required: true },
          role: { type: String, required: true },
        },
      ],
      default: undefined,
    },
    /** Increment to invalidate all outstanding JWTs for this admin. */
    authTokenVersion: { type: Number, default: 0 },
    fcm_token: { type: String, default: null },
  },
  { timestamps: true }
);

module.exports = mongoose.model("Admin", AdminSchema);
