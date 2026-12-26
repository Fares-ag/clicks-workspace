const mongoose = require("mongoose");

/**
 * A receipt that is not for one job: batteries bought in bulk for the van, or
 * petrol. The technician sends the photo and the total; finance counts it
 * once. See docs/specs/job-papers.md.
 */
const { ObjectId } = mongoose.Schema.Types;
const { PAID_WITH, SEND_BACK_REASONS } = require("./JobPapers");

const VAN_RECEIPT_KINDS = ["batteries", "petrol", "other"];

const VanReceiptSchema = new mongoose.Schema(
  {
    client_id: { type: String, required: true, maxlength: 64 },
    technician_id: { type: ObjectId, ref: "Technician", required: true },
    kind: { type: String, enum: VAN_RECEIPT_KINDS, required: true },
    photo_id: { type: ObjectId, ref: "PaperPhoto", required: true },
    photo_client_id: { type: String, default: "" },
    total: { type: Number, required: true, min: 0 },
    total_source: { type: String, enum: ["read", "typed"], default: "typed" },
    paid_with: { type: String, enum: PAID_WITH, default: "customer_cash" },
    shop: { type: String, default: "", trim: true, maxlength: 120 },
    receipt_no: { type: String, default: "", trim: true, maxlength: 60 },
    date: { type: String, default: "" },

    status: { type: String, enum: ["waiting", "counted", "sent_back"], default: "waiting" },
    sent_back: {
      type: new mongoose.Schema(
        {
          reason: { type: String, enum: SEND_BACK_REASONS, required: true },
          note: { type: String, default: "", maxlength: 300 },
          by: { type: String, default: "" },
          at: { type: Date, default: Date.now },
        },
        { _id: false }
      ),
      default: null,
    },
    lines: {
      type: [
        new mongoose.Schema(
          { size: String, quantity: Number, unit_cost: Number },
          { _id: false }
        ),
      ],
      default: [],
    },
    money_request_id: { type: ObjectId, ref: "MoneyRequest", default: null },
    same_receipt_note: { type: String, default: "", maxlength: 300 },
    counted_by: { type: String, default: "" },
    counted_at: { type: Date, default: null },
    originals_received: { type: Boolean, default: false },
  },
  { timestamps: true }
);

VanReceiptSchema.index({ technician_id: 1, client_id: 1 }, { unique: true });
VanReceiptSchema.index({ status: 1, createdAt: 1 });
VanReceiptSchema.index({ receipt_no: 1 });

VanReceiptSchema.add({ countryCode: { type: String, index: true } });
VanReceiptSchema.plugin(require("./plugins/countryScope"), { stamp: true });

module.exports = mongoose.model("VanReceipt", VanReceiptSchema);
module.exports.VAN_RECEIPT_KINDS = VAN_RECEIPT_KINDS;
