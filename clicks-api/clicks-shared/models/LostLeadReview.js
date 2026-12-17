const mongoose = require("mongoose");

/**
 * A one-off reading of a country's lost leads, done on request (the first on
 * 17 Dec 2026, read by Claude): what each caller wanted, why the lead was
 * lost, whether it could have been won and what would have saved it, plus
 * the written findings shown at the top of Data Analysis > Lost leads.
 *
 * The leads themselves are not changed. A newer review for the same country
 * replaces the older one on screen (the latest `readAt` wins). No names,
 * phone numbers or plates are kept here; `lead` links back to the lead.
 */

const WANTS = [
  "battery", "tyre_repair", "tyre_new", "jump_start", "lockout_keys", "towing", "fuel",
  "mechanical", "electrical", "servicing", "body_glass", "parts_only", "other_company",
  "not_a_customer", "unclear",
];
const WHYS = [
  "wrong_number", "looking_for_other_company", "no_response", "quoted_no_reply", "price_too_high",
  "service_not_offered", "item_not_available", "no_technician_or_closed", "too_far",
  "solved_or_cancelled", "under_warranty", "later", "unclear",
];
const VEHICLES = ["car", "truck", "motorbike", "boat", "other"];
const WINNABLE = ["yes", "maybe", "no"];

const ReadingSchema = new mongoose.Schema(
  {
    lead: { type: mongoose.Schema.Types.ObjectId, ref: "Lead", required: true },
    created: { type: Date, default: null },
    lostAt: { type: Date, default: null },
    /** The lead's line (subSource): Road Pro, Sanad Battery, Weelzi... */
    line: { type: String, default: "" },
    service: { type: String, default: "" },
    want: { type: String, enum: WANTS, required: true },
    /** What exactly they asked about, even when it is nothing we do ("Truck tyres", "Home AC repair"). */
    topic: { type: String, default: "", maxlength: 60 },
    /** The other company, dealer or brand they were looking for, if any. */
    company: { type: String, default: "", maxlength: 60 },
    /** The car as the lead recorded it. */
    make: { type: String, default: "", maxlength: 40 },
    model: { type: String, default: "", maxlength: 60 },
    why: { type: String, enum: WHYS, required: true },
    vehicle: { type: String, enum: VEHICLES, default: "car" },
    /** What we quoted, in the country's currency, when the notes say. */
    price: { type: Number, default: null },
    winnable: { type: String, enum: WINNABLE, required: true },
    fix: { type: String, default: "", maxlength: 80 },
    summary: { type: String, default: "", maxlength: 160 },
    /** Jobs the same phone booked after this lead was lost. */
    cameBack: { type: Number, default: 0 },
  },
  { _id: false }
);

const FindingSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, maxlength: 120 },
    text: { type: String, required: true, maxlength: 1500 },
  },
  { _id: false }
);

const LostLeadReviewSchema = new mongoose.Schema(
  {
    countryCode: { type: String, required: true, uppercase: true, match: /^[A-Z]{2}$/, index: true },
    readAt: { type: Date, required: true },
    readBy: { type: String, default: "Claude" },
    leadsRead: { type: Number, required: true },
    findings: { type: [FindingSchema], default: [] },
    leads: { type: [ReadingSchema], default: [] },
  },
  { timestamps: true }
);

LostLeadReviewSchema.index({ countryCode: 1, readAt: -1 });
LostLeadReviewSchema.plugin(require("./plugins/countryScope"), { readsOnly: true });

const LostLeadReview = mongoose.model("LostLeadReview", LostLeadReviewSchema);
LostLeadReview.WANTS = WANTS;
LostLeadReview.WHYS = WHYS;
LostLeadReview.VEHICLES = VEHICLES;
LostLeadReview.WINNABLE = WINNABLE;

module.exports = LostLeadReview;
