const mongoose = require("mongoose");

/**
 * The life of an order, in order. One order has one seller: a cart with
 * parts from two sellers becomes two orders.
 *
 *   new               placed; the seller has not seen it yet
 *   preparing         the seller accepted it and is getting the part ready
 *   ready             the part waits at the seller (label printed, pickup code shown)
 *   collected         a Sanad RSA technician has it (fitting orders)
 *   out_for_delivery  the seller's courier has it (delivery-only orders)
 *   delivered         handed to the customer (delivery only)
 *   fitted            fitted by the technician
 *   completed         closed: paid and settled
 *   cancelled         by the customer, the seller or Sanad
 */
const ORDER_STATUSES = [
  "new",
  "preparing",
  "ready",
  "collected",
  "out_for_delivery",
  "delivered",
  "fitted",
  "completed",
  "cancelled",
];

/**
 * Why an order is on the "needs attention" list. cannot_supply: the seller
 * said, in the seller centre, that it cannot supply the part.
 */
const ATTENTION_KINDS = ["late", "wrong_part", "claim", "cancelled_after_pickup", "cannot_supply"];

const ItemSchema = new mongoose.Schema(
  {
    product_id: { type: mongoose.Schema.Types.ObjectId, ref: "ShopProduct", required: true },
    name: { type: String, required: true },
    partNumber: { type: String, default: "" },
    category: { type: String, required: true },
    /** What the customer pays per unit: the sale price when there is one. */
    unitPrice: { type: Number, required: true, min: 0 },
    qty: { type: Number, default: 1, min: 1 },
    /** Our share of this line, per cent, as it was when the order was placed. */
    commissionPct: { type: Number, default: 0 },
    /** The fitting fee for this line (per unit for tyres), 0 for delivery only. */
    fittingFee: { type: Number, default: 0 },
  },
  { _id: false }
);

const EventSchema = new mongoose.Schema(
  {
    at: { type: Date, default: Date.now },
    status: { type: String, default: "" },
    /** admin | seller | technician | customer | system */
    by: { type: String, default: "system" },
    byId: { type: String, default: "" },
    note: { type: String, default: "" },
  },
  { _id: false }
);

/**
 * Sanad Parts: one customer's order from one seller (19 Dec 2026).
 * Money: cash at first. "Delivery only": the seller's courier collects the
 * cash, keeps it, and owes Sanad the commission. "Deliver and fit": the
 * technician collects the whole amount, settles it through the finance cash
 * box, and Sanad owes the seller the parts minus the commission.
 */
