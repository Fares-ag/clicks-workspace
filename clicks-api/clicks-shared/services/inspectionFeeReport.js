/**
 * The SOS inspection fee, as finance sees it.
 *
 * A fee paid by card is money the company takes through SkipCash before the
 * job has a bill. It is not part of any job's revenue (a fee is kept even
 * when the job is later cancelled after the technician set off), and it never
 * passes through a technician's hands, so it is reported on its own: what was
 * taken, what was given back, and each payment with its SkipCash reference so
 * the month can be matched to the SkipCash statement.
 *
 * A fee dispatch put on the bill instead ("confirm without payment") is an
 * ordinary line on that job and is already in the job's own figures; it is
 * only counted here, never added again.
 */
const Job = require("../models/Job");
const PaymentAttempt = require("../models/PaymentAttempt");
const Receipt = require("../models/Receipt");
const Refund = require("../models/Refund");

const FEE_KIND = "inspection_fee";
/** The card payment went through (whatever happened to it afterwards). */
const CAPTURED = ["paid", "partially_refunded", "refunded"];
const OPEN_REFUNDS = ["requested", "processing", "failed"];
const MAX_ROWS = 300;
const SCAN_MAX = 10000;

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function capturedMatch(range) {
  const match = { kind: FEE_KIND, status: { $in: CAPTURED } };
  if (range) match.$or = [{ paid_at: range }, { paid_at: null, createdAt: range }];
  return match;
}

/** What a payment's row says happened to the money. */
function paymentState(attempt, waiting) {
  const amount = Number(attempt.amount) || 0;
  const refunded = Number(attempt.refunded_amount) || 0;
  if (refunded >= amount - 0.005 && amount > 0) return "refunded";
  if (refunded > 0) return "partly_refunded";
  if (waiting > 0) return "refund_waiting";
  return "kept";
}

/**
 * Fees paid by card in a period (by the day they were paid), with the
 * payments themselves for matching against SkipCash.
 *
 * @param {{ range?: { $gte: Date, $lte: Date }, rows?: boolean }} [options]
 */
async function feeReport({ range, rows = true } = {}) {
  const attempts = await PaymentAttempt.find(capturedMatch(range))
    .select(
      "fee_job_id amount refunded_amount status outcome paid_at createdAt provider_payment_id transaction_id"
    )
    .sort({ paid_at: -1, createdAt: -1 })
    .limit(SCAN_MAX)
    .lean();

  const attemptIds = attempts.map((row) => row._id);
  const waitingRows = attemptIds.length
    ? await Refund.aggregate([
        { $match: { attempt_id: { $in: attemptIds }, status: { $in: OPEN_REFUNDS } } },
        { $group: { _id: "$attempt_id", amount: { $sum: "$amount" } } },
      ])
    : [];
  const waitingBy = new Map(waitingRows.map((row) => [String(row._id), Number(row.amount) || 0]));

  let collected = 0;
  let refunded = 0;
  let waiting = 0;
  for (const attempt of attempts) {
    collected += Number(attempt.amount) || 0;
    refunded += Number(attempt.refunded_amount) || 0;
    waiting += waitingBy.get(String(attempt._id)) || 0;
  }

  // Fees dispatch put on the bill in the period: already in those jobs' bills.
  const onBillMatch = {
    "inspection_fee.status": "waived",
    "inspection_fee.collect_on_site": true,
  };
  if (range) onBillMatch["inspection_fee.waived_at"] = range;
  const [onBill] = await Job.aggregate([
    { $match: onBillMatch },
    { $group: { _id: null, count: { $sum: 1 }, amount: { $sum: "$inspection_fee.amount" } } },
  ]);

  const report = {
    payments: attempts.length,
    collected: round2(collected),
    refunded: round2(refunded),
    // Refund cases raised but not through yet: still to go back to customers.
    refunds_waiting: round2(waiting),
    net: round2(collected - refunded),
    on_bill: { count: onBill?.count || 0, amount: round2(onBill?.amount) },
    truncated: attempts.length >= SCAN_MAX,
  };
  if (!rows) return report;

  const shown = attempts.slice(0, MAX_ROWS);
  const jobIds = shown.map((row) => row.fee_job_id).filter(Boolean);
  const [jobs, receipts] = await Promise.all([
    jobIds.length
      ? Job.find({ _id: { $in: jobIds } })
          .select("job_reference clientName job_status inspection_fee.attempt_id")
          .lean()
      : [],
    jobIds.length
      ? Receipt.find({ fee_job_id: { $in: jobIds } }).select("fee_job_id receipt_number").lean()
      : [],
  ]);
  const jobBy = new Map(jobs.map((job) => [String(job._id), job]));
  const receiptBy = new Map(receipts.map((row) => [String(row.fee_job_id), row.receipt_number]));

  report.rows = shown.map((attempt) => {
    const key = attempt.fee_job_id ? String(attempt.fee_job_id) : "";
    const job = jobBy.get(key) || null;
    const waitingAmount = waitingBy.get(String(attempt._id)) || 0;
    // Only the payment that confirmed the job has the receipt; a second
    // capture for the same job is extra money on its way back.
    const isTheFee =
      job && String(job.inspection_fee?.attempt_id || "") === String(attempt._id);
    return {
      attempt_id: String(attempt._id),
      job_id: key || null,
      job_reference: job?.job_reference || "",
      customer: job?.clientName || "",
      job_status: job?.job_status || "",
      paid_at: attempt.paid_at || attempt.createdAt,
      amount: round2(attempt.amount),
      refunded: round2(attempt.refunded_amount),
      refund_waiting: round2(waitingAmount),
      state: paymentState(attempt, waitingAmount),
      duplicate: attempt.outcome === "duplicate_capture",
      reference: String(attempt.transaction_id || attempt.provider_payment_id || ""),
      receipt_number: isTheFee ? receiptBy.get(key) || "" : "",
    };
  });
  report.rows_truncated = attempts.length > shown.length;
  return report;
}

/**
 * One job's fee for the finance job page: how it was settled and the
 * references an auditor needs. Null when the job never had a fee.
 */
async function feeSummaryForJob(job) {
  const fee = job?.inspection_fee;
  if (!fee || !fee.status || fee.status === "none") return null;
  const amount = round2(fee.amount);
  const base = {
    status: fee.status,
    amount,
    // "card": taken through SkipCash, separate from the bill. "bill": a line
    // on this job's bill. "none": nothing was charged.
    how: "none",
    paid_at: fee.paid_at || null,
    refunded_amount: 0,
    reference: "",
    receipt_number: "",
    reason: fee.waived_reason || "",
  };
  if (fee.status === "waived") {
    return { ...base, how: fee.collect_on_site === true && amount > 0 ? "bill" : "none" };
  }
  if (!fee.attempt_id) return base;
  const [attempt, receipt] = await Promise.all([
    PaymentAttempt.findById(fee.attempt_id)
      .select("amount refunded_amount provider_payment_id transaction_id paid_at")
      .lean(),
    Receipt.findOne({ fee_job_id: job._id }).select("receipt_number").lean(),
  ]);
  return {
    ...base,
    how: "card",
    paid_at: fee.paid_at || attempt?.paid_at || null,
    refunded_amount: round2(attempt?.refunded_amount),
    reference: String(attempt?.transaction_id || attempt?.provider_payment_id || ""),
    receipt_number: receipt?.receipt_number || "",
  };
}

module.exports = { feeReport, feeSummaryForJob };
