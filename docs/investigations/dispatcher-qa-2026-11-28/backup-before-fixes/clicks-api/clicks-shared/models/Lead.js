const mongoose = require("mongoose");

const OPEN_LEAD_STATUSES = ["new", "contacted", "qualified"];
// Statuses that may be converted to a job. A lost lead can be reopened by
// converting it (the customer came back); converted leads never convert twice.
// OPEN_LEAD_STATUSES stays as-is for badges, filters and open counts.
const CONVERTIBLE_LEAD_STATUSES = [...OPEN_LEAD_STATUSES, "lost"];

const LeadSchema = new mongoose.Schema(
  {
    /**
     * The market this row belongs to (see models/Country.js).
     * The default only keeps old code paths working: every new row sets it.
     * Rows from before markets existed have no value and are read as "QA".
     */
    countryCode: { type: String, default: "QA", index: true },
    clientName: { type: String, required: true, trim: true },
    clientMobileNumber: { type: String, required: true, trim: true },
    clientEmail: { type: String, default: "" },
    inquiry: { type: String, required: true, trim: true },
    internalNotes: { type: String, default: "", maxlength: 2000 },
    serviceType: { type: String, default: "" },
    timing: {
      type: String,
      enum: ["immediate", "scheduled"],
    },
    preferredDateTime: { type: Date, default: null },
    location: { type: String, default: "" },
    vehicleMake: { type: String, default: "" },
    vehicleModel: { type: String, default: "" },
    vehicleYear: { type: Number, default: null },
    licensePlate: { type: String, default: "" },
    vinNumber: { type: String, default: "" },
    source: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Source",
      required: true,
    },
    subSource: { type: String, default: "" },
    customer_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Customer",
      default: null,
    },
    customer_vehicle_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "CustomerVehicle",
      default: null,
    },
    service_request_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "ServiceRequest",
    },
    // Set when dispatch opens a free-inspection offer before the customer
    // confirms. Confirmation later reuses this lead instead of making another.
    // No default: a unique sparse index treats many nulls as duplicates.
    free_inspection_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "FreeInspection",
    },
    job_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Job",
    },
    status: {
      type: String,
      enum: ["new", "contacted", "qualified", "converted", "lost"],
      default: "new",
    },
    lost_reason: { type: String, default: "" },
    lost_at: { type: Date, default: null },
    converted_at: { type: Date, default: null },
    converted_by: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Admin",
      default: null,
    },
    assigned_to: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Admin",
      default: null,
    },
    // Business portal provenance — stamped when partner submits a request
    business_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Business",
      default: null,
    },
    businessName: { type: String, default: null },
    businessCutType: { type: String, default: undefined },
    businessCutPercent: { type: Number, default: undefined },
    created_by_business_user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "BusinessUser",
      default: null,
    },
    /** Partner-quoted price; used to prefill convert-to-job. */
    proposedPrice: { type: Number, default: null },
    search_phone: { type: String, default: "", index: true },
    search_name: { type: String, default: "", index: true },
  },
  { timestamps: true }
);

const { computeLeadSearchFields } = require("../utils/searchFields");

LeadSchema.pre("save", function leadSearchFieldsPreSave(next) {
  const fields = computeLeadSearchFields(this);
  this.search_phone = fields.search_phone;
  this.search_name = fields.search_name;
  next();
});

// leadController unfiltered list: Lead.find({}).sort({ createdAt: -1 })
LeadSchema.index({ createdAt: -1 });
// business portal conditional polling freshness probe
LeadSchema.index({ business_id: 1, updatedAt: -1 });

LeadSchema.index({ status: 1, createdAt: -1 });
LeadSchema.index({ clientMobileNumber: 1 });
LeadSchema.index({ business_id: 1, createdAt: -1 });
LeadSchema.index(
  { service_request_id: 1 },
  { unique: true, sparse: true }
);
LeadSchema.index(
  { free_inspection_id: 1 },
  { unique: true, sparse: true }
);
LeadSchema.index({ job_id: 1 }, { sparse: true });

// Inside a market, every query on this model only sees that market's rows.
LeadSchema.plugin(require("./plugins/countryScope"));

const Lead = mongoose.model("Lead", LeadSchema);
Lead.OPEN_LEAD_STATUSES = OPEN_LEAD_STATUSES;
Lead.CONVERTIBLE_LEAD_STATUSES = CONVERTIBLE_LEAD_STATUSES;
module.exports = Lead;