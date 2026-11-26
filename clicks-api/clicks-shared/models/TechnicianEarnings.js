const mongoose = require("mongoose");

const TechnicianEarningsSchema = new mongoose.Schema({
  technician_id: { type: mongoose.Schema.Types.ObjectId, ref: "Technician", required: true },
  total_earned: { type: Number, default: 0 },
  cash_balance: { type: Number, default: 0 },
  weekly_earnings: [
    {
      week_start: Date,
      week_end: Date,
      amount: Number,
      jobs_completed: Number,
      jobs_rejected: Number,
      jobs_cancelled: Number,
      hours_online: Number
    }
  ],
  performance: {
    total_completed_jobs: { type: Number, default: 0 },
    total_rejected_jobs: { type: Number, default: 0 },
    total_cancelled_jobs: { type: Number, default: 0 }
  },
  updated_at: { type: Date, default: Date.now }
});

// The technician's own market. There is one row per technician, found by
// technician_id whoever is asking (a customer cancelling, a sweeper), so the
// market is taken from the technician when the row is first made, and only
// reads are narrowed: a write can never miss the row and start a second one.
TechnicianEarningsSchema.add({ countryCode: { type: String, index: true } });
TechnicianEarningsSchema.plugin(require("./plugins/countryScope"), { readsOnly: true });
TechnicianEarningsSchema.pre(
  ["findOneAndUpdate", "updateOne"],
  async function stampNewRowWithTechnicianMarket() {
    if (!this.getOptions().upsert) return;
    const update = this.getUpdate();
    if (!update || Array.isArray(update)) return;
    if (update.$set?.countryCode || update.$setOnInsert?.countryCode) return;
    const technicianId = this.getQuery().technician_id;
    if (!technicianId) return;
    const { marketOfTechnician } = require("../services/eventMarket");
    update.$setOnInsert = {
      ...(update.$setOnInsert || {}),
      countryCode: await marketOfTechnician(technicianId),
    };
  }
);

module.exports = mongoose.model("TechnicianEarnings", TechnicianEarningsSchema);
