const mongoose = require("mongoose");

const CategoryTermsSchema = new mongoose.Schema(
  {
    /** Our share of the seller's price, per cent. */
    sharePct: { type: Number, default: 10, min: 0, max: 100 },
    /** What the customer pays for fitting (per tyre for tyres). */
    fittingFee: { type: Number, default: 0, min: 0 },
    /** The category can be ordered with fitting at all. */
    fittingOffered: { type: Boolean, default: true },
  },
  { _id: false }
);

/**
 * Sanad Parts: the shop's figures and rules, one row per country
 * (services/shopSettings.js makes the row with the starting values). Every
 * number here is the owner's to change from the admin Shop section; the cost
 * figures are guesses until real costs are known (owner, 19 Dec 2026).
 */
const ShopSettingsSchema = new mongoose.Schema(
  {
    countryCode: { type: String, required: true, unique: true },
    /** Our share when a category sets none. */
    commissionPct: { type: Number, default: 10, min: 0, max: 100 },
    categories: {
      battery: { type: CategoryTermsSchema, default: () => ({ sharePct: 10, fittingFee: 60 }) },
      tyre: { type: CategoryTermsSchema, default: () => ({ sharePct: 8, fittingFee: 25 }) },
      oil: { type: CategoryTermsSchema, default: () => ({ sharePct: 12, fittingFee: 80 }) },
      part: { type: CategoryTermsSchema, default: () => ({ sharePct: 10, fittingFee: 60 }) },
    },
    /** Charged to the customer on every order, delivery or fitting. */
    deliveryFee: { type: Number, default: 25, min: 0 },
    /** What an order costs us, for the margin on the Settings page. */
    costs: {
      cardFeePct: { type: Number, default: 2.5, min: 0, max: 100 },
      technicianPerFitting: { type: Number, default: 40, min: 0 },
      deliveryToUs: { type: Number, default: 20, min: 0 },
      supportPerOrder: { type: Number, default: 5, min: 0 },
    },
    /** What happens on its own. */
    rules: {
      /** A reminder goes to the seller when it has not marked the order ready after this many minutes. */
      remindSellerAfterMin: { type: Number, default: 20, min: 1 },
      /** The order is offered to another seller after this many minutes. */
      moveOrderAfterMin: { type: Number, default: 45, min: 1 },
      /** A seller's payout waits while it has an open claim. */
      holdPayoutWhileClaim: { type: Boolean, default: true },
      /** Charged when a customer cancels after the part was collected. */
      cancellationFee: { type: Number, default: 0, min: 0 },
    },
    payouts: {
      /** 0 = Sunday. */
      dayOfWeek: { type: Number, default: 0, min: 0, max: 6 },
      /** A seller is paid this many days after the customer has the part. */
      daysAfterDelivery: { type: Number, default: 2, min: 0 },
      /** A claim must be opened within this many days of delivery. */
      claimWindowDays: { type: Number, default: 7, min: 0 },
    },
    /** The years the car list covers, when a model names no years of its own. */
    cars: {
      yearFrom: { type: Number, default: 2005 },
      yearTo: { type: Number, default: () => new Date().getFullYear() + 1 },
    },
    /** Shown on the store: the shop's phone and the e-commerce licence, once there is one. */
    store: {
      phone: { type: String, default: "" },
      licenceNumber: { type: String, default: "" },
      commercialRegistration: { type: String, default: "" },
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model("ShopSettings", ShopSettingsSchema);
