const mongoose = require("mongoose");

/**
 * One thing the finance portal owes Repzo's books (services/repzoSync.js):
 * an audited job's invoice and payment, a refund's credit note, a package
 * bought by card, or an SOS inspection fee paid by card.
 *
 * A row is made once per thing (unique on kind + ref_id) and carries what was
 * made in Repzo, so a retry never makes a second invoice.
 */
const REPZO_SYNC_KINDS = ["job", "refund", "package", "inspection_fee"];

/**
 * pending  due to be sent
 * waiting  cannot be sent yet for a reason that clears by itself
 *          (a refund whose job has not been audited)
 * sent     in Repzo's books
 * failed   Repzo refused it or something is missing; `last_error` says what
 * skipped  nothing to send (a job with nothing to charge), or finance said
 *          it was handled by hand
 */
const REPZO_SYNC_STATUSES = ["pending", "waiting", "sent", "failed", "skipped"];

const RepzoSyncItemSchema = new mongoose.Schema(
  {
    countryCode: { type: String, default: "QA", index: true },
    kind: { type: String, enum: REPZO_SYNC_KINDS, required: true },
    /** Job id, Refund id or PaymentAttempt id, by kind. */
    ref_id: { type: mongoose.Schema.Types.ObjectId, required: true },
    /** The job this is about, when there is one (for the portal's lists). */
    job_id: { type: mongoose.Schema.Types.ObjectId, ref: "Job", default: null, index: true },

    /** What finance reads in the list: "SAN-4821", "Package: Gold". */
    label: { type: String, default: "" },
    customer_name: { type: String, default: "" },
    /** Invoice total sent, or the refund's amount. */
    amount: { type: Number, default: null },
    currency: { type: String, default: "QAR" },
    /** The day the books should carry it on (completion, payment, refund). */
    doc_date: { type: Date, default: null },

    status: { type: String, enum: REPZO_SYNC_STATUSES, default: "pending", index: true },
    attempts: { type: Number, default: 0 },
    next_attempt_at: { type: Date, default: Date.now },
    last_tried_at: { type: Date, default: null },
    last_error: { type: String, default: "" },
    sent_at: { type: Date, default: null },
    /** A remark that is not a fault: "Not paid yet", "Paid more than the bill". */
    note: { type: String, default: "" },
    /** The invoice is in Repzo but its payment is not: looked at again later. */
    payment_open: { type: Boolean, default: false },
    /** How much of the job's payment is recorded in Repzo so far. */
    paid_recorded: { type: Number, default: 0 },
    /** The job was audited again with another total after it was sent. */
    changed_after_sent: { type: Boolean, default: false },

    repzo: {
      contact_id: { type: String, default: "" },
      invoice_id: { type: String, default: "" },
      invoice_number: { type: String, default: "" },
      payment_id: { type: String, default: "" },
      credit_note_id: { type: String, default: "" },
      credit_note_number: { type: String, default: "" },
    },

    skipped_by: {
      id: { type: mongoose.Schema.Types.ObjectId, default: null },
      name: { type: String, default: "" },
    },
  },
  { timestamps: true }
);

RepzoSyncItemSchema.index({ kind: 1, ref_id: 1 }, { unique: true });
// The worker's queue.
RepzoSyncItemSchema.index({ status: 1, next_attempt_at: 1 });
// The portal's list, newest first.
RepzoSyncItemSchema.index({ status: 1, updatedAt: -1 });

// Each market keeps its own books: inside a market only its rows are seen.
RepzoSyncItemSchema.plugin(require("./plugins/countryScope"));

module.exports = mongoose.model("RepzoSyncItem", RepzoSyncItemSchema);
module.exports.REPZO_SYNC_KINDS = REPZO_SYNC_KINDS;
module.exports.REPZO_SYNC_STATUSES = REPZO_SYNC_STATUSES;
