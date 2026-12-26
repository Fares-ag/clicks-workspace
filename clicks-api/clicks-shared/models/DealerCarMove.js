const mongoose = require("mongoose");

/**
 * A car a Sanad driver moves for a dealership (services/dealerCars.js): the
 * repaired car back to its owner ("return"), or a hire car out to them
 * ("hire_out"). Booked on the portal as a lead; dispatch turns it into a
 * job. It is never a covered visit: the lead and the job carry `dealerMove`
 * instead of `insurer`. `state` is read from that lead and job.
 */
const DealerCarMoveSchema = new mongoose.Schema(
  {
    countryCode: { type: String, default: "QA", index: true },
    insurer_id: { type: mongoose.Schema.Types.ObjectId, ref: "Insurer", required: true },
    kind: { type: String, enum: ["return", "hire_out"], required: true },
    case_job_id: { type: mongoose.Schema.Types.ObjectId, ref: "Job", required: true },
    hire_id: { type: mongoose.Schema.Types.ObjectId, ref: "HireCar", default: null },
    caseNumber: { type: String, default: "" },
    branch_id: { type: mongoose.Schema.Types.ObjectId, ref: "DealerBranch", default: null },
    plate: { type: String, default: "", maxlength: 40 },
    car: { type: String, default: "", maxlength: 200 },
    from: { type: String, default: "", maxlength: 400 },
    to: { type: String, default: "", maxlength: 400 },
    contactName: { type: String, default: "", maxlength: 120 },
    contactPhone: { type: String, default: "", maxlength: 40 },
    planned_at: { type: Date, default: null },
    /** On a return: the driver brings the hire car back to the service centre. */
    collectHire: { type: Boolean, default: false },
    note: { type: String, default: "", maxlength: 200 },
    lead_id: { type: mongoose.Schema.Types.ObjectId, ref: "Lead", default: null },
    job_id: { type: mongoose.Schema.Types.ObjectId, ref: "Job", default: null },
    state: { type: String, enum: ["booked", "assigned", "on_the_way", "with_driver", "delivered", "cancelled"], default: "booked" },
    delivered_at: { type: Date, default: null },
    cancelled_at: { type: Date, default: null },
    cancelledBy: { type: String, enum: ["", "dealer", "office"], default: "" },
    created_by_name: { type: String, default: "", maxlength: 120 },
  },
  { timestamps: true }
);

DealerCarMoveSchema.index({ insurer_id: 1, state: 1, createdAt: -1 });
DealerCarMoveSchema.index({ insurer_id: 1, case_job_id: 1 });

DealerCarMoveSchema.plugin(require("./plugins/countryScope"));

module.exports = mongoose.model("DealerCarMove", DealerCarMoveSchema);
