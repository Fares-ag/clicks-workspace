/**
 * The SOS inspection fee (owner's decisions, 20 Nov 2026).
 *
 * When dispatch sends a technician to an SOS, the customer first pays a fixed
 * inspection fee by card. Until it is paid the job exists but is held: status
 * "pending", no technician, nobody notified. Paying it confirms the job: the
 * technician dispatch chose is assigned and told, exactly as an assignment at
 * creation would have been. The fee is ON TOP of the work: the job's own bill
 * and payment are untouched by it.
 *
 *  - Applies only to jobs created from an app SOS, only while card payment
 *    for jobs is on and SOS_INSPECTION_FEE_QAR is set. Off, nothing changes.
 *  - A car whose package covers emergencies does not pay it.
 *  - Dispatch can confirm a job without the payment (a real emergency, no
 *    card): the fee is then added to the bill and collected on site.
 *  - Not paid in time (SOS_INSPECTION_FEE_MINUTES, default 10): the request is
 *    marked expired and dispatch is alerted to call. A late payment is still
 *    honoured.
 *  - Refunds are raised automatically (a refund case another person
 *    approves, like every refund): when Sanad or the technician cancels
 *    before arriving, or the customer cancels before the technician sets off.
 *
 * The fee's card payments are PaymentAttempt rows of kind "inspection_fee"
 * keyed by `fee_job_id`, never `job_id`: everything that asks "what card
 * payments does this job have" keeps seeing only the job's own.
 */
const mongoose = require("mongoose");
const Job = require("../models/Job");
const PaymentAttempt = require("../models/PaymentAttempt");
const {
  getSkipcashConfig,
  isRefundedStatus,
  isRefundFailedStatus,
  isPendingRefundStatus,
} = require("../utils/skipcash");
const { alertOps, recordProviderResult, claimOutcome } = require("./paymentAttempts");

const FEE_KIND = "inspection_fee";
const HELD_STATUSES = ["due", "expired"];
/** The fee was taken by card: it has a receipt. */
const RECEIPT_STATUSES = ["paid", "refunded"];
/** Before the technician has set off (customer cancel still gets the fee back). */
const NOT_SET_OFF = ["pending", "assigned", "accepted"];
/** Before the technician has arrived (Sanad's cancel still gives it back). */
const NOT_ARRIVED = [...NOT_SET_OFF, "en_route"];

let assignmentNotifier = null;

/**
 * The customer-tech API registers how to tell a technician (and the customer)
 * about an assignment; the fee uses it when a payment confirms a job.
 */
function setAssignmentNotifier(fn) {
  assignmentNotifier = typeof fn === "function" ? fn : null;
}

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

/** What is configured. `enabled` also needs card payment for jobs to be on. */
function feeSetting(env = process.env) {
  const amount = Number(env.SOS_INSPECTION_FEE_QAR);
  const minutes = Number(env.SOS_INSPECTION_FEE_MINUTES);
  const configured = Number.isFinite(amount) && amount > 0;
  return {
    enabled: configured && getSkipcashConfig(env).jobPayments,
    amount: configured ? round2(amount) : 0,
    payMinutes: Number.isFinite(minutes) && minutes >= 1 && minutes <= 120 ? minutes : 10,
  };
}

async function carHasEmergencyCover(customerId, vehicleId, countryCode) {
  if (!customerId || !vehicleId) return false;
  try {
    const {
      getActiveListForVehicle,
      subscriptionCoversEmergency,
    } = require("./membershipEntitlement");
    // Only a package of the job's own market counts.
    for (const sub of await getActiveListForVehicle(customerId, vehicleId, { countryCode })) {
      if (await subscriptionCoversEmergency(sub)) return true;
    }
  } catch (err) {
    console.error("[inspection-fee] package lookup failed:", err.message);
  }
  return false;
}

/**
 * Decide the fee for a job that is about to be created.
 *
 * @returns {Promise<null | { hold: boolean, fee: object }>} null: no fee on
 *   this job. hold true: create the job held, with `fee` on it.
 */
