const mongoose = require("mongoose");
const { normalizeSearchName, digitsOnly } = require("../utils/searchFields");
const { isPlaceholderEmail } = require("../utils/staffAccount");

const CustomerSchema = new mongoose.Schema(
  {
    /**
     * The market this row belongs to (see models/Country.js). For a customer it is the
     * home market (where they signed up), never a lock: they book wherever
     * their pin is.
     * The default only keeps old code paths working: every new row sets it.
     * Rows from before markets existed have no value and are read as "QA".
     */
    countryCode: { type: String, default: "QA", index: true },
    /** The market of the customer's latest SOS or booking (null = none yet). */
    lastMarketCode: { type: String, default: null },
    client_id: { type: String, unique: true, sparse: true },
    // Stored as E.164 for every new or migrated row (see
    // scripts/dedupe-customer-phones.js); the unique index then also guards
    // the normalised number.
    phone_number: { type: String, required: true, unique: true },
    // One rule shared with the app: 1–50 chars (see utils/customerName.js).
    first_name: { type: String, required: true, minlength: 1, maxlength: 50 },
    last_name: { type: String, required: true, minlength: 1, maxlength: 50 },
    // Lower-cased + trimmed so "Ali@x.com" and "ali@x.com" are one account.
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    search_name: { type: String, index: true }, // admin list prefix search — provenance: getCustomers
    search_phone: { type: String, index: true }, // admin list prefix search — provenance: getCustomers
    password: { type: String, required: true, minlength: 8, select: false },
    status: { type: String, enum: ["Active", "Inactive"], default: "Active" },
    fcm_token: { type: String },
    // Language the customer app is set to, sent with the push token. Decides
    // the language of the text the phone shows for a push while the app is
    // closed (the app cannot translate that one itself).
    app_language: { type: String, enum: ["en", "ar"] },
    profile_picture: { type: String },
    // Bumped on password reset/change, "log out everywhere" and deletion.
    // Every customer JWT carries it as `tv`; a mismatch is a revoked token.
    token_version: { type: Number, default: 0 },
    // "staff": made by a Mobile Support Specialist for an existing customer
    // (see utils/staffAccount.js). Until claimed_at is set the owner has not
    // taken it over: the password is a random value nobody knows and the
    // app's sign-up is allowed to claim the number.
    account_origin: { type: String, enum: ["app", "staff"], default: "app" },
    claimed_at: { type: Date, default: null },
    // Signed up with only a phone number and a code: first_name/last_name
    // hold a stand-in ("Customer 0001", so dispatch has something to read)
    // until the customer or the office enters the real name.
    name_pending: { type: Boolean, default: false },
    created_by_admin: { type: mongoose.Schema.Types.ObjectId, ref: "Admin", default: null },
    // A technician made this account while selling the customer a package.
    created_by_technician: { type: mongoose.Schema.Types.ObjectId, ref: "Technician", default: null },
    // Self-service deletion. Without these in the schema strict mode dropped
    // them, so the restore / anonymise paths could never run.
    deleted_at: { type: Date, default: null, index: true },
    deleted_reason: { type: String, default: "" },
    // Set once personal data has been replaced with tombstones (30 days
    // after deleted_at). An anonymised row can never be restored.
    anonymized_at: { type: Date, default: null },
    deletion_request: {
      reason: { type: String },
      other_reason: { type: String },
      requested_at: { type: Date }
    }
  },
  { timestamps: true }
);

// Atomic sequence for client_id. A sorted scan of existing ids cannot survive
// concurrent signups (two readers pick the same next number) and breaks once
// the sequence grows past 3 digits, so the number comes from a counter doc.
const CLIENT_ID_COUNTER_ID = 'customer_client_id';

const CounterSchema = new mongoose.Schema(
  {
    _id: { type: String },
    seq: { type: Number, default: 0 }
  },
  { versionKey: false }
);

const Counter =
  mongoose.models.Counter || mongoose.model('Counter', CounterSchema);

// One-time seed: start the counter at the highest existing OC-<n> so already
// issued ids are never re-used. No-op once the counter document exists.
async function seedClientIdCounter(CustomerModel) {
  const existing = await Counter.findById(CLIENT_ID_COUNTER_ID).lean();
  if (existing) return;

  const previous = await CustomerModel.find(
    { client_id: { $regex: /^OC-\d+$/ } },
    { client_id: 1 }
  ).lean();

  let highest = 0;
  for (const row of previous) {
    const n = parseInt(String(row.client_id).slice(3), 10);
    if (Number.isFinite(n) && n > highest) highest = n;
  }

  try {
    await Counter.create({ _id: CLIENT_ID_COUNTER_ID, seq: highest });
  } catch (error) {
    // Another process seeded it first — its value is equally valid.
    if (error?.code !== 11000) throw error;
  }
}

// Pre-save hook to generate client_id
CustomerSchema.pre('save', async function(next) {
  this.search_name = normalizeSearchName(`${this.first_name || ''} ${this.last_name || ''}`);
  this.search_phone = digitsOnly(this.phone_number);
  if (!this.client_id && this.isNew) {
    try {
      await seedClientIdCounter(this.constructor);

      const counter = await Counter.findByIdAndUpdate(
        CLIENT_ID_COUNTER_ID,
        { $inc: { seq: 1 } },
        { upsert: true, new: true }
      );

      // Format as OC-XXX (padded to at least 3 digits, unbounded above 999)
      this.client_id = `OC-${String(counter.seq).padStart(3, '0')}`;
    } catch (error) {
      return next(error);
    }
  }
  next();
});

// A stand-in email never leaves the server, also when the customer is part of
// a job or booking that is sent out.
CustomerSchema.set("toJSON", {
  transform(_doc, ret) {
    if (isPlaceholderEmail(ret.email)) ret.email = "";
    return ret;
  },
});

module.exports = mongoose.model("Customer", CustomerSchema);
