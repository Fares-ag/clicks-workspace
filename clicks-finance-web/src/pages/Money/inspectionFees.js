/**
 * The SOS inspection fee in the finance portal.
 *
 * A fee paid by card is taken through SkipCash before the job has a bill. It
 * is income on its own, never part of a job's revenue, and never cash a
 * technician holds. A fee dispatch put on the bill instead is an ordinary
 * line on that job.
 */

export const FEE_STATE_LABELS = {
  kept: "Kept",
  refunded: "Refunded",
  partly_refunded: "Partly refunded",
  refund_waiting: "Refund waiting",
};

/** What a payment row says, including a second payment for the same job. */
export function feeStateLabel(row) {
  const label = FEE_STATE_LABELS[row?.state] || row?.state || "";
  return row?.duplicate ? `${label} (paid twice)` : label;
}

/** The report shows the section once the fee is on, or has ever been used. */
export function showFees(fees) {
  return Boolean(fees && (fees.enabled || fees.payments > 0 || (fees.on_bill?.count || 0) > 0));
}

/** The finance job page only opens completed and cancelled jobs. */
export function canOpenFeeJob(row) {
  return Boolean(row?.job_id) && ["completed", "cancelled"].includes(row?.job_status);
}

/** One line for how a job's fee was settled. */
export function feeHeadline(fee) {
  if (!fee) return "";
  if (fee.how === "card") {
    if (fee.status === "refunded") return "Paid by card, then refunded";
    if (Number(fee.refunded_amount) > 0) return "Paid by card, partly refunded";
    return "Paid by card";
  }
  if (fee.how === "bill") return "On this job's bill";
  if (fee.status === "waived") return "Not charged";
  if (fee.status === "expired") return "Not paid in time";
  return "Not paid";
}

/** Where the money is counted, so it is neither missed nor counted twice. */
export function feeNote(fee) {
  if (!fee) return "";
  if (fee.how === "card") {
    return "Taken through SkipCash before the job was confirmed. It is not in this job's revenue and is not cash the technician holds: it is in the monthly report under Inspection fees.";
  }
  if (fee.how === "bill") {
    return "Dispatch confirmed the job without the card payment, so the fee is a line on this bill and is already in this job's revenue.";
  }
  if (fee.status === "waived") return "No inspection fee was charged on this job.";
  return "The customer did not pay the inspection fee by card.";
}
