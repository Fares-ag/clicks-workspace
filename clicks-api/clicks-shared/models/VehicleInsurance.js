const mongoose = require("mongoose");

const VehicleInsuranceSchema = new mongoose.Schema(
  {
    /** The market this row belongs to (see models/Country.js). Rows from
     *  before markets have no value and are read as "QA". */
    countryCode: { type: String, default: "QA", index: true },
    make: { type: mongoose.Schema.Types.ObjectId, ref: "VehicleMake", required: true },
    model: { type: mongoose.Schema.Types.ObjectId, ref: "VehicleModel", required: true },
    year: { type: Number, required: true },
    color: { type: String, required: true },
    plateNumber: { type: String, required: true, unique: true },
    vinNumber: { type: String, required: true, unique: true },
    clientName: { type: String, required: true },
    phoneNumber: { type: String, required: true },
    subscriptionType: {
      type: String,
      required: true,
      enum: ["Full Coverage", "Liability Only"]
    },
    startDate: { type: Date, required: true },
    endDate: { type: Date, required: true },
    status: {
      type: String,
      required: true,
      enum: ["Active", "Inactive"]
    }
  },
  { timestamps: true }
);

// Inside a market, every query on this model only sees that market's rows.
VehicleInsuranceSchema.plugin(require("./plugins/countryScope"));

module.exports = mongoose.model("VehicleInsurance", VehicleInsuranceSchema);
