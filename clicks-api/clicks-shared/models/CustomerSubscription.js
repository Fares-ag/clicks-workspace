const mongoose = require("mongoose");

const UsageSchema = new mongoose.Schema(
  {
    bucket: { type: String, default: "", trim: true },
    serviceType: { type: String, default: "", trim: true },
    used: { type: Number, default: 0, min: 0 },
    /** Held by open jobs: converted to `used` on completion, released on cancel. */
    reserved: { type: Number, default: 0, min: 0 },
  },
  { _id: false }
);

const HistorySchema = new mongoose.Schema(
  {
    action: { type: String, required: true },
    by_type: { type: String, default: "system" },
    by_id: { type: mongoose.Schema.Types.ObjectId, default: null },
    note: { type: String, default: "" },
    data: { type: mongoose.Schema.Types.Mixed, default: null },
    at: { type: Date, default: Date.now },
  },
  { _id: false }
);

const CustomerSubscriptionSchema = new mongoose.Schema(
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
      index: true,
    },
    customer_vehicle_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "CustomerVehicle",
      required: true,
    },
    plan_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "SubscriptionPlan",
      required: true,
    },
    planCode: { type: String, default: "", trim: true },
    planName: { type: String, default: "", trim: true },
    /** The plan's Arabic name when it was bought ("" = show planName). */
    planNameAr: { type: String, default: "", trim: true },
    /** The plan's category when it was bought (see SubscriptionPlan.category). */
    category: { type: String, default: "general", trim: true, lowercase: true },
    interval: { type: String, enum: ["month", "year"], required: true },
    durationMonths: { type: Number, required: true, min: 1 },
    priceQar: { type: Number, required: true, min: 0 },
    /** The currency priceQar is in. The field keeps its old name; the
     *  amount is in the market's own currency. */
    currency: { type: String, default: "QAR" },
    discountPercent: { type: Number, default: 0, min: 0, max: 100 },
    included: { type: Array, default: [] },
    eligibleServiceTypes: { type: [String], default: [] },
    status: {
      type: String,
      // paid_duplicate: the customer paid, but the vehicle already had an
      // active membership — a refund case is opened instead of activating.
      enum: ["pending_payment", "active", "expired", "cancelled", "paid_duplicate"],
      default: "pending_payment",
      index: true,
    },
    startDate: { type: Date, default: null },
    endDate: { type: Date, default: null },
    usage: { type: [UsageSchema], default: [] },
    skipcash: {
      payment_id: { type: String, default: "" },
      pay_url: { type: String, default: "" },
      transaction_id: { type: String, default: "" },
      status_id: { type: Number, default: null },
      visa_id: { type: String, default: "" },
      amount: { type: String, default: "" },
      created_at: { type: Date, default: null },
      /** SkipCash recurring plan id; later instalments arrive with this. */
      recurring_subscription_id: { type: String, default: "" },
      recurring_cancelled_at: { type: Date, default: null },
    },
    // app: bought by the customer in the app. admin: given by staff.
    // technician: sold by a technician from their app (see `sale`).
    source: { type: String, enum: ["app", "admin", "technician"], default: "app" },
    /**
     * Filled only for a package a technician sold (source "technician"):
     * who sold it, how the customer paid, and where the money is.
     * See clicks-shared/services/packageSales.js.
     */
    sale: {
      /** Shown as PKG-00012; the customer writes it on a Fawran transfer. */
      number: { type: Number, default: null },
      sold_by: { type: mongoose.Schema.Types.ObjectId, ref: "Technician", default: null },
      sold_by_name: { type: String, default: "" },
      /** The job it was sold during, when the technician chose one. */
      job_id: { type: mongoose.Schema.Types.ObjectId, ref: "Job", default: null },
      job_reference: { type: String, default: "" },
      /** cash / card (machine): paid to the technician. fawran: sent to the
       *  company, finance confirms. (No payment link since 7 Dec 2026.) */
      method: { type: String, enum: ["", "cash", "card", "fawran"], default: "" },
      /** Card machine receipt number, or the Fawran reference. */
      reference: { type: String, default: "", maxlength: 80 },
      /** The customer's receipt text: when it went out (claimed once). */
      sms_sent_at: { type: Date, default: null },
      sms_count: { type: Number, default: 0 },
      sms_lang: { type: String, default: "" },
      /** Fawran only: waiting until finance says the transfer arrived. */
      finance_status: {
        type: String,
        enum: ["", "waiting", "confirmed", "rejected"],
        default: "",
      },
      finance_by: { type: mongoose.Schema.Types.ObjectId, ref: "FinanceUser", default: null },
      finance_by_name: { type: String, default: "" },
      finance_at: { type: Date, default: null },
      finance_note: { type: String, default: "", maxlength: 500 },
      /** Cash sales: what went onto the technician's cash balance. */
      cash_credited: { type: Number, default: 0 },
      /** Cash sales: the settlement whose "Package sale" line this is. */
      settlement_id: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "TechnicianSettlement",
        default: null,
      },
    },
    /** Snapshot of the plan flag; null means "follow the plan". */
    coversEmergency: { type: Boolean, default: null },
    /** Granted by an admin without payment. */
    comp: { type: Boolean, default: false },
    cancel_at_period_end: { type: Boolean, default: false },
    cancel_requested_at: { type: Date, default: null },
    cancelled_at: { type: Date, default: null },
    /** e.g. customer_request, account_deleted, admin, superseded */
    cancel_reason: { type: String, default: "" },
    cancelled_by: {
      type: { type: String, default: "" },
      id: { type: mongoose.Schema.Types.ObjectId, default: null },
    },
    paid_at: { type: Date, default: null },
    refunded_amount: { type: Number, default: 0, min: 0 },
    history: { type: [HistorySchema], default: [] },
  },
  { timestamps: true }
);

// One live package per category per car: a wash package and a maintenance
// package can run side by side, two wash packages cannot. (It was one per
// car, index "active_membership_per_vehicle"; a database that still has that
// index needs scripts/migrate-package-categories.js.)
CustomerSubscriptionSchema.index(
  { customer_vehicle_id: 1, category: 1 },
  {
    unique: true,
    name: "active_package_per_vehicle_category",
    partialFilterExpression: { status: "active" },
  }
);
CustomerSubscriptionSchema.index(
  { "skipcash.payment_id": 1 },
  { sparse: true }
);
CustomerSubscriptionSchema.index(
  { "skipcash.recurring_subscription_id": 1 },
  { sparse: true }
);
CustomerSubscriptionSchema.index({ customer_id: 1, status: 1 });
// A technician's own sales, newest first (My package sales, finance report).
CustomerSubscriptionSchema.index(
  { "sale.sold_by": 1, createdAt: -1 },
  { partialFilterExpression: { source: "technician" }, name: "technician_sales" }
);

CustomerSubscriptionSchema.methods.resolveStatus = function resolveStatus(
  now = new Date()
) {
  if (
    this.status === "cancelled" ||
    this.status === "pending_payment" ||
    this.status === "paid_duplicate"
  ) {
    return this.status;
  }
  if (this.endDate && new Date(this.endDate) < now) return "expired";
  return this.status;
};

// Inside a market, every query on this model only sees that market's rows.
CustomerSubscriptionSchema.plugin(require("./plugins/countryScope"));

module.exports = mongoose.model(
  "CustomerSubscription",
  CustomerSubscriptionSchema
);
