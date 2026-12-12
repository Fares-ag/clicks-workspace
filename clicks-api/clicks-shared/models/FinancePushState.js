const mongoose = require("mongoose");

/**
 * What the finance push watcher (admin API services/financeAlertWatcher.js)
 * has already pushed, so a restart or a second server instance does not push
 * it again. Small rows that remove themselves when `expiresAt` passes.
 *
 *   money_request|<id>   a new money request
 *   package_sale|<id>    a package sold for Fawran, waiting for finance
 *   refund|<id>          a refund waiting for a finance admin
 */
const FinancePushStateSchema = new mongoose.Schema(
  {
    _id: { type: String, required: true },
    pushedAt: { type: Date, default: null },
    /** How many phones it went to (0: nobody wanted it, or nobody was there). */
    to: { type: Number, default: 0 },
    expiresAt: { type: Date, required: true },
  },
  { versionKey: false, collection: "finance_push_state" }
);

FinancePushStateSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model("FinancePushState", FinancePushStateSchema);
