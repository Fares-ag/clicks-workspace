const mongoose = require("mongoose");

/**
 * The free inspection every onboarded customer is entitled to, once.
 *
 * A Mobile Support Specialist proposes a time. The customer sees it in the
 * app and either confirms it or asks for another time. Only a confirmation
 * creates a booking (a ServiceRequest) and its lead for the job dispatcher;
 * until then nothing exists on the dispatch side.
 *
 * One document per customer: that is what makes it "one per customer". A
 * withdrawn offer, or a booking that was cancelled before the visit, puts the
 * same document back to `cancelled` and it can be offered again.
 */

const INSPECTION_STATUSES = [
  // Staff proposed a time; the customer has not answered yet.
  "proposed",
  // The customer asked for another time; staff have to answer.
  "time_requested",
  // The customer confirmed; the booking and its lead exist. Also set when
  // dispatch converted the offer's lead into a job first (job_id, no booking).
  "confirmed",
  // The visit happened. The entitlement is used.
  "completed",
  // Withdrawn by staff, or the booking was cancelled. May be offered again.
  "cancelled",
];
/** The offer is with the customer or with staff, not yet a booking. */
const PENDING_STATUSES = ["proposed", "time_requested"];
const EVENT_KINDS = [
  "proposed",
  "time_changed",
  "time_requested",
  "confirmed",
  "withdrawn",
  "booking_cancelled",
  "completed",
  // Dispatch made the offer's lead into a job before the customer confirmed.
  "job_created",
];

const EventSchema = new mongoose.Schema(
  {
    kind: { type: String, enum: EVENT_KINDS, required: true },
    at: { type: Date, default: Date.now },
    // Who did it: a member of staff, or the customer (by_admin is null).
    by_admin: { type: mongoose.Schema.Types.ObjectId, ref: "Admin", default: null },
    by_name: { type: String, default: "" },
    // The time the event is about (proposed, asked for, confirmed).
    when: { type: Date, default: null },
    text: { type: String, default: "", maxlength: 500 },
  },
  { _id: false }
);

const FreeInspectionSchema = new mongoose.Schema(
  {
    customer_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Customer",
      required: true,
      unique: true,
    },
    onboarding_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "CustomerOnboarding",
      default: null,
    },
    status: { type: String, enum: INSPECTION_STATUSES, required: true },

    // The time staff are offering.
    proposed_for: { type: Date, default: null },
    proposed_at: { type: Date, default: null },
    proposed_by: { type: mongoose.Schema.Types.ObjectId, ref: "Admin", default: null },
    proposed_by_name: { type: String, default: "" },
    proposal_count: { type: Number, default: 0 },
    // The car it is for, when staff chose one. The customer may change it.
    customer_vehicle_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "CustomerVehicle",
      default: null,
    },
    // A line from staff the customer reads next to the time.
    staff_note: { type: String, default: "", trim: true, maxlength: 300 },

    // What the customer asked for instead.
    requested_for: { type: Date, default: null },
    requested_note: { type: String, default: "", trim: true, maxlength: 300 },
    requested_at: { type: Date, default: null },

    // Set by the confirmation.
    confirmed_at: { type: Date, default: null },
    service_request_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "ServiceRequest",
      default: null,
    },
    lead_id: { type: mongoose.Schema.Types.ObjectId, ref: "Lead", default: null },
    // Set when dispatch converted the offer's lead into a job without waiting
    // for the customer (status "confirmed", no booking). The job then decides
    // whether the inspection is used or free again (services/freeInspection).
    job_id: { type: mongoose.Schema.Types.ObjectId, ref: "Job", default: null },

    completed_at: { type: Date, default: null },
    cancelled_at: { type: Date, default: null },
    cancel_reason: { type: String, default: "", maxlength: 300 },

    events: { type: [EventSchema], default: [] },
  },
  { timestamps: true }
);

FreeInspectionSchema.index({ status: 1, updatedAt: -1 });
FreeInspectionSchema.index({ service_request_id: 1 }, { sparse: true });

// The market of the staff who made the offer. A customer has one free
// inspection in all, so another market's staff are told it is taken (see
// services/freeInspection.js); the customer reads their own from anywhere.
FreeInspectionSchema.add({ countryCode: { type: String, index: true } });
FreeInspectionSchema.plugin(require("./plugins/countryScope"), { stamp: true });

const FreeInspection = mongoose.model("FreeInspection", FreeInspectionSchema);
FreeInspection.INSPECTION_STATUSES = INSPECTION_STATUSES;
FreeInspection.PENDING_STATUSES = PENDING_STATUSES;
module.exports = FreeInspection;