async function decideForNewJob({
  sosRequestId,
  customerId,
  vehicleId,
  technicianId,
  waiveReason,
  adminId,
  country,
  insurerName,
  now = new Date(),
} = {}) {
  const setting = feeSetting();
  if (!setting.enabled || !sosRequestId || !customerId) return null;
  // The fee is paid by card before the technician sets off, so it only
  // exists where the job's market takes cards. A cash-only market has none.
  if (country && country.paymentAdapter !== "skipcash") return null;

  const why = String(waiveReason || "").trim();
  if (why) {
    return {
      hold: false,
      onSite: true,
      fee: {
        status: "waived",
        amount: setting.amount,
        requested_at: now,
        waived_at: now,
        waived_by: adminId || null,
        waived_reason: why.slice(0, 500),
        collect_on_site: true,
      },
    };
  }
  if (insurerName) {
    return {
      hold: false,
      onSite: false,
      fee: {
        status: "waived",
        amount: 0,
        requested_at: now,
        waived_at: now,
        waived_reason: `Covered by ${insurerName}`.slice(0, 500),
        collect_on_site: false,
      },
    };
  }
  if (await carHasEmergencyCover(customerId, vehicleId, country?.code)) {
    return {
      hold: false,
      onSite: false,
      fee: {
        status: "waived",
        amount: 0,
        requested_at: now,
        waived_at: now,
        waived_reason: "Covered by the car's package",
        collect_on_site: false,
      },
    };
  }
  return {
    hold: true,
    fee: {
      status: "due",
      amount: setting.amount,
      technician_id: technicianId || null,
      requested_at: now,
      due_until: new Date(now.getTime() + setting.payMinutes * 60 * 1000),
    },
  };
}

/** What the customer app is sent about the fee on a job. */
function feePayload(job) {
  const fee = job?.inspection_fee;
  if (!fee || !fee.status || fee.status === "none") return null;
  return {
    status: fee.status,
    amount: Number(fee.amount || 0),
    due_until: fee.due_until || null,
    paid_at: fee.paid_at || null,
    collect_on_site: fee.collect_on_site === true,
    // A fee paid by card has its own receipt (kept when it is refunded).
    receipt: Boolean(fee.attempt_id) && RECEIPT_STATUSES.includes(fee.status),
  };
}

/** Never lets a receipt problem stop a paid job from being confirmed. */
async function issueReceiptSafe(job, attempt) {
  try {
    return await require("./receipts").issueFeeReceipt(job, attempt);
  } catch (err) {
    alertOps("Inspection fee receipt could not be issued", {
      job_id: String(job?._id || ""),
      attempt_id: String(attempt?._id || ""),
      error: err.message,
    });
    return null;
  }
}

/**
 * The receipt for a job's card-paid fee, or null when there is none. Issues
 * it if the payment was applied without one (a fee paid before receipts
 * existed, or a receipt that failed at the time).
 */
async function feeReceiptFor(job) {
  const fee = job?.inspection_fee;
  if (!fee || !fee.attempt_id || !RECEIPT_STATUSES.includes(fee.status)) return null;
  const { findFeeReceipt, issueFeeReceipt } = require("./receipts");
  const existing = await findFeeReceipt(job._id);
  if (existing && existing.receipt_number) return existing;
  const attempt = await PaymentAttempt.findById(fee.attempt_id);
  if (!attempt) return existing || null;
  return issueFeeReceipt(job, attempt);
}

/** The fee is collected with the bill: one line on the job, added once. */
async function addOnSiteLine(job, technicianId) {
  const amount = Number(job?.inspection_fee?.amount || 0);
  if (!job?._id || !technicianId || !(amount > 0)) return false;
  const RepairProcedure = require("../models/RepairProcedure");
  const claimed = await Job.findOneAndUpdate(
    { _id: job._id, "inspection_fee.on_site_line_at": null },
    { $set: { "inspection_fee.on_site_line_at": new Date() } }
  );
  if (!claimed) return false;
  await RepairProcedure.create({
    job_id: job._id,
    technician_id: technicianId,
    name: "Inspection fee",
    description: "Inspection fee",
    quantity: 1,
    price: amount,
    cost: 0,
  });
  return true;
}

/**
 * Give a held job to the technician dispatch chose, if that is still
 * possible. Returns { assigned, reason }.
 */
async function assignHeldJob(job, { notify = true } = {}) {
  const technicianId = job?.inspection_fee?.technician_id;
  if (!job?._id) return { assigned: false, reason: "no_job" };
  if (job.job_status !== "pending" || job.assignedTechnician) {
    return { assigned: false, reason: "not_held" };
  }
  if (!technicianId) return { assigned: false, reason: "no_technician_chosen" };

  const Technician = require("../models/Technician");
  const technician = await Technician.findById(technicianId).select("currentStatus isActive status");
  if (!technician) return { assigned: false, reason: "technician_gone" };
  if (String(technician.currentStatus || "") === "Offline") {
    return { assigned: false, reason: "technician_offline" };
  }

  const now = new Date();
  const updated = await Job.findOneAndUpdate(
    { _id: job._id, job_status: "pending", assignedTechnician: null },
    { $set: { assignedTechnician: technicianId, job_status: "assigned", assigned_at: now } },
    { new: true }
  );
  if (!updated) return { assigned: false, reason: "not_held" };

  if (notify && assignmentNotifier) {
    try {
      await assignmentNotifier(String(updated._id));
    } catch (err) {
      console.error("[inspection-fee] technician notify failed:", err.message);
    }
  }
  return { assigned: true, job: updated };
}

