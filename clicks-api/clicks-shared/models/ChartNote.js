const mongoose = require("mongoose");

/**
 * A note head office pins to a day on its charts, so a rise or a dip is
 * explained later: a price change, a holiday, an outage. For one country or
 * (with none named) for all.
 */
const ChartNoteSchema = new mongoose.Schema(
  {
    /** The day, "2026-11-20". */
    day: { type: String, required: true, index: true },
    country: { type: String, default: null },
    text: { type: String, required: true, trim: true, maxlength: 140 },
    created_by: { type: mongoose.Schema.Types.ObjectId, ref: "Admin", default: null },
    created_by_name: { type: String, default: "" },
  },
  { timestamps: true }
);

module.exports = mongoose.model("ChartNote", ChartNoteSchema);
