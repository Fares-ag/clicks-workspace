const mongoose = require("mongoose");

/**
 * The ActivityKit push token of one Live Activity on a customer's iPhone
 * (the SOS status shown on the lock screen and the CarPlay Dashboard).
 * Registered by the app through POST /api/live-activities; used by
 * services/liveActivityPush to update or end the activity.
 */
const LiveActivityTokenSchema = new mongoose.Schema(
  {
    customer_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Customer",
      required: true,
    },
    activity_id: { type: String, required: true, maxlength: 128 },
    push_token: { type: String, required: true, maxlength: 400 },
    // Debug builds get sandbox tokens; they only work against the sandbox host.
    apns_environment: {
      type: String,
      enum: ["production", "development"],
      default: "production",
    },
    sos_id: { type: mongoose.Schema.Types.ObjectId, ref: "SOSRequest", default: null },
    job_id: { type: mongoose.Schema.Types.ObjectId, ref: "Job", default: null },
    plate: { type: String, default: "", maxlength: 32 },
    // Set when the activity ended (an end push went out, or the app said so).
    ended_at: { type: Date, default: null },
    last_push_at: { type: Date, default: null },
    last_push_status: { type: Number, default: null },
    // Alerts already shown on this activity ("near", "arrived"): each once.
    alerts_sent: { type: [String], default: [] },
  },
  { timestamps: true }
);

LiveActivityTokenSchema.index({ customer_id: 1, activity_id: 1 }, { unique: true });
LiveActivityTokenSchema.index({ customer_id: 1, ended_at: 1, updatedAt: -1 });

module.exports = mongoose.model("LiveActivityToken", LiveActivityTokenSchema);