async function tellCustomer(job, event, extra = {}) {
  if (!job?.customer_id) return;
  try {
    const { notifyCustomerSafe } = require("./notifyCustomer");
    await notifyCustomerSafe(String(job.customer_id), event, {
      job_id: String(job._id),
      sos_id: job.sos_request_id ? String(job.sos_request_id) : undefined,
      amount: Number(job.inspection_fee?.amount || 0),
      currency: job.currency || "QAR",
      due_until: job.inspection_fee?.due_until || undefined,
      ...extra,
    });
  } catch (err) {
    console.error(`[inspection-fee] customer notify (${event}) failed:`, err.message);
  }
}

/**
 * Something dispatch must act on, in the admin's notification bell (the
 * server log alone reaches nobody on shift). Once per job and kind.
 */
async function tellDispatch(job, kind, title, body) {
  try {
    const Notification = require("../models/Notification");
    await Notification.create({
      countryCode: require("./countryRegistry").countryCodeOf(job),
      audience: "admin",
      type: "job.inspection_fee",
      title,
      body,
      data: { job_id: String(job._id), kind },
      read_by: [],
      dedupe_key: `inspection-fee:${kind}:${job._id}`,
    });
  } catch (err) {
    if (err?.code !== 11000) {
      console.error("[inspection-fee] dispatch notification failed:", err.message);
    }
  }
}

function jobName(job) {
  return [job?.clientName, job?.job_reference ? `(${job.job_reference})` : ""]
    .filter(Boolean)
    .join(" ");
}

/** After a held job is created: the customer is asked to pay. */
async function announceDue(job) {
  await tellCustomer(job, "inspectionFeeDue");
}

async function raiseRefund(job, attempt, reason) {
  try {
    const { requestRefund } = require("./refunds");
    const refund = await requestRefund({
      jobId: job._id,
      attemptId: attempt._id,
      // Shown in the refund lists next to the job's own refunds.
      reason: `Inspection fee: ${reason}`,
      requestedBy: { type: "system", name: "Inspection fee" },
      source: FEE_KIND,
    });
    await Job.updateOne({ _id: job._id }, { $set: { "inspection_fee.refund_id": refund._id } });
    return refund;
  } catch (err) {
    alertOps("Inspection fee refund could not be raised", {
      job_id: String(job._id),
      attempt_id: String(attempt._id),
      error: err.message,
    });
    return null;
  }
}

/**
 * Apply what SkipCash says about one fee payment. A captured payment marks
 * the fee paid (once) and confirms the job; a second capture for the same job
 * is flagged for refund.
 *
 * @returns {Promise<{ state: "paid"|"pending"|"failed"|"refunded"|"refund_pending"|"refund_failed", attempt: object, job: object|null, outcome?: string }>}
 */
