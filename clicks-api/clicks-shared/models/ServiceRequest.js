const mongoose = require("mongoose");

const ServiceRequestSchema = new mongoose.Schema(
  {
    /**
     * The market this row belongs to (see models/Country.js).
     * The default only keeps old code paths working: every new row sets it.
     * Rows from before markets existed have no value and are read as "QA".
     */
    countryCode: { type: String, default: "QA", index: true },
    customer_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Customer",
      required: true,
    },
    customer_vehicle_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "CustomerVehicle",
      required: false,
    },
    service_type: { type: String, required: true, trim: true },
    location: {
      type: {
        type: String,
        enum: ["Point"],
        default: "Point",
      },
      coordinates: {
        type: [Number], // [longitude, latitude]
        required: true,
      },
    },
    // Where the customer asked us to come. "gps" = where the phone was when
    // they booked; "pin" = a place they chose on the map.
    location_source: { type: String, enum: ["gps", "pin"], default: "gps" },
    // The address the app showed for that point, plus anything they typed.
    location_label: { type: String, default: "", trim: true, maxlength: 300 },
    // Anything the customer wants the team to know (gate code, tire size).
    customer_note: { type: String, default: "", trim: true, maxlength: 500 },
    // Up to four photos the customer attached (URLs).
    photos: { type: [String], default: [] },
    timing: {
      type: String,
      enum: ["immediate", "scheduled"],
      required: true,
    },
    scheduled_for: { type: Date, default: null },
    status: {
      type: String,
      enum: ["pending", "assigned", "cancelled", "completed"],
      default: "pending",
    },
    cancel_reason: { type: String },
    job_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Job",
    },
    origin_sos_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "SOSRequest",
      default: null,
    },
    origin_job_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Job",
      default: null,
    },
    membership_cover: {
      type: String,
      enum: ["none", "included", "discounted"],
      default: "none",
    },
    membership_subscription_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "CustomerSubscription",
      default: null,
    },
    membership_discount_percent: { type: Number, default: 0, min: 0, max: 100 },
    // Client idempotency key (scenario 53): a resubmitted booking with the same
    // key returns the original request instead of creating a second one.
    client_request_id: { type: String, default: null, maxlength: 64 },
    // Terminal-state audit (scenario 54) — written by serviceRequestLifecycle.
    completed_at: { type: Date, default: null },
    cancelled_at: { type: Date, default: null },
    // Set when staff decline the booking from the admin (status = cancelled).
    declined_by: { type: mongoose.Schema.Types.ObjectId, ref: "Admin", default: null },
    // The customer moved a scheduled booking to another time.
    rescheduled_at: { type: Date, default: null },
    // Written by the booking sweeper so each message goes out once.
    reminder_sent_at: { type: Date, default: null },
    unanswered_alerted_at: { type: Date, default: null },
  },
  { timestamps: true }
);

ServiceRequestSchema.index(
  { customer_id: 1, client_request_id: 1 },
  {
    name: "uniq_service_request_client_request_id",
    unique: true,
    partialFilterExpression: { client_request_id: { $type: "string" } },
  }
);
// Terminal-state writes look the request up by its job.
ServiceRequestSchema.index({ job_id: 1 });

ServiceRequestSchema.index({ location: "2dsphere" });
ServiceRequestSchema.index({ status: 1, createdAt: -1 });
ServiceRequestSchema.index({ status: 1, scheduled_for: 1 });
ServiceRequestSchema.index({ customer_id: 1, status: 1, timing: 1 });

ServiceRequestSchema.pre("validate", function (next) {
  if (this.timing === "scheduled") {
    if (!this.scheduled_for) {
      this.invalidate("scheduled_for", "scheduled_for is required for scheduled requests");
    }
  }
  next();
});

// Inside a market, every query on this model only sees that market's rows.
ServiceRequestSchema.plugin(require("./plugins/countryScope"));

module.exports = mongoose.model("ServiceRequest", ServiceRequestSchema);
