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
    // The address in words, shown to the technician beside the pin: a
    // booking's address as the customer gave it, or what the caller said.
    location_label: { type: String, default: "", trim: true, maxlength: 500 },
    // The customer's or caller's note for the technician ("Basement B2,
    // slot 45, gate code 1234"). Copied to the job on convert.
    customer_note: { type: String, default: "", trim: true, maxlength: 500 },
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
    // Set while a dispatcher's "Convert to Job" is being made, so a second
    // convert of the same lead is refused instead of making a second job.
    // A claim older than the convert timeout (leadController) is ignored.
    converting_at: { type: Date, default: null },
    converting_by: {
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
    /** An insurer's case (services/insurerCover.js); copied to the job. */
    insurer: {
      insurer_id: { type: mongoose.Schema.Types.ObjectId, ref: "Insurer", default: null },
      insurerName: { type: String, default: "" },
      caseNumber: { type: String, default: "", trim: true },
      opened_by: { type: mongoose.Schema.Types.ObjectId, ref: "InsurerUser", default: null },
      covered_vehicle_id: { type: mongoose.Schema.Types.ObjectId, ref: "CoveredVehicle", default: null },
      plate: { type: String, default: "" },
      policyNumber: { type: String, default: "", trim: true },
      claimNumber: { type: String, default: "", trim: true, maxlength: 80 },
      /** What the cover check said when the case was opened. */
      covered: { type: Boolean, default: true },
      reason: { type: String, default: "" },
    },
    /**
     * A car a Sanad driver moves for a dealership (services/dealerCars.js):
     * a repaired car back to its owner, or a hire car out. Not a breakdown,
     * so it is never the dealership's case and never uses a covered visit.
     */
    dealerMove: {
      insurer_id: { type: mongoose.Schema.Types.ObjectId, ref: "Insurer", default: null },
      insurerName: { type: String, default: "" },
      move_id: { type: mongoose.Schema.Types.ObjectId, ref: "DealerCarMove", default: null },
      kind: { type: String, default: "", maxlength: 20 },
      caseNumber: { type: String, default: "" },
    },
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
// The same list with its tie-breaker (two leads in the same millisecond keep
// one order across pages). Production builds it with sync-indexes.
LeadSchema.index({ createdAt: -1, _id: -1 });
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

// ---------------------------------------------------------------------------
// The admin Leads list is cached for a few seconds (leadController). A lead
// just created, converted or lost could be missing from it for up to two
// minutes (dispatcher QA, 28 Nov 2026). Every write to a lead, wherever it
// happens, moves a generation number that is part of every list cache key,
// so the next read loads fresh. With Redis the number is shared by every
// instance and both APIs; without it, the number of leads is part of the
// key too, so a lead made by the customer API (an app booking) still shows.
// ---------------------------------------------------------------------------
const LIST_GENERATION_KEY = "clicks:admin:leads:generation";
const REDIS_TIMEOUT_MS = 500;
let localListGeneration = 0;

function withRedisTimeout(promise) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error("redis timeout")), REDIS_TIMEOUT_MS);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

async function openRedis() {
  try {
    const client = await require("../utils/redisClient").getRedisClient();
    return client && client.isOpen !== false ? client : null;
  } catch (_) {
    return null;
  }
}

/** Move the list cache on. Never throws. */
async function bumpListCacheGeneration() {
  localListGeneration += 1;
  const client = await openRedis();
  if (!client) return;
  try {
    await withRedisTimeout(client.incr(LIST_GENERATION_KEY));
  } catch (err) {
    console.error("lead list cache not moved on in Redis:", err.message);
  }
}

/** The part of a lead list cache key that changes with every lead write. */
async function listCacheGeneration() {
  const client = await openRedis();
  if (client) {
    try {
      return `r${(await withRedisTimeout(client.get(LIST_GENERATION_KEY))) || 0}`;
    } catch (_) {
      // Fall through to this instance's own number.
    }
  }
  let size = "";
  try {
    // Metadata only: cheap, and changes when the customer API adds a lead.
    size = await mongoose.model("Lead").estimatedDocumentCount();
  } catch (_) {
    // A count is a speed-up here, not a source of truth.
  }
  return `l${localListGeneration}.${size}`;
}

function bumpAfterWrite() {
  bumpListCacheGeneration().catch(() => {});
}
LeadSchema.post("save", bumpAfterWrite);
LeadSchema.post(
  ["updateOne", "updateMany", "findOneAndUpdate", "deleteOne", "deleteMany", "findOneAndDelete"],
  bumpAfterWrite
);

const Lead = mongoose.model("Lead", LeadSchema);
Lead.OPEN_LEAD_STATUSES = OPEN_LEAD_STATUSES;
Lead.CONVERTIBLE_LEAD_STATUSES = CONVERTIBLE_LEAD_STATUSES;
Lead.listCacheGeneration = listCacheGeneration;
Lead.bumpListCacheGeneration = bumpListCacheGeneration;
module.exports = Lead;