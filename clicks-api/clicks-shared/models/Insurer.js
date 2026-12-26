const mongoose = require("mongoose");

/**
 * An insurance company that pays for its own customers' visits under a
 * contract (services/insurerCover.js). It has its own portal and its own
 * logins (models/InsurerUser.js), a list of covered cars
 * (models/CoveredVehicle.js) and the terms below. It is not a Business:
 * a business sends us customers for a share of the job, an insurer buys
 * cover for cars it names.
 */
const InsurerSchema = new mongoose.Schema(
  {
    /** The market this insurer works in (see models/Country.js). */
    countryCode: { type: String, default: "QA", index: true },
    name: { type: String, required: true, trim: true, maxlength: 200 },
    // An insurer, or a car dealership that covers the cars it sells. Same portal, its own words.
    kind: { type: String, enum: ["insurer", "dealer"], default: "insurer", index: true },
    phone: { type: String, default: "", trim: true },
    email: { type: String, default: "", trim: true, lowercase: true },
    isActive: { type: Boolean, default: true },
    /** Job types a covered car may have under the contract. */
    coveredServices: { type: [String], default: [] },
    /** Covered visits per car in one cover period. null: no limit. */
    visitLimit: { type: Number, default: null, min: 0 },
    /** Of those, how many may be tows. null: no separate limit. */
    towLimit: { type: Number, default: null, min: 0 },
    /**
     * Days after a car's cover starts before a visit is covered (a waiting
     * period against cover bought after the breakdown). 0: none. A car's
     * plan (models/CoverPlan.js) may set its own.
     */
    waitingDays: { type: Number, default: 0, min: 0, max: 365 },
    /**
     * Where a towed car goes (services/towRules.js), checked in this order;
     * the first that fits the car picks the kind of garage, and the nearest
     * active garage of that kind serving the car's brand is the destination.
     * No rule fits: the nearest approved garage.
     */
    towRules: {
      type: [
        new mongoose.Schema({
          name: { type: String, required: true, trim: true, maxlength: 120 },
          /** The car's age in whole years since its model year: from, to (null: no bound). */
          minCarAge: { type: Number, default: null, min: 0, max: 60 },
          maxCarAge: { type: Number, default: null, min: 0, max: 60 },
          /** Car brands it is for; empty: every brand. */
          brands: { type: [String], default: [] },
          /** Plans it is for (models/CoverPlan.js); empty: every plan, and cars on none. */
          plan_ids: { type: [mongoose.Schema.Types.ObjectId], default: [] },
          /** Job types it is for ("Accident", "Towing"); empty: every tow. */
          jobTypes: { type: [String], default: [] },
          sendTo: { type: String, enum: ["agency", "approved", "salvage"], required: true },
          isActive: { type: Boolean, default: true },
        }),
      ],
      default: [],
    },
    contractStart: { type: Date, default: null },
    contractEnd: { type: Date, default: null },
    /** Minutes from request to arrival the contract promises. */
    responseTargetMinutes: { type: Number, default: 60, min: 1 },
    /** What the insurer is charged; the monthly statement is built on it. */
    feePerVisit: { type: Number, default: 0, min: 0 },
    feePerTow: { type: Number, default: 0, min: 0 },
    feePerCarPerYear: { type: Number, default: 0, min: 0 },
    /** A dealership only: each car a Sanad driver moves for it (services/dealerCars.js). */
    feePerCarMove: { type: Number, default: 0, min: 0 },
    /** A dealership only: hours in the workshop after which the owner is due a hire car. */
    hireCarAfterHours: { type: Number, default: 48, min: 1, max: 720 },
    /** The number the insurer's customers call, shown on its portal. */
    hotline: { type: String, default: "", trim: true },
    /**
     * A dealership's buyers get a text in its name when a car is enrolled
     * (services/dealerCover.js). Sent only when this is on AND the server's
     * DEALER_WELCOME_TEXT is "true".
     */
    welcomeTextEnabled: { type: Boolean, default: false },
    /**
     * The customer app names the insurer on a covered job and car ("Covered
     * by ..."). Off: it says "your insurance" instead.
     */
    showNameInApp: { type: Boolean, default: true },
    /**
     * Text the driver a tracking link (services/insurerTrackLinks.js): one
     * text when the van sets off, one when it arrives. The server's
     * INSURER_TRACK_TEXTS=off stops them for every insurer.
     */
    trackTextsEnabled: { type: Boolean, default: false },
    /** The last case number given out; the next case takes the one after. */
    caseSeq: { type: Number, default: 0 },
    /** Where its cases are counted in our source reports. */
    source: { type: mongoose.Schema.Types.ObjectId, ref: "Source", default: null },
    /** Account defaults for alerts, set by the owner: { event: { portal, email, text } } (services/insurerAlerts.js). */
    alertDefaults: { type: mongoose.Schema.Types.Mixed, default: null },
    /** Every login must use two-step sign-in (set by the account owner or by Sanad). */
    twoStepRequired: { type: Boolean, default: false },
    /**
     * The monthly report by email, set by the account owner
     * (services/insurerMonthlyReport.js). `lastSentMonth` ("2026-11") is the
     * last month sent: set before the emails are queued, so none goes twice.
     */
    reportSettings: {
      enabled: { type: Boolean, default: false },
      recipients: {
        type: [
          new mongoose.Schema(
            {
              user_id: { type: mongoose.Schema.Types.ObjectId, ref: "InsurerUser", default: null },
              email: { type: String, default: "", trim: true, lowercase: true, maxlength: 254 },
              name: { type: String, default: "", trim: true, maxlength: 120 },
            },
            { _id: false }
          ),
        ],
        default: [],
      },
      language: { type: String, enum: ["en", "ar", "both"], default: "en" },
      lastSentMonth: { type: String, default: "" },
    },
    /** The account's logo on its monthly report: a PNG, JPEG or WebP data URL, at most 150 KB (no file storage). */
    reportLogo: { type: String, default: "" },
  },
  { timestamps: true }
);

InsurerSchema.index({ name: 1 });

// Inside a market, every query on this model only sees that market's rows.
InsurerSchema.plugin(require("./plugins/countryScope"));

module.exports = mongoose.model("Insurer", InsurerSchema);