async function settleFeeAttempt(attempt, input = {}) {
  const recorded = await recordProviderResult(attempt, input);
  const current = recorded.attempt;
  const jobId = current.fee_job_id;
  let job = jobId ? await Job.findById(jobId) : null;

  // SkipCash reporting on a refund of this payment, as for any other payment.
  if (isRefundFailedStatus(input.statusId)) {
    const { recordProviderRefundFailed } = require("./refunds");
    const refund = await recordProviderRefundFailed({ attempt: current });
    return { state: "refund_failed", attempt: current, job, refund };
  }
  if (isPendingRefundStatus(input.statusId)) {
    return { state: "refund_pending", attempt: current, job };
  }
  if (isRefundedStatus(input.statusId)) {
    const { recordProviderRefund } = require("./refunds");
    const refund = await recordProviderRefund({ attempt: current, amount: input.amount });
    return {
      state: "refunded",
      attempt: (await PaymentAttempt.findById(current._id)) || current,
      job: jobId ? await Job.findById(jobId) : null,
      refund,
    };
  }

  if (current.status !== "paid") {
    const failed = ["failed", "cancelled", "rejected"].includes(current.status);
    return { state: failed ? "failed" : "pending", attempt: current, job };
  }
  if (!job) {
    alertOps("Inspection fee paid for a job that no longer exists", {
      attempt_id: String(current._id),
    });
    return { state: "paid", attempt: current, job: null, outcome: current.outcome || null };
  }
  if (current.outcome) {
    return { state: "paid", attempt: current, job, outcome: current.outcome, alreadyPaid: true };
  }

  const paidAt = current.paid_at || new Date();
  const applied = await Job.findOneAndUpdate(
    { _id: job._id, "inspection_fee.status": { $in: HELD_STATUSES } },
    {
      $set: {
        "inspection_fee.status": "paid",
        "inspection_fee.paid_at": paidAt,
        "inspection_fee.attempt_id": current._id,
      },
    },
    { new: true }
  );

  if (!applied) {
    // Already paid by another link, or waived meanwhile: this money is extra.
    const claimed = await claimOutcome(current._id, "duplicate_capture", {
      expected_amount: Number(job.inspection_fee?.amount || 0),
    });
    if (claimed) {
      await raiseRefund(job, claimed, "paid twice, or no longer due");
      alertOps("Inspection fee captured when none was due", {
        job_id: String(job._id),
        attempt_id: String(current._id),
        fee_status: job.inspection_fee?.status || "none",
      });
    }
    return { state: "paid", attempt: claimed || current, job, outcome: "duplicate_capture" };
  }

  const claimed = await claimOutcome(current._id, "applied", {
    expected_amount: Number(applied.inspection_fee?.amount || 0),
  });
  job = applied;
  await issueReceiptSafe(job, claimed || current);

  if (job.job_status === "cancelled") {
    // Paid after the request was cancelled: give it back.
    await raiseRefund(job, claimed || current, "the request was cancelled before the fee was paid");
    return { state: "paid", attempt: claimed || current, job, outcome: "applied" };
  }

  const result = await assignHeldJob(job);
  if (result.assigned) {
    job = result.job;
  } else if (result.reason !== "not_held") {
    alertOps("Inspection fee paid: the job needs a technician", {
      job_id: String(job._id),
      reason: result.reason,
    });
    await tellDispatch(
      job,
      "paid_unassigned",
      "Inspection fee paid: assign a technician",
      `${jobName(job) || "A customer"} has paid. The technician chosen could not be assigned.`
    );
    await tellCustomer(job, "inspectionFeePaid");
  }
  return { state: "paid", attempt: claimed || current, job, outcome: "applied" };
}

/** Ask SkipCash about this job's open fee payments (customer polling). */
async function liveCheckFee(jobId, { fetchImpl, source = "poll" } = {}) {
  const { getPayment } = require("./skipcashClient");
  const open = await PaymentAttempt.find({ kind: FEE_KIND, fee_job_id: jobId, status: "pending" }).sort({
    createdAt: -1,
  });
  for (const attempt of open) {
    try {
      const remote = await getPayment(attempt.provider_payment_id, { fetchImpl });
      const settled = await settleFeeAttempt(attempt, {
        source,
        statusId: remote.statusId,
        amount: remote.amount,
        transactionId: remote.transactionId,
        visaId: remote.visaId,
        payUrl: remote.payUrl,
      });
      if (settled.state === "paid") return settled;
    } catch (err) {
      console.error("[inspection-fee] live check failed:", err.message);
    }
  }
  return null;
}

/**
 * Dispatch confirms a held job without the payment. The fee goes on the bill
 * (collected on site) unless `collectOnSite` is false.
 */
async function waiveFee({ jobId, adminId, reason, collectOnSite = true } = {}) {
  const why = String(reason || "").trim();
  if (!why) {
    const err = new Error("A reason is required to confirm a job without the inspection fee");
    err.status = 400;
    err.code = "REASON_REQUIRED";
    throw err;
  }
  const now = new Date();
  const job = await Job.findOneAndUpdate(
    { _id: jobId, "inspection_fee.status": { $in: HELD_STATUSES } },
    {
      $set: {
        "inspection_fee.status": "waived",
        "inspection_fee.waived_at": now,
        "inspection_fee.waived_by": adminId || null,
        "inspection_fee.waived_reason": why.slice(0, 500),
        "inspection_fee.collect_on_site": collectOnSite !== false,
      },
    },
    { new: true }
  );
  if (!job) {
    const err = new Error("This job is not waiting for an inspection fee");
    err.status = 409;
    err.code = "INSPECTION_FEE_NOT_DUE";
    throw err;
  }
  // The admin API tells the technician itself (through the outbox).
  const result = await assignHeldJob(job, { notify: false });
  const current = result.assigned ? result.job : job;
  if (collectOnSite !== false && current.assignedTechnician) {
    await addOnSiteLine(current, current.assignedTechnician);
  }
  return { job: await Job.findById(current._id), assigned: result.assigned, reason: result.reason || null };
}

