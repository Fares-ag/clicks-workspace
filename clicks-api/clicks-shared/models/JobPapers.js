const mongoose = require("mongoose");

/**
 * The papers of one completed job: the job card, the customer's invoice, the
 * card slip when the card machine was used, and the receipts for what was
 * bought. One row per job, made when the first photo comes in.
 * See docs/specs/job-papers.md.
 */
const { ObjectId } = mongoose.Schema.Types;

const JOB_PAPERS_STATUSES = ["open", "submitted", "sent_back", "accepted"];
const PAPER_KEYS = ["job_card", "invoice", "card_slip", "fawran_shot"];
const RECEIPT_KINDS = ["battery", "tyre", "car_key", "spare_part", "garage", "fuel", "other"];
const PAID_WITH = ["customer_cash", "company", "own"];
const SEND_BACK_REASONS = ["not_clear", "cut_off", "wrong_paper", "not_filled_in", "same_receipt", "wrong_total", "other"];
const WITHOUT_REASONS = ["lost", "damaged", "customer_kept", "never_filled_in", "other"];

const SentBackSchema = new mongoose.Schema(
  {
    reason: { type: String, enum: SEND_BACK_REASONS, required: true },
    note: { type: String, default: "", maxlength: 300 },
    by: { type: String, default: "" },
    at: { type: Date, default: Date.now },
  },
  { _id: false }
);

const PaperSchema = new mongoose.Schema(
  {
    photo_id: { type: ObjectId, ref: "PaperPhoto", default: null },
    client_id: { type: String, default: "" },
    /** The technician does not have the paper any more. */
    missing: { type: Boolean, default: false },
    /** The number the phone read off the paper, for finance's comparison. */
    read_number: { type: String, default: "", maxlength: 40 },
    sent_at: { type: Date, default: null },
    sent_back: { type: SentBackSchema, default: null },
  },
  { _id: false }
);

const ReceiptSchema = new mongoose.Schema({
  /** Made on the phone, so the same receipt sent twice stays one receipt. */
  client_id: { type: String, required: true, maxlength: 64 },
  kind: { type: String, enum: RECEIPT_KINDS, required: true },
  photo_id: { type: ObjectId, ref: "PaperPhoto", default: null },
  photo_client_id: { type: String, default: "" },
  /** Bought, but there is no receipt: only the price is known. */
  no_receipt: { type: Boolean, default: false },
  total: { type: Number, required: true, min: 0 },
  /** "read": the phone read it and the technician said yes. "typed": typed by hand. */
  total_source: { type: String, enum: ["read", "typed"], default: "typed" },
  paid_with: { type: String, enum: PAID_WITH, default: "customer_cash" },
  shop: { type: String, default: "", trim: true, maxlength: 120 },
  receipt_no: { type: String, default: "", trim: true, maxlength: 60 },
  date: { type: String, default: "" },
  sent_back: { type: SentBackSchema, default: null },
  /** Finance's answer. Null until the job's papers are accepted. */
  counted: {
    type: new mongoose.Schema(
      {
        total: { type: Number, default: 0 },
        by: { type: String, default: "" },
        at: { type: Date, default: Date.now },
        /** Where the cost went: "repair:<id>", "extra", or "none". */
        cost_on: { type: String, default: "none" },
        cost_note: { type: String, default: "" },
        money_request_id: { type: ObjectId, ref: "MoneyRequest", default: null },
        /** Why a receipt that looks like another one was counted anyway. */
        same_receipt_note: { type: String, default: "", maxlength: 300 },
        /** One receipt for two jobs: the other job, where the money was counted. */
        shared_with_job: { type: ObjectId, ref: "Job", default: null },
      },
      { _id: false }
    ),
    default: null,
  },
});

const HistorySchema = new mongoose.Schema(
  {
    at: { type: Date, default: Date.now },
    action: { type: String, required: true },
    by: { type: String, default: "" },
    note: { type: String, default: "", maxlength: 600 },
  },
  { _id: false }
);

const JobPapersSchema = new mongoose.Schema(
  {
    job_id: { type: ObjectId, ref: "Job", required: true },
    technician_id: { type: ObjectId, ref: "Technician", required: true },
    status: { type: String, enum: JOB_PAPERS_STATUSES, default: "open" },

    papers: {
      job_card: { type: PaperSchema, default: null },
      invoice: { type: PaperSchema, default: null },
      card_slip: { type: PaperSchema, default: null },
      fawran_shot: { type: PaperSchema, default: null },
    },
    /** Battery jobs: "van", "bought", or "" while not answered. */
    battery_from: { type: String, enum: ["", "van", "bought"], default: "" },
    /** Other jobs: "yes", "no", or "" while not answered. */
    bought: { type: String, enum: ["", "yes", "no"], default: "" },
    receipts: { type: [ReceiptSchema], default: [] },

    first_submitted_at: { type: Date, default: null },
    submitted_at: { type: Date, default: null },
    reminded_at: { type: Date, default: null },

    accepted: {
      type: new mongoose.Schema(
        {
          how: { type: String, enum: ["checked", "office", "without"], required: true },
          by: { type: String, default: "" },
          at: { type: Date, default: Date.now },
          missing: { type: [String], default: [] },
          reason: { type: String, enum: ["", ...WITHOUT_REASONS], default: "" },
          note: { type: String, default: "", maxlength: 600 },
          /** Papers handed in at the office: what finance ticked. */
          handed_in: { type: [String], default: [] },
          card_number: { type: String, default: "", maxlength: 40 },
          card_total: { type: Number, default: null },
          received_on: { type: String, default: "" },
        },
        { _id: false }
      ),
      default: null,
    },
    tip: { type: Number, default: 0, min: 0 },
    /** The old battery: came back, did not, or not said. */
    old_battery: { type: String, enum: ["", "returned", "not_returned"], default: "" },
    /** What the battery cost, from the van or from a receipt (settlement line). */
    battery_cost: { type: Number, default: 0, min: 0 },
    van_lot_id: { type: ObjectId, ref: "VanBatteryLot", default: null },
    originals_received: { type: Boolean, default: false },
    originals_received_at: { type: Date, default: null },
    originals_received_by: { type: String, default: "" },

    history: { type: [HistorySchema], default: [] },
    /** Bumped on every change, so two people cannot both answer one submission. */
    revision: { type: Number, default: 0 },
  },
  { timestamps: true }
);

JobPapersSchema.index({ job_id: 1 }, { unique: true });
JobPapersSchema.index({ technician_id: 1, status: 1, submitted_at: -1 });
JobPapersSchema.index({ status: 1, submitted_at: 1 });
JobPapersSchema.index({ "receipts.receipt_no": 1 });
JobPapersSchema.index({ "receipts.photo_id": 1 });

JobPapersSchema.add({ countryCode: { type: String, index: true } });
JobPapersSchema.plugin(require("./plugins/countryScope"), { stamp: true });

module.exports = mongoose.model("JobPapers", JobPapersSchema);
Object.assign(module.exports, {
  JOB_PAPERS_STATUSES,
  PAPER_KEYS,
  RECEIPT_KINDS,
  PAID_WITH,
  SEND_BACK_REASONS,
  WITHOUT_REASONS,
});
