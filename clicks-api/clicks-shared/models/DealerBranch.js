const mongoose = require("mongoose");

/**
 * A dealership's showroom or service centre (services/dealerCover.js).
 *
 * A showroom is where cars are sold: its Sales logins enrol cars there and
 * see that showroom's cars. A service centre is where covered cars are towed:
 * dispatch is offered the nearest active one serving the car's brand, and its
 * After-sales logins see the cars on their way in.
 */
const DealerBranchSchema = new mongoose.Schema(
  {
    countryCode: { type: String, default: "QA", index: true },
    insurer_id: { type: mongoose.Schema.Types.ObjectId, ref: "Insurer", required: true, index: true },
    type: { type: String, enum: ["showroom", "service_centre"], required: true },
    name: { type: String, required: true, trim: true, maxlength: 160 },
    address: { type: String, default: "", trim: true, maxlength: 400 },
    location: {
      lat: { type: Number, default: null, min: -90, max: 90 },
      lng: { type: Number, default: null, min: -180, max: 180 },
    },
    /** Brands it sells or services; empty: every brand. */
    brands: { type: [String], default: [] },
    /** Opening hours as written ("Sat to Thu 7:00 to 19:00"). */
    hours: { type: String, default: "", trim: true, maxlength: 200 },
    phone: { type: String, default: "", trim: true, maxlength: 40 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

DealerBranchSchema.index({ insurer_id: 1, type: 1, isActive: 1 });

DealerBranchSchema.plugin(require("./plugins/countryScope"));

module.exports = mongoose.model("DealerBranch", DealerBranchSchema);