/**
 * Held jobs whose time to pay has run out: marked expired, dispatch alerted,
 * the customer told. The job stays held so dispatch can call, confirm it
 * anyway, or cancel it; a payment that still arrives is honoured.
 */
async function expireOverdueFees({ now = new Date(), limit = 100, fetchImpl } = {}) {
  const overdue = await Job.find({
    "inspection_fee.status": "due",
    "inspection_fee.due_until": { $lte: now },
    job_status: "pending",
  })
    .select("_id")
    .limit(limit)
    .lean();
  let expired = 0;
  for (const row of overdue) {
    // A payment may have landed without its webhook: look before giving up.
    const paid = await liveCheckFee(row._id, { source: "sweep", fetchImpl }).catch(() => null);
    if (paid) continue;
    const job = await Job.findOneAndUpdate(
      { _id: row._id, "inspection_fee.status": "due" },
      { $set: { "inspection_fee.status": "expired", "inspection_fee.expired_at": now } },
      { new: true }
    );
    if (!job) continue;
    expired += 1;
    alertOps("Inspection fee not paid in time: call the customer", {
      job_id: String(job._id),
      job_reference: job.job_reference || null,
    });
    await tellDispatch(
      job,
      "expired",
      "Inspection fee not paid: call the customer",
      `${jobName(job) || "A customer"} did not pay in time. The request is still open.`
    );
    await tellCustomer(job, "inspectionFeeExpired");
  }
  return { checked: overdue.length, expired };
}

/**
 * A job with a paid fee was cancelled. Raises the refund when the rule says
 * the customer gets it back. `statusBefore` is the job's status before the
 * cancel.
 */
async function refundOnCancel(job, { actor, statusBefore } = {}) {
  const fee = job?.inspection_fee;
  if (!fee || fee.status !== "paid" || !fee.attempt_id || fee.refund_id) return null;
  const refundable =
    actor === "customer" ? NOT_SET_OFF.includes(statusBefore) : NOT_ARRIVED.includes(statusBefore);
  if (!refundable) return null;
  const attempt = await PaymentAttempt.findById(fee.attempt_id);
  if (!attempt) return null;
  return raiseRefund(
    job,
    attempt,
    actor === "customer"
      ? "the customer cancelled before the technician set off"
      : "cancelled by Sanad before the technician arrived"
  );
}

/** A fee refund went through: the job says so. */
async function markRefunded(attempt) {
  if (!attempt || attempt.kind !== FEE_KIND || !attempt.fee_job_id) return;
  await Job.updateOne(
    { _id: attempt.fee_job_id, "inspection_fee.attempt_id": attempt._id },
    { $set: { "inspection_fee.status": "refunded", "inspection_fee.refunded_at": new Date() } }
  );
}

/**
 * Every minute, on whichever instance holds the lease: expire overdue fees.
 */
function startInspectionFeeSweeper({ intervalMs = 60 * 1000 } = {}) {
  const { acquireLease } = require("./opsLease");
  const handle = { interval: null, stopped: false, inFlight: false };
  const tick = async () => {
    if (handle.stopped || handle.inFlight) return;
    handle.inFlight = true;
    try {
      if (!feeSetting().enabled) return;
      const lease = await acquireLease("inspection-fee:expire", Math.max(1000, intervalMs - 5000));
      if (!lease) return;
      await expireOverdueFees();
    } catch (err) {
      console.error("[inspection-fee] sweep failed:", err.message);
    } finally {
      handle.inFlight = false;
    }
  };
  handle.interval = setInterval(tick, intervalMs);
  handle.interval.unref?.();
  handle.tick = tick;
  return handle;
}

module.exports = {
  FEE_KIND,
  feeSetting,
  decideForNewJob,
  feePayload,
  addOnSiteLine,
  assignHeldJob,
  announceDue,
  settleFeeAttempt,
  liveCheckFee,
  waiveFee,
  expireOverdueFees,
  refundOnCancel,
  markRefunded,
  feeReceiptFor,
  setAssignmentNotifier,
  startInspectionFeeSweeper,
  isValidJobId: (id) => mongoose.isValidObjectId(String(id)),
};
