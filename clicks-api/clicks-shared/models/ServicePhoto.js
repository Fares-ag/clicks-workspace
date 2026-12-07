const mongoose = require("mongoose");

/**
 * A photo an admin chose for a service on the app's Services tab
 * (App Settings > Service bookings). Kept in the database because the
 * servers have no file storage; the admin site shrinks each photo before
 * sending it. A photo is never changed: a new one gets a new id, so both
 * APIs can tell phones to keep a copy for good.
 */
const ServicePhotoSchema = new mongoose.Schema(
  {
    data: { type: Buffer, required: true },
    content_type: {
      type: String,
      required: true,
      enum: ["image/jpeg", "image/png", "image/webp"],
    },
    bytes: { type: Number, required: true },
    uploaded_by: { type: mongoose.Schema.Types.ObjectId, ref: "Admin", default: null },
  },
  { timestamps: true }
);

module.exports = mongoose.model("ServicePhoto", ServicePhotoSchema);
