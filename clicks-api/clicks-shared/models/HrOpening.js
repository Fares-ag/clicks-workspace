/** A job HR is hiring for. */
const mongoose = require("mongoose");

const HrOpeningSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true },
    team: { type: String, default: "", trim: true },
    kind: { type: String, enum: ["technician", "office"], default: "office" },
    seats: { type: Number, default: 1, min: 1 },
    // What the job pays, per month. Read only by HR logins that may see pay.
    salaryFrom: { type: Number, default: 0, min: 0, select: false },
    salaryTo: { type: Number, default: 0, min: 0, select: false },
    status: { type: String, enum: ["open", "closed"], default: "open" },
    note: { type: String, default: "" },
  },
  { timestamps: true }
);

// The market this row belongs to. Inside a market every query only sees that
// market's rows, and a new row is given that market.
HrOpeningSchema.add({ countryCode: { type: String, index: true } });
HrOpeningSchema.plugin(require("./plugins/countryScope"), { stamp: true });

module.exports = mongoose.model("HrOpening", HrOpeningSchema);
