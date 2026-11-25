/**
 * The SOS inspection fee, as the admin shows it. A job dispatch creates from
 * an SOS waits for the customer's card payment (QAR 100 unless changed);
 * paying it assigns the technician dispatch chose. Dispatch can confirm the
 * job without the payment, with a reason.
 */

/** "6:12" from milliseconds; "0:00" once the time is up. */
export function formatTimeLeft(ms) {
  const total = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

function money(amount) {
  const n = Number(amount) || 0;
  return `QAR ${Number.isInteger(n) ? n : n.toFixed(2)}`;
}

/**
 * What to show for a job's fee, or null when it has none.
 *
 * tone: "pending" (waiting, nothing to do yet), "alert" (dispatch must act),
 * "ok" (settled), "muted" (history).
 */
export function feeView(job, now = Date.now()) {
  const fee = job?.inspection_fee;
  const status = fee?.status;
  if (!fee || !status || status === "none") return null;
  const amount = money(fee.amount);
  const unassigned = job.job_status === "pending" && !job.assignedTechnician;

  if (status === "due") {
    const left = fee.due_until ? new Date(fee.due_until).getTime() - now : null;
    return {
      state: "due",
      tone: "pending",
      label: "Awaiting inspection fee",
      detail:
        left == null
          ? `${amount}, not paid yet`
          : left > 0
            ? `${amount}, ${formatTimeLeft(left)} left to pay`
            : `${amount}, time to pay is up`,
    };
  }
  if (status === "expired") {
    return {
      state: "expired",
      tone: "alert",
      label: "Fee not paid: call the customer",
      detail: `${amount} was not paid in time. The request is still open.`,
    };
  }
  if (status === "paid" && unassigned) {
    return {
      state: "paid_unassigned",
      tone: "alert",
      label: "Fee paid: assign a technician",
      detail: `${amount} is paid, but the technician chosen could not be assigned.`,
    };
  }
  if (status === "paid") {
    return { state: "paid", tone: "ok", label: "Inspection fee paid", detail: `${amount} by card` };
  }
  if (status === "waived") {
    const onBill = fee.collect_on_site === true;
    return {
      state: "waived",
      tone: "muted",
      label: onBill ? "Inspection fee on the bill" : "No inspection fee",
      detail: [onBill ? `${amount}, collected on site` : null, fee.waived_reason || null]
        .filter(Boolean)
        .join(". "),
    };
  }
  if (status === "refunded") {
    return { state: "refunded", tone: "muted", label: "Inspection fee refunded", detail: amount };
  }
  return null;
}

/** The job is still waiting for the payment: dispatch may confirm it anyway. */
export function canConfirmWithoutPayment(job) {
  const status = job?.inspection_fee?.status;
  return (status === "due" || status === "expired") && job?.job_status !== "cancelled";
}

/** A fee paid by card has its own receipt (kept when it is refunded). */
export function hasFeeReceipt(job) {
  const fee = job?.inspection_fee;
  return Boolean(fee?.attempt_id) && (fee.status === "paid" || fee.status === "refunded");
}

/** The dispatch form's note for an SOS job, or null when the fee is off. */
export function dispatchFeeNote(setting) {
  if (!setting?.enabled) return null;
  return `The customer is asked to pay ${money(setting.amount)} in the app first. The technician you choose is assigned once it is paid (${setting.pay_minutes} minutes to pay).`;
}
