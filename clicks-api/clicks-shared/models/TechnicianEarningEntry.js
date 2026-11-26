const mongoose = require("mongoose");

const TechnicianEarningEntrySchema = new mongoose.Schema({
  technician_id: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Technician",
    required: true,
    index: true,
  },
  job_id: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Job",
    required: true,
    unique: true,
  },
  amount: { type: Number, required: true },
  /**
   * True once this entry's amount has been applied to TechnicianEarnings.
   * The row alone only proves intent — `applied` is what makes a retry safe:
   * unset means a previous attempt died before moving the aggregates.
   */
  applied: { type: Boolean, default: false },
  applied_at: { type: Date, default: null },
  created_at: { type: Date, default: Date.now },
});

// The technician's own market (see TechnicianEarnings.js): taken from the
// technician when the entry is written; only reads are narrowed.
TechnicianEarningEntrySchema.add({ countryCode: { type: String, index: true } });
TechnicianEarningEntrySchema.plugin(require("./plugins/countryScope"), { readsOnly: true });
TechnicianEarningEntrySchema.pre("save", async function stampWithTechnicianMarket() {
  if (!this.isNew || this.countryCode || !this.technician_id) return;
  const { marketOfTechnician } = require("../services/eventMarket");
  this.countryCode = await marketOfTechnician(this.technician_id);
});

module.exports = mongoose.model("TechnicianEarningEntry", TechnicianEarningEntrySchema);
