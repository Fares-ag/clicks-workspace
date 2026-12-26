const mongoose = require("mongoose");

/**
 * One call on the office phone system (FIBERME FCM7105), as its call records
 * have it. Rows are written by the office computer's link program through
 * /api/phone-link (services/phoneLink.js), and read on leads and jobs.
 *
 * The recording itself is never kept here: only whether the phone system has
 * one. It is played from the phone system when someone presses Play.
 *
 * _id is "<country>-<the phone system's call id>", so sending the same call
 * twice can only ever update the same row.
 */
const PhoneCallSchema = new mongoose.Schema(
  {
    _id: { type: String, required: true },
    countryCode: { type: String, required: true, default: "QA" },
    pbx_id: { type: String, required: true },
    /** False while the row only exists because a lead was started mid-call. */
    complete: { type: Boolean, default: false },
    direction: { type: String, enum: ["inbound", "outbound", "internal", ""], default: "" },
    status: { type: String, default: "" },
    /** The customer's number, E.164. "" when the caller hid it. */
    phone: { type: String, default: "" },
    started_at: { type: Date, default: null },
    ended_at: { type: Date, default: null },
    talk_seconds: { type: Number, default: 0 },
    /** The office extension that answered, or that made the call. */
    extension: { type: String, default: "" },
    line: { type: String, default: "" },
    has_recording: { type: Boolean, default: false },
    /** Why there is none, in the phone system's words ("not-recorded", "deleted"...). */
    no_recording_reason: { type: String, default: "" },
    /** The lead started from this call's card. */
    lead_id: { type: mongoose.Schema.Types.ObjectId, ref: "Lead", default: null },
    /** A missed call taken off the Missed calls list. */
    cleared_at: { type: Date, default: null },
    cleared_by: { type: mongoose.Schema.Types.ObjectId, ref: "Admin", default: null },
  },
  { timestamps: true }
);

PhoneCallSchema.index({ phone: 1, started_at: -1 });
PhoneCallSchema.index({ countryCode: 1, direction: 1, started_at: -1 });
PhoneCallSchema.index({ lead_id: 1 }, { sparse: true });

// Inside a market, every query on this model only sees that market's rows.
PhoneCallSchema.plugin(require("./plugins/countryScope"));

module.exports = mongoose.model("PhoneCall", PhoneCallSchema);
