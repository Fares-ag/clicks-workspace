const mongoose = require("mongoose");

const VehicleSchema = new mongoose.Schema(
  {
    /** The market this row belongs to (see models/Country.js). Rows from
     *  before markets have no value and are read as "QA". */
    countryCode: { type: String, default: "QA", index: true },
    make: { type: mongoose.Schema.Types.ObjectId, ref: "VehicleMake", required: true },
    model: { type: mongoose.Schema.Types.ObjectId, ref: "VehicleModel", required: true },
    type: { type: mongoose.Schema.Types.ObjectId, ref: "VehicleType" },
    year: { type: Number, required: true },
    plateNumber: { type: String, required: true, unique: true },
    vinNumber: { type: String, required: true, unique: true },
    color: { type: String, required: true },
    vehicleImage: { type: String },
    estimaraFront: { type: String },
    estimaraBack: { type: String },
    estimaraExpiration: { type: Date },
    assignedTechnician: { type: mongoose.Schema.Types.ObjectId, ref: "Technician" },
    isActive: { type: Boolean, default: true }
  },
  { timestamps: true }
);

// Inside a market, every query on this model only sees that market's rows.
VehicleSchema.plugin(require("./plugins/countryScope"));

module.exports = mongoose.model("Vehicle", VehicleSchema);
