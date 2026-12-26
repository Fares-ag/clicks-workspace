const mongoose = require("mongoose");
const { TECHNICIAN_EXPERTISE } = require("../constants/jobTypes");
const { normalizeSearchName, digitsOnly } = require("../utils/searchFields");

const TechnicianPerformanceSchema = new mongoose.Schema(
  {
    totalEarnings: { type: Number, default: 0 },
    completedJobs: { type: Number, default: 0 },
    cancelledJobs: { type: Number, default: 0 },
    openedJobs: { type: Number, default: 0 },
    rejectedJobs: { type: Number, default: 0 },
    cashBalance: { type: Number, default: 0 },
    weeklyOnlineHours: { type: Number, default: 0 },
  },
  { _id: false }
);

const TechnicianSchema = new mongoose.Schema(
  {
    /**
     * The market this row belongs to (see models/Country.js). A technician is hired
     * into one market and stays there.
     * The default only keeps old code paths working: every new row sets it.
     * Rows from before markets existed have no value and are read as "QA".
     */
    countryCode: { type: String, default: "QA", index: true },
    firstName: { type: String, required: true },
    lastName: { type: String, required: true },
    email: { type: String, required: true, unique: true },
    phone: { type: String, required: true },
    search_name: { type: String, index: true }, // admin list prefix search — provenance: getTechnicians
    search_phone: { type: String, index: true }, // admin list prefix search — provenance: getTechnicians
    profilePicture: { type: String },
    homeHeroUrl: { type: String, default: "" },
    password: { type: String, required: true, select: false },
    workPermitFront: { type: String, select: false },
    workPermitBack: { type: String, select: false },
    workPermitExpiration: { type: Date },
    drivingLicenseFront: { type: String, select: false },
    drivingLicenseBack: { type: String, select: false },
    drivingLicenseExpiration: { type: Date },
    assignedVehicle: { type: mongoose.Schema.Types.ObjectId, ref: "Vehicle" },
    expertise: {
      type: [String],
      enum: TECHNICIAN_EXPERTISE,
      default: []
    },
    performance: { type: TechnicianPerformanceSchema },
    applicationStatus: {
      type: String,
      enum: ["Approved", "Rejected", "Pending"],
      default: "Pending"
    },
    rejectionReason: {
      type: String,
      default: null
    },
    currentStatus: {
      type: String,
      enum: ["Online", "Offline", "On Job"],
      default: "Offline"
    },
    /** When current Online/On Job session started (for hours accrual). */
    onlineSessionStartedAt: {
      type: Date,
      default: null,
    },
    currentLocation: {
      type: {
        type: String,
        enum: ["Point"],
        default: "Point"
      },
      coordinates: {
        type: [Number], // [longitude, latitude]
        default: [0, 0]
      }
    },
    isActive: {
      type: Boolean,
      default: true
    },
    /** The language the technician reads the app in; pushes follow it. */
    app_language: { type: String, enum: ["", "en", "ar"], default: "" },
    /**
     * Set for a driver who works for a tow partner (models/Vendor.js), not
     * for us: each tow they complete is recorded as a cost from that vendor.
     */
    partner_vendor_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Vendor",
      default: null,
    },
    lastLocationAt: {
      type: Date,
      default: null,
    },
    /** Server receive time of the last accepted location write (including heartbeat). */
    lastHeartbeatAt: {
      type: Date,
      default: null,
    },
    /**
     * True once this technician's app has sent appLifecycle (or register.lifecycle).
     * Old builds never set this — disconnects stay the legacy "App closed" row.
     */
    appLifecycleCapable: {
      type: Boolean,
      default: false,
    },
    lastAppLifecycle: {
      type: String,
      default: null,
    },
    lastAppLifecycleAt: {
      type: Date,
      default: null,
    },
    /**
     * Set when the server INFERRED Offline (socket gone / heartbeat stale)
     * rather than the technician choosing it. A reconnect restores them to
     * Online and clears this; an explicit toggle clears it without restoring.
     * Durable on purpose — in-process timers do not survive a redeploy.
     */
    autoOfflineAt: {
      type: Date,
      default: null,
    },
    /** FCM device token for urgent job push (Android). Cleared on logout. */
    fcm_token: {
      type: String,
      default: null,
    },
  },
  { timestamps: true }
);

// Create geospatial index for location-based queries
TechnicianSchema.index({ currentLocation: "2dsphere" });
// Live Map filter: { isActive, currentStatus }. Polled every 8s per admin tab,
// and previously a full collection scan.
TechnicianSchema.index({ isActive: 1, currentStatus: 1 });

TechnicianSchema.pre("save", function (next) {
  this.search_name = normalizeSearchName(`${this.firstName || ""} ${this.lastName || ""}`);
  this.search_phone = digitsOnly(this.phone);
  next();
});

/**
 * The search fields were only set when a record was saved whole, and edits
 * (the admin's Edit Technician, the app's profile screen) go through
 * findByIdAndUpdate, so a renamed technician kept being found under the old
 * name and not under the new one. Any update that changes a name or the phone
 * now rewrites both search fields. Reads the stored record only when the
 * update names one part of the name but not the other.
 */
const SEARCH_SOURCE_FIELDS = ["firstName", "lastName", "phone"];

async function refreshSearchFieldsOnUpdate() {
  const update = this.getUpdate();
  if (!update || Array.isArray(update)) return;
  const set = update.$set || {};
  const given = (field) => (field in set ? set[field] : update[field]);
  if (!SEARCH_SOURCE_FIELDS.some((field) => given(field) !== undefined)) return;
  let stored = {};
  if (SEARCH_SOURCE_FIELDS.some((field) => given(field) === undefined)) {
    stored =
      (await this.model.findOne(this.getFilter()).select(SEARCH_SOURCE_FIELDS.join(" ")).lean()) || {};
  }
  const value = (field) => (given(field) !== undefined ? given(field) : stored[field]);
  this.setUpdate({
    ...update,
    $set: {
      ...set,
      search_name: normalizeSearchName(`${value("firstName") || ""} ${value("lastName") || ""}`),
      search_phone: digitsOnly(value("phone")),
    },
  });
}

TechnicianSchema.pre(["findOneAndUpdate", "updateOne"], refreshSearchFieldsOnUpdate);

// Inside a market, every query on this model only sees that market's rows.
TechnicianSchema.plugin(require("./plugins/countryScope"));

module.exports = mongoose.model("Technician", TechnicianSchema);
