const mongoose = require("mongoose");

/**
 * A technician asking finance for purchase money: parts (for a job, or not)
 * or the van's battery stock (owner, 1 Dec: "purchases will only be Parts and
 * Battery Stock"). Finance approves it, sends the money by Fawran and marks it
 * sent; sending puts the matching lines into the technician's settlement.
 * A full admin may do the same from the admin website (owner, 3 Dec 2026);
 * who acted is then an Admin, in the *_by_admin fields.
 * See docs/specs/money-requests.md.
 */
const MONEY_REQUEST_PURPOSES = ["job_part", "battery_stock"];
const MONEY_REQUEST_STATUSES = ["waiting", "approved", "sent", "refused", "cancelled"];
// How finance sent the money (owner, 5 Dec 2026: "add the transfer method").
// Requests sent before then have none and were all Fawran.
const MONEY_REQUEST_TRANSFER_METHODS = ["fawran", "bank_transfer", "cash"];

const MoneyRequestHistorySchema = new mongoose.Schema(
  {
    action: {
      type: String,
      enum: ["create", "approve", "refuse", "sent", "cancel"],
      required: true,
    },
    at: { type: Date, default: Date.now },
    // Who approved, refused or marked sent: a finance user, or a full admin
    // on the admin website. Both null when the technician acted.
    finance_user_id: { type: mongoose.Schema.Types.ObjectId, ref: "FinanceUser", default: null },
    admin_id: { type: mongoose.Schema.Types.ObjectId, ref: "Admin", default: null },
    amount: { type: Number, default: null },
    note: { type: String, default: "", maxlength: 500 },
  },
  { _id: false }
);

const MoneyRequestSchema = new mongoose.Schema(
  {
    // One series for every market; shown as MR-<number>.
    number: { type: Number, required: true },
    technician_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Technician",
      required: true,
    },
    purpose: { type: String, enum: MONEY_REQUEST_PURPOSES, required: true },
    // Parts only, optional: the technician's job the parts are for.
    job_id: { type: mongoose.Schema.Types.ObjectId, ref: "Job", default: null },
    job_reference: { type: String, default: "" },

    amount_requested: { type: Number, required: true, min: 0 },
    amount_approved: { type: Number, default: null, min: 0 },
    amount_sent: { type: Number, default: null, min: 0 },
    // Taken off what was sent, for batteries missing from the technician's
    // van (models/VanBatteryMissing.js). The purchase itself still cost
    // amount_sent + deduction.
    deduction: { type: Number, default: 0, min: 0 },
    deduction_note: { type: String, default: "", maxlength: 300 },

    // Where the money is spent. Since 9 Dec 2026 the technician picks a
    // vendor from finance's list (owner: "choose the vendor from a mandatory
    // drop-down list"): vendor_id, with its names as they were then in shop
    // (English) and vendor_name_ar. An older app typed the shop's name freely.
    vendor_id: { type: mongoose.Schema.Types.ObjectId, ref: "Vendor", default: null },
    vendor_name_ar: { type: String, default: "", trim: true, maxlength: 200 },
    shop: { type: String, default: "", trim: true, maxlength: 200 },
    note: { type: String, default: "", trim: true, maxlength: 500 },
    // Data URL while there is no file storage (see fileUploadService). Kept
    // out of every list: it is read on its own by the photo endpoints.
    photo: { type: String, default: "", select: false },
    has_photo: { type: Boolean, default: false },

    status: { type: String, enum: MONEY_REQUEST_STATUSES, default: "waiting" },

    finance_note: { type: String, default: "", maxlength: 500 },
    // Finance's payment batch this request is paid in: typed when approving,
    // and required there (owner, 9 Dec 2026). Empty on requests approved before.
    batch_number: { type: String, default: "", trim: true, maxlength: 40 },
    refused_reason: { type: String, default: "", maxlength: 300 },
    // The transfer's reference, whatever the method (named when only Fawran existed).
    fawran_reference: { type: String, default: "", trim: true, maxlength: 60 },
    transfer_method: { type: String, enum: ["", ...MONEY_REQUEST_TRANSFER_METHODS], default: "" },
    // Qatar calendar day the transfer was sent, YYYY-MM-DD.
    sent_date: { type: String, default: "" },

    approved_by: { type: mongoose.Schema.Types.ObjectId, ref: "FinanceUser", default: null },
    approved_at: { type: Date, default: null },
    refused_by: { type: mongoose.Schema.Types.ObjectId, ref: "FinanceUser", default: null },
    refused_at: { type: Date, default: null },
    sent_by: { type: mongoose.Schema.Types.ObjectId, ref: "FinanceUser", default: null },
    sent_at: { type: Date, default: null },
    // The same, when a full admin acted on the admin website instead of finance.
    approved_by_admin: { type: mongoose.Schema.Types.ObjectId, ref: "Admin", default: null },
    refused_by_admin: { type: mongoose.Schema.Types.ObjectId, ref: "Admin", default: null },
    sent_by_admin: { type: mongoose.Schema.Types.ObjectId, ref: "Admin", default: null },
    cancelled_at: { type: Date, default: null },

    // The settlement whose money movements hold this request's two lines.
    // Null on a sent request means: goes into the next settlement created.
    settlement_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "TechnicianSettlement",
      default: null,
    },
    // A job part's cost added to the job's finance costs (false: why not, in
    // job_cost_note). Null until sent, and for purposes without a job.
    job_cost_added: { type: Boolean, default: null },
    job_cost_note: { type: String, default: "" },

    history: { type: [MoneyRequestHistorySchema], default: [] },
  },
  { timestamps: true }
);

// The technician's own list, newest first, by status.
MoneyRequestSchema.index({ technician_id: 1, status: 1, createdAt: -1 });
// Finance queue per status, and the badge count.
MoneyRequestSchema.index({ status: 1, createdAt: 1 });
// Sent requests not yet in a settlement, per technician.
MoneyRequestSchema.index({ technician_id: 1, settlement_id: 1, status: 1 });
MoneyRequestSchema.index({ number: 1 }, { unique: true });

// The market this row belongs to: the technician's market, whose finance
// approves it. Every query inside a market only sees that market's rows.
MoneyRequestSchema.add({ countryCode: { type: String, index: true } });
MoneyRequestSchema.plugin(require("./plugins/countryScope"), { stamp: true });

module.exports = mongoose.model("MoneyRequest", MoneyRequestSchema);
module.exports.MONEY_REQUEST_PURPOSES = MONEY_REQUEST_PURPOSES;
module.exports.MONEY_REQUEST_STATUSES = MONEY_REQUEST_STATUSES;
module.exports.MONEY_REQUEST_TRANSFER_METHODS = MONEY_REQUEST_TRANSFER_METHODS;
