const mongoose = require("mongoose");

/**
 * An iPhone's ActivityKit push-to-start token (iOS 18 and later). With it the
 * server starts the SOS Live Activity itself, so a job the customer did not
 * open in the app (a hotline call, a dispatcher's job) still shows on the
 * lock screen and the CarPlay Dashboard. Registered through
 * POST /api/live-activities/start-token; used by services/liveActivityPush.
 *
 * One row per token: the token belongs to the phone, so whoever signs in on
 * that phone last owns it.
 */
const LiveActivityStartTokenSchema = new mongoose.Schema(
  {
    customer_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Customer",
      required: true,
    },
    push_token: { type: String, required: true, maxlength: 400 },
    apns_environment: {
      type: String,
      enum: ["production", "development"],
      default: "production",
    },
    // Jobs already started on this phone, newest last: one start per job.
    started_job_ids: { type: [mongoose.Schema.Types.ObjectId], default: [] },
    last_push_at: { type: Date, default: null },
    last_push_status: { type: Number, default: null },
  },
  { timestamps: true }
);

LiveActivityStartTokenSchema.index({ push_token: 1 }, { unique: true });
LiveActivityStartTokenSchema.index({ customer_id: 1, updatedAt: -1 });

module.exports = mongoose.model("LiveActivityStartToken", LiveActivityStartTokenSchema);
