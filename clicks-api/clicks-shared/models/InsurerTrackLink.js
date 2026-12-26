const mongoose = require("mongoose");

/**
 * The tracking link the driver of an insurer's covered car gets by text
 * (services/insurerTrackLinks.js): one per case. The driver opens
 * /t/<token> on the insurance website, sees the van coming and, after the
 * job, rates it.
 *
 * The token itself is never stored: only its sha256 (tokenHash, how a link
 * is found) and the random salt the server turns into the token with its
 * own key, so both texts of a case carry the same link. A new salt ends the
 * old link (the portal's "Get a tracking link").
 */
const InsurerTrackLinkSchema = new mongoose.Schema(
  {
    job_id: { type: mongoose.Schema.Types.ObjectId, ref: "Job", required: true, unique: true },
    insurer_id: { type: mongoose.Schema.Types.ObjectId, ref: "Insurer", required: true, index: true },
    tokenHash: { type: String, required: true, unique: true },
    tokenSalt: { type: String, required: true },
    /** The language of the texts and the page the link opens in. */
    lang: { type: String, enum: ["en", "ar"], default: "en" },
    /** When the "help is on the way" text was queued (once per case). */
    setOffTextAt: { type: Date, default: null },
    /** When the "the technician has arrived" text was queued (once per case). */
    arrivedTextAt: { type: Date, default: null },
    /** When the portal's staff last asked for the link to send it themselves. */
    handedOutAt: { type: Date, default: null },
    /**
     * The driver's rating from the page, given once: "how likely are you to
     * recommend", 0 to 10 (`score`). Links rated before 22 Dec 2026 have
     * only `stars`, 1 to 5; `stars` is still worked out from the score for
     * the job's own rating.
     */
    rating: {
      type: new mongoose.Schema(
        {
          score: { type: Number, min: 0, max: 10 },
          stars: { type: Number, min: 1, max: 5 },
          tags: { type: [String], default: [] },
          comment: { type: String, default: "", maxlength: 500 },
          at: { type: Date, default: null },
        },
        { _id: false }
      ),
      default: undefined,
    },
    /**
     * The latest the link lives while the case is open. A finished case's
     * link lives 7 days from the finish, a cancelled case's ends at once
     * (both worked out from the job when the link is opened).
     */
    endsAt: { type: Date, required: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model("InsurerTrackLink", InsurerTrackLinkSchema);