const ShopOrderSchema = new mongoose.Schema(
  {
    countryCode: { type: String, index: true },
    /** SH-1042: shown to the customer, the seller and the technician. */
    number: { type: String, required: true, unique: true },
    seller_id: { type: mongoose.Schema.Types.ObjectId, ref: "ShopSeller", required: true, index: true },
    /** website | app | office | technician */
    source: { type: String, default: "office" },
    customer: {
      name: { type: String, default: "", trim: true, maxlength: 120 },
      phone: { type: String, default: "", trim: true },
      email: { type: String, default: "", trim: true, lowercase: true },
      /** The app account, when the order came from a signed-in customer. */
      customer_id: { type: mongoose.Schema.Types.ObjectId, ref: "Customer", default: null },
    },
    car: {
      makeId: { type: mongoose.Schema.Types.ObjectId, ref: "VehicleMake", default: null },
      modelId: { type: mongoose.Schema.Types.ObjectId, ref: "VehicleModel", default: null },
      makeName: { type: String, default: "" },
      modelName: { type: String, default: "" },
      year: { type: Number, default: null },
      plate: { type: String, default: "", trim: true },
    },
    items: { type: [ItemSchema], default: [] },
    /** delivery: the seller's courier; fitting: a Sanad RSA technician collects and fits. */
    mode: { type: String, enum: ["delivery", "fitting"], required: true, index: true },
    deliveryFee: { type: Number, default: 0 },
    address: {
      text: { type: String, default: "", trim: true, maxlength: 400 },
      zone: { type: String, default: "" },
      street: { type: String, default: "" },
      building: { type: String, default: "" },
      lat: { type: Number, default: null },
      lng: { type: Number, default: null },
    },
    /** When the customer wants it: a day and a window. */
    slot: {
      date: { type: String, default: "" }, // YYYY-MM-DD
      from: { type: String, default: "" }, // HH:MM
      to: { type: String, default: "" },
    },
    totals: {
      parts: { type: Number, default: 0 },
      fitting: { type: Number, default: 0 },
      delivery: { type: Number, default: 0 },
      total: { type: Number, default: 0 },
      /** Our share of the parts. */
      commission: { type: Number, default: 0 },
      /** What the seller gets for the parts: parts minus commission. */
      sellerPayout: { type: Number, default: 0 },
    },
    payment: {
      /** cash_on_delivery: the courier collects; cash_to_technician; card (later). */
      method: { type: String, enum: ["cash_on_delivery", "cash_to_technician", "card"], required: true },
      status: { type: String, enum: ["unpaid", "paid", "refunded"], default: "unpaid" },
      paidAt: { type: Date, default: null },
      refundedAt: { type: Date, default: null },
      /** Who holds the cash: seller | technician | sanad. */
      heldBy: { type: String, default: "" },
    },
    status: { type: String, enum: ORDER_STATUSES, default: "new", index: true },
    /** The seller must mark it ready by then, or it is late (shop settings). */
    readyBy: { type: Date, default: null },
    readyAt: { type: Date, default: null },
    /** Six characters the technician or courier shows at pickup. */
    pickupCode: { type: String, default: "" },
    /** The Sanad RSA job that collects and fits (fitting orders). */
    job_id: { type: mongoose.Schema.Types.ObjectId, ref: "Job", default: null },
    technician_id: { type: mongoose.Schema.Types.ObjectId, ref: "Technician", default: null },
    /** Why it is on the "needs attention" list; null: nothing wrong. */
    attention: {
      kind: { type: String, enum: [...ATTENTION_KINDS, null], default: null },
      since: { type: Date, default: null },
      note: { type: String, default: "" },
      resolvedAt: { type: Date, default: null },
    },
    claim: {
      reason: { type: String, default: "" },
      photos: { type: [String], default: [] },
      openedAt: { type: Date, default: null },
      resolution: { type: String, default: "" }, // replaced | refunded | refused
      resolvedAt: { type: Date, default: null },
    },
    cancellation: {
      reason: { type: String, default: "" },
      by: { type: String, default: "" },
      at: { type: Date, default: null },
      /** Charged to the customer when the part was already collected. */
      fee: { type: Number, default: 0 },
    },
    /** The seller's payout for this order (fitting orders, where Sanad holds the cash). */
    payout: {
      status: { type: String, enum: ["pending", "held", "paid", "none"], default: "pending" },
      heldReason: { type: String, default: "" },
      paidAt: { type: Date, default: null },
      reference: { type: String, default: "" },
    },
    /**
     * Sanad's share of a delivery-only order, which the seller's courier
     * collected with the rest of the cash: due once delivered, paid when the
     * seller has handed it to Sanad.
     */
    commissionDue: {
      status: { type: String, enum: ["none", "due", "paid"], default: "none" },
      paidAt: { type: Date, default: null },
      reference: { type: String, default: "" },
    },
    /** The seller this order was moved from, when Sanad sent it to another. */
    movedFrom: { type: mongoose.Schema.Types.ObjectId, ref: "ShopSeller", default: null },
    events: { type: [EventSchema], default: [] },
    note: { type: String, default: "", maxlength: 1000 },
  },
  { timestamps: true }
);

ShopOrderSchema.index({ countryCode: 1, status: 1, createdAt: -1 });
ShopOrderSchema.index({ countryCode: 1, "attention.kind": 1 });
ShopOrderSchema.index({ "customer.phone": 1, createdAt: -1 });

ShopOrderSchema.plugin(require("./plugins/countryScope"), { stamp: true });

module.exports = mongoose.model("ShopOrder", ShopOrderSchema);
module.exports.ORDER_STATUSES = ORDER_STATUSES;
module.exports.ATTENTION_KINDS = ATTENTION_KINDS;
