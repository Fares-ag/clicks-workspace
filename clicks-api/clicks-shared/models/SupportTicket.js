const mongoose = require("mongoose");

const SupportTicketSchema = new mongoose.Schema({
  /** The market this row belongs to (see models/Country.js). Rows from
   *  before markets have no value and are read as "QA". */
  countryCode: { type: String, default: "QA", index: true },
  customer_id: { type: mongoose.Schema.Types.ObjectId, ref: "Customer", required: true },
  job_id: { type: mongoose.Schema.Types.ObjectId, ref: "Job" },
  issue_type: { type: String, required: true },
  description: { type: String, required: true },
  status: { type: String, enum: ["open", "in_progress", "resolved", "closed"], default: "open" },
  admin_response: { type: String },
  created_at: { type: Date, default: Date.now },
  updated_at: { type: Date }
});

// Inside a market, every query on this model only sees that market's rows.
SupportTicketSchema.plugin(require("./plugins/countryScope"));

module.exports = mongoose.model("SupportTicket", SupportTicketSchema);
