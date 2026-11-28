const Receipt = require("../models/Receipt");
const RepairProcedure = require("../models/RepairProcedure");
const { computeJobPricing } = require("../utils/jobPricing");
const { nextReceiptNumber, nextCreditNoteNumber } = require("./sequence");
const { countryCodeOf } = require("./countryRegistry");

/** What a receipt copies from its job: the market, its currency, its legal name. */
function receiptCountryFields(job) {
  return {
    countryCode: countryCodeOf(job),
    currency: job?.currency || "QAR",
    legalName: job?.legalName || "",
  };
}

function withSession(query, session) {
  return session ? query.session(session) : query;
}

async function findJobReceipt(jobId, session = null) {
  return withSession(Receipt.findOne({ job_id: jobId }).sort({ issued_at: -1 }), session);
}

const FEE_RECEIPT_KIND = "inspection_fee";

async function findFeeReceipt(jobId, session = null) {
  return withSession(Receipt.findOne({ fee_job_id: jobId }), session);
}

/**
 * Issue the receipt for a paid SOS inspection fee, or return the one already
 * on file. The fee is paid by card before the job has a bill, so it has its
 * own receipt in the same REC series, keyed by fee_job_id: the job's own
 * receipt is issued later, as always, and never includes the fee.
 *
 * The number is taken only after the row exists, so two payments settling at
 * once cannot burn a number on a receipt that loses the race.
 *
 * @param {object} job      the job the fee was paid for
 * @param {object} attempt  the captured PaymentAttempt (kind "inspection_fee")
 */
async function issueFeeReceipt(job, attempt) {
  if (!job || !job._id || !attempt || !attempt._id) return null;
  let receipt = await findFeeReceipt(job._id);
  if (!receipt) {
    const amount = round2(attempt.amount);
    const paidAt = attempt.paid_at || job.inspection_fee?.paid_at || new Date();
    try {
      receipt = await Receipt.create({
        ...receiptCountryFields(job),
        kind: FEE_RECEIPT_KIND,
        fee_job_id: job._id,
        customer_id: job.customer_id?._id || job.customer_id || undefined,
        total_amount: amount,
        payment_status: "paid",
        payment_method: "card",
        provider_payment_id: String(attempt.provider_payment_id || ""),
        transaction_id: String(attempt.transaction_id || ""),
        issued_at: paidAt,
        items: [{ description: "Inspection fee", quantity: 1, price: amount }],
        snapshot: {
          base_price: 0,
          job_type: "Inspection fee",
          issue: job.issue || "",
          distance_fee: 0,
          membership: null,
          snapshot_at: paidAt,
        },
      });
    } catch (err) {
      if (err.code !== 11000) throw err;
      receipt = await findFeeReceipt(job._id);
    }
  }
  if (receipt && !receipt.receipt_number) {
    const number = await nextReceiptNumber({ at: receipt.issued_at || new Date() });
    const numbered = await Receipt.findOneAndUpdate(
      { _id: receipt._id, receipt_number: { $exists: false } },
      { $set: { receipt_number: number } },
      { new: true }
    );
    receipt = numbered || (await findFeeReceipt(job._id));
  }
  return receipt;
}

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

/**
 * Issue the one receipt for a paid job, or return the one already on file.
 * Line items, base price and membership cover are frozen into the receipt so
 * later edits to repairs can never change what the PDF says was charged.
 *
 * @param {object} job  — a paid Job document (or lean object)
 * @param {{ session?: any, notes?: string }} [options]
 */
async function issueJobReceipt(job, { session = null, notes } = {}) {
  if (!job || !job._id) return null;
  const existing = await findJobReceipt(job._id, session);
  if (existing) return existing;

  const repairs = await withSession(RepairProcedure.find({ job_id: job._id }), session);
  const pricing = computeJobPricing(job, repairs);
  const issuedAt = new Date();
  const doc = {
    ...receiptCountryFields(job),
    job_id: job._id,
    customer_id: job.customer_id?._id || job.customer_id || undefined,
    technician_id: job.assignedTechnician?._id || job.assignedTechnician || undefined,
    receipt_number: await nextReceiptNumber({ session, at: issuedAt }),
    total_amount: round2(pricing.total),
    payment_status: "paid",
    payment_method: job.payment_method || "",
    provider_payment_id:
      job.payment_method === "card" ? String(job.skipcash?.payment_id || "") : "",
    transaction_id:
      job.payment_method === "card" ? String(job.skipcash?.transaction_id || "") : "",
    issued_at: issuedAt,
    items: repairs.map((r) => ({
      description: r.description,
      quantity: r.quantity,
      price: r.price,
      receipt_image_url: r.receipt_image_url,
    })),
    snapshot: {
      base_price: Number(job.price) || 0,
      job_type: job.jobType || "",
      issue: job.issue || "",
      distance_fee: Number(pricing.distanceFee) || 0,
      membership: pricing.membership || null,
      snapshot_at: issuedAt,
    },
    notes: notes || undefined,
  };

  try {
    if (session) {
      const [created] = await Receipt.create([doc], { session });
      return created;
    }
    return await Receipt.create(doc);
  } catch (err) {
    // A concurrent payer already issued it (unique job receipt index).
    if (err.code !== 11000 || session) throw err;
    return findJobReceipt(job._id);
  }
}

/**
 * Record a credit note against a job's receipt after a refund succeeded
 * (`fee: true`: against the job's inspection fee receipt). Idempotent per
 * refund id.
 */
async function addCreditNote({ jobId, refund, fullyRefunded, session = null, fee = false }) {
  if (!jobId || !refund) return null;
  const receipt = fee
    ? await findFeeReceipt(jobId, session)
    : await findJobReceipt(jobId, session);
  if (!receipt) return null;
  const already = (receipt.credit_notes || []).find(
    (note) => note.refund_id && String(note.refund_id) === String(refund._id)
  );
  if (already) return { receipt, creditNote: already };

  const number = await nextCreditNoteNumber({ session });
  const note = {
    number,
    amount: round2(refund.amount),
    reason: refund.reason || "",
    refund_id: refund._id,
    provider_refund_id: refund.provider_refund_id || "",
    manual_reference: refund.manual_reference || "",
    issued_at: new Date(),
  };
  const opts = { new: true };
  if (session) opts.session = session;
  const updated = await Receipt.findOneAndUpdate(
    { _id: receipt._id, "credit_notes.refund_id": { $ne: refund._id } },
    {
      $push: { credit_notes: note },
      $inc: { refunded_amount: note.amount },
      $set: { payment_status: fullyRefunded ? "refunded" : "partially_refunded" },
    },
    opts
  );
  return { receipt: updated || receipt, creditNote: note };
}

module.exports = {
  issueJobReceipt,
  findJobReceipt,
  issueFeeReceipt,
  findFeeReceipt,
  addCreditNote,
  FEE_RECEIPT_KIND,
};
