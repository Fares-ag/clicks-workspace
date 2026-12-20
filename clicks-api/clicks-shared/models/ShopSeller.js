const mongoose = require("mongoose");

/**
 * Sanad Parts: a company that sells batteries, tyres, oil or spare parts on
 * the shop (19 Dec 2026). The shop holds no stock: the seller keeps the
 * parts, prepares each order, and either its own courier delivers it or a
 * Sanad RSA technician collects and fits it (models/ShopOrder.js).
 *
 * It is not a Business (which sends us customers) and not an Insurer. For
 * finance it may be linked to a Vendor, so what Sanad owes it or it owes
 * Sanad is settled where other suppliers are.
 */
const ShopSellerSchema = new mongoose.Schema(
  {
    countryCode: { type: String, index: true },
    name: { type: String, required: true, trim: true, maxlength: 200 },
    nameAr: { type: String, default: "", trim: true, maxlength: 200 },
    contactPerson: { type: String, default: "", trim: true, maxlength: 120 },
    phone: { type: String, default: "", trim: true },
    email: { type: String, default: "", trim: true, lowercase: true },
    /** Where a technician collects from: the address, and the pin when known. */
    address: {
      text: { type: String, default: "", trim: true, maxlength: 400 },
      lat: { type: Number, default: null },
      lng: { type: Number, default: null },
    },
    /** True: it delivers "delivery only" orders with its own courier. */
    hasCourier: { type: Boolean, default: true },
    /** What it sells: battery, tyre, oil, part (models/ShopProduct.js). */
    categories: { type: [String], default: [] },
    /**
     * Our share of this seller's prices, per cent. null: the category's
     * share from the shop settings (models/ShopSettings.js).
     */
    commissionPct: { type: Number, default: null, min: 0, max: 100 },
    /**
     * new: added, no order yet; active: selling; paused: its products are
     * hidden until it is active again (late too often, a dispute, its choice).
     */
    status: { type: String, enum: ["new", "active", "paused"], default: "new", index: true },
    /**
     * A new seller's products go live only once Sanad approves each one.
     * On: its products go live as soon as it adds them.
     */
    autoApprove: { type: Boolean, default: false },
    /** The finance vendor row this seller is settled through, once finance made one. */
    vendor_id: { type: mongoose.Schema.Types.ObjectId, ref: "Vendor", default: null },
    logo: { type: String, default: "" },
    notes: { type: String, default: "", maxlength: 2000 },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "Admin", default: null },
  },
  { timestamps: true }
);

ShopSellerSchema.index({ countryCode: 1, name: 1 });

// Inside a market, every query only sees that market's sellers, and a new
// seller is given that market.
ShopSellerSchema.plugin(require("./plugins/countryScope"), { stamp: true });

module.exports = mongoose.model("ShopSeller", ShopSellerSchema);
