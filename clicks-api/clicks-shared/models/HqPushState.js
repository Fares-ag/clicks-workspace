const mongoose = require("mongoose");

/**
 * What the head office push watcher (admin API services/hqAlertWatcher.js)
 * has already sent, so a restart or a second server instance does not send
 * it again. Small rows that remove themselves when `expiresAt` passes.
 *
 *   urgent|QA|sos_waiting   an urgent alert: is it there now, when it was pushed
 *   warning|QA|unpaid       a warning: is it there now, has it been told
 *   warnings                when the last batch of warnings went out
 *   summary|2026-12-05      the morning summary for that Qatar day was claimed
 */
const HqPushStateSchema = new mongoose.Schema(
  {
    _id: { type: String, required: true },
    present: { type: Boolean, default: false },
    notified: { type: Boolean, default: false },
    pushedAt: { type: Date, default: null },
    expiresAt: { type: Date, required: true },
  },
  { versionKey: false, collection: "hq_push_state" }
);

HqPushStateSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model("HqPushState", HqPushStateSchema);
