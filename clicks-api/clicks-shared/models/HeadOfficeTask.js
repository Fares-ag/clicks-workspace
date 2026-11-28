const mongoose = require("mongoose");

/**
 * Something head office wants followed until it is done: usually an alert
 * handed to a person. It belongs to head office, so it carries no country
 * scope; `country` only says which country it is about.
 */
const HeadOfficeTaskSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 160 },
    note: { type: String, default: "", trim: true, maxlength: 1000 },
    country: { type: String, default: null, index: true },
    /** The kind of alert it came from, when it came from one. */
    kind: { type: String, default: "" },
    owner_id: { type: mongoose.Schema.Types.ObjectId, ref: "Admin", default: null },
    owner_name: { type: String, default: "" },
    /** The day it is due, "2026-12-01". */
    due: { type: String, default: null },
    done: { type: Boolean, default: false, index: true },
    done_at: { type: Date, default: null },
    done_by_name: { type: String, default: "" },
    created_by: { type: mongoose.Schema.Types.ObjectId, ref: "Admin", default: null },
    created_by_name: { type: String, default: "" },
  },
  { timestamps: true }
);

module.exports = mongoose.model("HeadOfficeTask", HeadOfficeTaskSchema);
