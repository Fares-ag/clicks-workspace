const mongoose = require("mongoose");

/**
 * A private link to the insurance portal's demo (clicks-insurance-web /demo).
 *
 * Sanad's admins make one for a person they want to show the portal to. The
 * demo runs entirely in that person's browser on made-up data; the link only
 * says whether the demo may open. The token itself is shown to the admin once
 * and never kept: only its SHA-256 is stored.
 *
 * Qatar only and not narrowed by market (no countryScope): every full admin
 * sees the same list. The demo has no real data in it.
 */
const DAY_MS = 24 * 60 * 60 * 1000;

const InsurerDemoLinkSchema = new mongoose.Schema(
  {
    countryCode: { type: String, default: "QA" },
    /** Who the link was given to, for the admin's list. */
    label: { type: String, required: true, trim: true, maxlength: 120 },
    /** SHA-256 (hex) of the token in the link. */
    tokenHash: { type: String, required: true, unique: true, select: false },
    /** The admin who made it. */
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "Admin", default: null },
    expiresAt: { type: Date, default: () => new Date(Date.now() + 30 * DAY_MS) },
    revokedAt: { type: Date, default: null },
    /** Times the link opened the demo. */
    opens: { type: Number, default: 0, min: 0 },
    lastOpenedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

InsurerDemoLinkSchema.index({ createdAt: -1 });

module.exports = mongoose.model("InsurerDemoLink", InsurerDemoLinkSchema);
