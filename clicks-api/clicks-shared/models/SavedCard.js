const mongoose = require("mongoose");

/**
 * A card the customer chose to keep on SkipCash's payment page ("Save Card").
 * We never see or store the card number: SkipCash gives back a token, and we
 * keep that with the brand, the last four digits and the expiry so the app can
 * show "Visa ending 1111". Paying with it still goes through SkipCash's page,
 * where the bank asks for its one-time code.
 */
const SavedCardSchema = new mongoose.Schema(
  {
    customer_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Customer",
      required: true,
    },
    provider: { type: String, enum: ["skipcash"], default: "skipcash" },
    /** SkipCash's token for the card. Server only: never sent to an app. */
    token_id: { type: String, required: true, trim: true },
    brand: { type: String, enum: ["visa", "mastercard", "amex", ""], default: "" },
    last4: { type: String, default: "" },
    /** "MM/YYYY" as SkipCash reports it, or empty when it did not say. */
    expiry: { type: String, default: "" },
    /** The payment the card was saved on. */
    source_attempt_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "PaymentAttempt",
      default: null,
    },
    last_used_at: { type: Date, default: null },
    /** Set when the customer removes the card, or SkipCash stops accepting it. */
    removed_at: { type: Date, default: null },
    removed_reason: { type: String, default: "" },
  },
  { timestamps: true }
);

SavedCardSchema.index({ customer_id: 1, token_id: 1 }, { unique: true });
SavedCardSchema.index({ customer_id: 1, removed_at: 1, createdAt: -1 });

// The token must never travel in a response, whatever serialises the row.
function hideToken(_doc, ret) {
  delete ret.token_id;
  return ret;
}
SavedCardSchema.set("toJSON", { transform: hideToken });

module.exports = mongoose.model("SavedCard", SavedCardSchema);
