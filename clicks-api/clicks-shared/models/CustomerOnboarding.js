const mongoose = require("mongoose");
const { normalizeSearchName, digitsOnly } = require("../utils/searchFields");

/**
 * The staff side of an account that a Mobile Support Specialist created for an
 * existing customer: where the customer stands, who is following up and what
 * was said. Kept apart from Customer on purpose, so nothing written here can
 * reach the customer app through a profile read.
 */

// signed_in is set by the server when the customer takes the account over; it
// is never chosen by hand.
const ONBOARDING_STATUSES = [
  "account_created",
  "invited",
  "signed_in",
  "unreachable",
  "not_interested",
];
const MANUAL_STATUSES = ["account_created", "invited", "unreachable", "not_interested"];
// Still worth a call: a follow-up date on these counts as due.
const OPEN_STATUSES = ["account_created", "invited", "unreachable"];
const NOTE_KINDS = ["note", "call", "system"];
const INVITE_CHANNELS = ["whatsapp", "sms", "call", "copy"];
const INSPECTION_STATES = [
  "none",
  "proposed",
  "time_requested",
  "confirmed",
  "completed",
  "cancelled",
];

const NoteSchema = new mongoose.Schema(
  {
    text: { type: String, required: true, trim: true, maxlength: 2000 },
    kind: { type: String, enum: NOTE_KINDS, default: "note" },
    by: { type: mongoose.Schema.Types.ObjectId, ref: "Admin", default: null },
    by_name: { type: String, default: "" },
    at: { type: Date, default: Date.now },
  },
  { _id: true }
);

const CustomerOnboardingSchema = new mongoose.Schema(
  {
    /** The market this row belongs to (see models/Country.js). Rows from
     *  before markets have no value and are read as "QA". */
    countryCode: { type: String, default: "QA", index: true },
    customer_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Customer",
      required: true,
      unique: true,
    },
    status: { type: String, enum: ONBOARDING_STATUSES, default: "account_created" },
    // Copies of the customer's name and number so the list can be searched and
    // sorted without joining; kept in step by the onboarding endpoints and by
    // the claim.
    customer_name: { type: String, default: "" },
    phone_number: { type: String, default: "" },
    search_name: { type: String, default: "" },
    search_phone: { type: String, default: "" },
    created_by: { type: mongoose.Schema.Types.ObjectId, ref: "Admin", default: null },
    assigned_to: { type: mongoose.Schema.Types.ObjectId, ref: "Admin", default: null },
    invited_at: { type: Date, default: null },
    invite_count: { type: Number, default: 0 },
    last_invite_channel: { type: String, enum: [...INVITE_CHANNELS, ""], default: "" },
    signed_in_at: { type: Date, default: null },
    follow_up_at: { type: Date, default: null },
    last_contact_at: { type: Date, default: null },
    notes: { type: [NoteSchema], default: [] },
    // Where the customer's free inspection stands (a copy of
    // FreeInspection.status, kept by services/freeInspection.js) so the list
    // can filter and count by it. "none" = not offered yet.
    inspection_status: { type: String, enum: INSPECTION_STATES, default: "none" },
    inspection_updated_at: { type: Date, default: null },
  },
  { timestamps: true }
);

CustomerOnboardingSchema.pre("save", function onboardingSearchFields(next) {
  this.search_name = normalizeSearchName(this.customer_name);
  this.search_phone = digitsOnly(this.phone_number);
  next();
});

CustomerOnboardingSchema.index({ status: 1, createdAt: -1 });
CustomerOnboardingSchema.index({ createdAt: -1 });
CustomerOnboardingSchema.index({ follow_up_at: 1, status: 1 });
CustomerOnboardingSchema.index({ assigned_to: 1, status: 1 });
CustomerOnboardingSchema.index({ created_by: 1, createdAt: -1 });
CustomerOnboardingSchema.index({ search_phone: 1 });
CustomerOnboardingSchema.index({ search_name: 1 });
CustomerOnboardingSchema.index({ inspection_status: 1, inspection_updated_at: -1 });

// Inside a market, every query on this model only sees that market's rows.
CustomerOnboardingSchema.plugin(require("./plugins/countryScope"));

const CustomerOnboarding = mongoose.model("CustomerOnboarding", CustomerOnboardingSchema);
CustomerOnboarding.ONBOARDING_STATUSES = ONBOARDING_STATUSES;
CustomerOnboarding.MANUAL_STATUSES = MANUAL_STATUSES;
CustomerOnboarding.OPEN_STATUSES = OPEN_STATUSES;
CustomerOnboarding.INVITE_CHANNELS = INVITE_CHANNELS;
CustomerOnboarding.INSPECTION_STATES = INSPECTION_STATES;
module.exports = CustomerOnboarding;
