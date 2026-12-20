const mongoose = require("mongoose");

// Finance-owned supplier directory. Vendors are created and maintained from the
// finance portal only (no admin-console CRUD) and are referenced by the
// per-job finance_extra_costs rows, so deletion is soft (isActive=false).
const VendorSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    // The same supplier's name in Arabic, as technicians know it (owner,
    // 9 Dec 2026). The technician app's vendor list searches both names.
    nameAr: { type: String, default: "", trim: true, maxlength: 200 },
    category: { type: String, default: "" },
    contactPerson: { type: String, default: "" },
    phone: { type: String, default: "" },
    email: { type: String, default: "", lowercase: true, trim: true },
    // Where finance sends this supplier's money: a Fawran number or name,
    // or bank details (owner, 9 Dec 2026). Shown beside a money request.
    transferDetails: { type: String, default: "", trim: true, maxlength: 200 },
    notes: { type: String, default: "", maxlength: 1000 },
    /**
     * A company that tows for us. Its drivers have technician accounts linked
     * to it (Technician.partner_vendor_id); each tow they complete is recorded
     * as a purchase from this vendor at `towRate`.
     */
    isTowPartner: { type: Boolean, default: false },
    towRate: { type: Number, default: 0, min: 0 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

// finance vendors list: name search / alphabetical sort
VendorSchema.index({ name: 1 });
// finance vendors list default: { isActive: true } sorted by name
VendorSchema.index({ isActive: 1, name: 1 });

// The market this row belongs to: the finance portal that keeps this supplier.
// Rows from before markets have none and are Qatar's.
VendorSchema.add({ countryCode: { type: String, index: true } });
// Inside a market, every query on this model only sees that market's rows,
// and a new row is given that market.
VendorSchema.plugin(require("./plugins/countryScope"), { stamp: true });

module.exports = mongoose.model("Vendor", VendorSchema);
