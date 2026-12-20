const mongoose = require("mongoose");

/** What the shop sells. "part" is any spare part that is not one of the others. */
const SHOP_CATEGORIES = ["battery", "tyre", "oil", "part"];

/** Which cars a product fits: one row per make + model + year range. */
const FitSchema = new mongoose.Schema(
  {
    makeId: { type: mongoose.Schema.Types.ObjectId, ref: "VehicleMake", required: true },
    modelId: { type: mongoose.Schema.Types.ObjectId, ref: "VehicleModel", required: true },
    /** The make and model as named when the row was saved, for lists and sheets. */
    makeName: { type: String, default: "" },
    modelName: { type: String, default: "" },
    /** Inclusive. null: every year the car list covers. */
    yearFrom: { type: Number, default: null },
    yearTo: { type: Number, default: null },
  },
  { _id: false }
);

/**
 * Sanad Parts: one product of one seller (19 Dec 2026). The seller sets the
 * price, the warranty and the stock; Sanad approves it before it shows; a
 * product returned as a wrong fit is switched off for that car.
 */
const ShopProductSchema = new mongoose.Schema(
  {
    countryCode: { type: String, index: true },
    seller_id: { type: mongoose.Schema.Types.ObjectId, ref: "ShopSeller", required: true, index: true },
    category: { type: String, enum: SHOP_CATEGORIES, required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 200 },
    nameAr: { type: String, default: "", trim: true, maxlength: 200 },
    brand: { type: String, default: "", trim: true, maxlength: 100 },
    partNumber: { type: String, default: "", trim: true, maxlength: 80 },
    /** original: the car maker's part or an equal; standard: a cheaper make. */
    quality: { type: String, enum: ["original", "standard"], default: "standard" },
    warrantyMonths: { type: Number, default: 0, min: 0, max: 120 },
    /** The seller's price, before our share. Prices are in the market's currency. */
    price: { type: Number, required: true, min: 0 },
    /** A lower price for now; null: none. */
    salePrice: { type: Number, default: null, min: 0 },
    stock: { type: Number, default: 0, min: 0 },
    photos: { type: [String], default: [] },
    description: { type: String, default: "", maxlength: 4000 },
    descriptionAr: { type: String, default: "", maxlength: 4000 },
    /**
     * Figures that matter per category: a battery's ampere-hours, cold
     * cranking amps and size group; a tyre's width, profile and rim; an
     * oil's grade and litres. Free keys, shown as given.
     */
    specs: { type: mongoose.Schema.Types.Mixed, default: {} },
    /**
     * cars: the rows below; tyre_size: any car on that tyre size (specs.width,
     * specs.profile, specs.rim); universal: every car (oil, accessories).
     */
    fitmentMode: { type: String, enum: ["cars", "tyre_size", "universal"], default: "cars" },
    fits: { type: [FitSchema], default: [] },
    /** Cars this product was returned from as a wrong fit: hidden for them. */
    excluded: { type: [FitSchema], default: [] },
    /** Rows of the seller's sheet that matched no car on our list, kept for the seller to fix. */
    unmatchedRows: { type: [String], default: [] },
    /**
     * draft: the seller is still filling it in; pending: sent to Sanad;
     * live: on the shop; off: hidden by the seller or Sanad; rejected: Sanad
     * refused it, with the reason.
     */
    status: { type: String, enum: ["draft", "pending", "live", "off", "rejected"], default: "draft", index: true },
    rejectReason: { type: String, default: "", maxlength: 500 },
    approvedAt: { type: Date, default: null },
    approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: "Admin", default: null },
    /** Counted so the store can show a seller's best sellers. */
    soldCount: { type: Number, default: 0 },
    /** Returns as a wrong fit or a faulty part. */
    returnCount: { type: Number, default: 0 },
  },
  { timestamps: true }
);

ShopProductSchema.index({ seller_id: 1, status: 1 });
ShopProductSchema.index({ countryCode: 1, category: 1, status: 1 });
ShopProductSchema.index({ "fits.makeId": 1, "fits.modelId": 1 });
ShopProductSchema.index({ name: "text", partNumber: "text", brand: "text" });

ShopProductSchema.plugin(require("./plugins/countryScope"), { stamp: true });

module.exports = mongoose.model("ShopProduct", ShopProductSchema);
module.exports.SHOP_CATEGORIES = SHOP_CATEGORIES;
