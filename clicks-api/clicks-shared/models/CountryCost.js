const mongoose = require("mongoose");

/**
 * A running cost of one country for one month that is not a job's cost and
 * not a technician's expense: rent, salaries, fuel for the pool, software.
 * Head office writes them; the Financials page takes them off gross profit.
 * Amounts are in the country's own currency.
 */
const CATEGORIES = ["rent", "salaries", "fuel", "vehicles", "marketing", "software", "other"];

const CountryCostSchema = new mongoose.Schema(
  {
    // The country's own calendar month, "2026-11".
    month: { type: String, required: true, match: /^\d{4}-(0[1-9]|1[0-2])$/, index: true },
    category: { type: String, enum: CATEGORIES, required: true },
    amount: { type: Number, required: true, min: 0 },
    note: { type: String, default: "", trim: true, maxlength: 200 },
    created_by: { type: mongoose.Schema.Types.ObjectId, ref: "Admin", default: null },
    created_by_name: { type: String, default: "" },
  },
  { timestamps: true }
);

CountryCostSchema.add({ countryCode: { type: String, index: true } });
CountryCostSchema.index({ countryCode: 1, month: 1 });
// Inside a country, every query on this model only sees that country's rows,
// and a new row is given that country.
CountryCostSchema.plugin(require("./plugins/countryScope"), { stamp: true });

const CountryCost = mongoose.model("CountryCost", CountryCostSchema);
CountryCost.CATEGORIES = CATEGORIES;

module.exports = CountryCost;
