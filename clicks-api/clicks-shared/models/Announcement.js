const mongoose = require("mongoose");

/**
 * A message from head office to the staff of some or all countries. It shows
 * as a strip at the top of the country admin until it ends or is taken down.
 * Written at head office, read in every country, so it carries no country
 * scope: `countries` says who it is for (empty means every country).
 */
const AnnouncementSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 120 },
    body: { type: String, default: "", trim: true, maxlength: 1000 },
    tone: { type: String, enum: ["info", "important"], default: "info" },
    countries: { type: [String], default: [] },
    active: { type: Boolean, default: true, index: true },
    ends_at: { type: Date, default: null },
    created_by: { type: mongoose.Schema.Types.ObjectId, ref: "Admin", default: null },
    created_by_name: { type: String, default: "" },
  },
  { timestamps: true }
);

AnnouncementSchema.index({ active: 1, ends_at: 1 });

module.exports = mongoose.model("Announcement", AnnouncementSchema);
