const mongoose = require("mongoose");

/**
 * One alert on the insurance portal (services/insurerAlerts.js): something
 * that happened on one of an insurer's cases, or a morning reminder about
 * its cars and its contract. Every login of the insurer sees it in the bell;
 * `readBy` holds the logins that have read it.
 *
 * `key` makes it one alert per event per case (and one per morning for the
 * morning lists): a second write with the same key is refused by the unique
 * index, so two servers, a retry or a re-run never send it twice.
 *
 * Never holds the technician's name, phone or photo, a price or our costs.
 */
const InsurerAlertSchema = new mongoose.Schema({
  insurer_id: { type: mongoose.Schema.Types.ObjectId, ref: "Insurer", required: true },
  countryCode: { type: String, default: "QA" },
  event: { type: String, required: true },
  key: { type: String, required: true },
  /** The case: a lead while the case waits for dispatch, then its job. */
  job_id: { type: mongoose.Schema.Types.ObjectId, default: null },
  caseNumber: { type: String, default: "" },
  title: { type: String, default: "" },
  body: { type: String, default: "" },
  /** A portal path, e.g. "/cases/<id>". */
  link: { type: String, default: "" },
  readBy: { type: [mongoose.Schema.Types.ObjectId], default: [] },
  /** Emails and texts queued for this alert, and what became of them. */
  deliveries: {
    type: [
      {
        _id: false,
        channel: { type: String, enum: ["email", "text"] },
        user_id: { type: mongoose.Schema.Types.ObjectId, ref: "InsurerUser" },
        status: { type: String, enum: ["queued", "sent", "skipped", "failed"], default: "queued" },
        reason: { type: String, default: "" },
        at: { type: Date, default: Date.now },
      },
    ],
    default: [],
  },
  createdAt: { type: Date, default: Date.now },
});

InsurerAlertSchema.index({ key: 1 }, { unique: true });
InsurerAlertSchema.index({ insurer_id: 1, createdAt: -1 });

module.exports = mongoose.model("InsurerAlert", InsurerAlertSchema);
