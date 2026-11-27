/**
 * A country is a market: Qatar, Egypt, the United Arab Emirates. The brand is
 * Sanad RSA in every one of them.
 *
 * Everything that differs between markets lives on this document (brand,
 * legal name, clock, phone format, currency, payment adapter, switches), so
 * controllers never branch on a country code. Qatar is the first row, filled
 * with the values the server used before markets existed.
 *
 * Coverage is NOT here: where a market takes requests is the admin setting
 * "service_areas", whose areas carry a `country` (see utils/serviceAreas.js).
 *
 * Tax, VAT and e-invoice fields are deliberately absent. They belong to the
 * later payment / invoicing phase (Phase 4 of the country-tenants plan).
 */
const mongoose = require("mongoose");

const PAYMENT_ADAPTERS = ["skipcash", "cash_only"];

const CountryFlagsSchema = new mongoose.Schema(
  {
    publicSos: { type: Boolean, default: false },
    publicSignup: { type: Boolean, default: false },
    customerMembership: { type: Boolean, default: false },
    /** Card payment for jobs. */
    jobCardPay: { type: Boolean, default: false },
    /** Card payment for packages. */
    membershipCard: { type: Boolean, default: false },
    /** A package bought by card renews by itself. */
    membershipAutoRenew: { type: Boolean, default: false },
    savedCards: { type: Boolean, default: false },
  },
  { _id: false }
);

/**
 * An operating zone: a city-sized polygon inside the country. `draft` is what
 * head office is still drawing; `published` is the only shape customers and
 * countryFromPoint ever see. (Drawing and publishing arrive with the Super
 * shell; until a zone is published, coverage is the service-area rectangles.)
 */
const CountryZoneSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, trim: true, lowercase: true },
    name: { type: String, required: true, trim: true },
    /** GeoJSON Polygon or MultiPolygon. */
    draft: { type: mongoose.Schema.Types.Mixed, default: null },
    published: { type: mongoose.Schema.Types.Mixed, default: null },
    publishedAt: { type: Date, default: null },
    publishedBy: { type: mongoose.Schema.Types.ObjectId, ref: "Admin", default: null },
  },
  { _id: false, timestamps: { createdAt: false, updatedAt: true } }
);

const CountrySchema = new mongoose.Schema(
  {
    /** ISO 3166-1 alpha-2, upper case. Never changes after the row exists. */
    code: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
      immutable: true,
      match: /^[A-Z]{2}$/,
    },
    /** false = the apps refuse new bookings here; jobs under way still finish. */
    active: { type: Boolean, default: false },
    brandName: { type: String, required: true, trim: true },
    /** Printed on receipts. Copied onto each job when it is created. */
    legalName: { type: String, required: true, trim: true },
    names: {
      en: { type: String, default: "", trim: true },
      ar: { type: String, default: "", trim: true },
    },
    /** IANA name only ("Asia/Qatar", "Africa/Cairo", "Asia/Dubai"). */
    timezone: { type: String, required: true, trim: true },
    /** With the plus sign: "+974". */
    callingCode: { type: String, required: true, trim: true, match: /^\+[1-9]\d{0,3}$/ },
    /** Digits in a national number, without the calling code or a leading 0. */
    nationalLength: {
      min: { type: Number, required: true, min: 4, max: 15 },
      max: { type: Number, required: true, min: 4, max: 15 },
    },
    /** ISO 4217: "QAR", "EGP", "AED". Copied onto each job when it is created. */
    currency: { type: String, required: true, uppercase: true, trim: true, match: /^[A-Z]{3}$/ },
    mapCenter: {
      lat: { type: Number, required: true, min: -90, max: 90 },
      lng: { type: Number, required: true, min: -180, max: 180 },
    },
    /** "" = use the support number from App Settings. */
    supportPhone: { type: String, default: "", trim: true },
    /**
     * Units of this currency for one US dollar, set by head office, so head
     * office can show every amount in dollars as well and add countries up.
     * null = use the built-in rate for a pegged currency, else no dollars
     * (see services/currencyUsd.js).
     */
    usdRate: { type: Number, default: null, min: 0 },
    usdRateSetAt: { type: Date, default: null },
    /**
     * The rate month by month: each entry is in force from its month ("2026-11")
     * until the next entry. Written when head office changes the rate, so a
     * month already reported keeps the rate it was reported at.
     */
    usdRateHistory: {
      type: [{ _id: false, from: { type: String, required: true }, rate: { type: Number, required: true }, setAt: { type: Date, default: null } }],
      default: undefined,
    },
    /** What head office expects of the country each month, in its own currency. */
    targets: {
      monthlyRevenue: { type: Number, default: null, min: 0 },
      monthlyJobs: { type: Number, default: null, min: 0 },
      /** Service targets: minutes from a job being made to a technician assigned, and to arriving. */
      assignMinutes: { type: Number, default: null, min: 0 },
      arriveMinutes: { type: Number, default: null, min: 0 },
    },
    /**
     * The lowest and highest price head office expects for a service here, in
     * the country's own currency. Nothing is refused: a job priced outside
     * them is listed for head office to look at.
     */
    priceLimits: {
      type: [{ _id: false, service: { type: String, required: true }, min: { type: Number, default: null }, max: { type: Number, default: null } }],
      default: undefined,
    },
    /** What the country owes head office each month, as a share of its revenue (percent). */
    headOfficeFeePercent: { type: Number, default: null, min: 0, max: 100 },
    /**
     * Sales tax (VAT). Prices are taken to include it. Head office reports the
     * tax inside the month's revenue; the line on receipts comes with the
     * customer server's next release.
     */
    tax: {
      name: { type: String, default: "VAT", trim: true, maxlength: 20 },
      ratePercent: { type: Number, default: null, min: 0, max: 50 },
      registrationNumber: { type: String, default: "", trim: true, maxlength: 40 },
    },
    paymentAdapter: { type: String, enum: PAYMENT_ADAPTERS, default: "cash_only" },
    /** Operating zones. Customer coverage uses the published shapes only. */
    zones: { type: [CountryZoneSchema], default: undefined },
    /**
     * true = this market's switches are the server's own environment switches,
     * read live, exactly as before markets existed (Qatar). The `flags` below
     * are then a record of what they were when the row was made.
     * false = the stored `flags` decide.
     */
    flagsFromServer: { type: Boolean, default: false },
    flags: { type: CountryFlagsSchema, default: () => ({}) },
  },
  { timestamps: true }
);

module.exports = mongoose.model("Country", CountrySchema);
module.exports.PAYMENT_ADAPTERS = PAYMENT_ADAPTERS;
