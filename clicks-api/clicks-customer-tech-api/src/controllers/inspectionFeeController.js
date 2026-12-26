/**
 * The customer side of the SOS inspection fee: open the card checkout for a
 * held job, ask whether it has been paid, and take SkipCash's webhook for it.
 * The rules live in clicks-shared/services/inspectionFee.js.
 */
const mongoose = require("mongoose");
const { Job, Customer, PaymentAttempt } = require("../../../clicks-shared/models");
const {
  getSkipcashConfig,
  formatAmount,
  amountsMatch,
  isReusableStatus,
  buildTransactionId,
} = require("../../../clicks-shared/utils/skipcash");
const { getPayment } = require("../services/skipcashClient");
const {
  cardForCheckout,
  sameCard,
  assertNotMidPayment,
  createCheckoutPayment,
} = require("../../../clicks-shared/services/savedCards");
const {
  recordCreatedAttempt,
  ensureAttempt,
  cancelAttemptLocally,
  linkTooOld,
  linkReusable,
} = require("../../../clicks-shared/services/paymentAttempts");
const {
  FEE_KIND,
  feePayload,
  settleFeeAttempt,
  liveCheckFee,
  feeReceiptFor,
} = require("../../../clicks-shared/services/inspectionFee");
const { buildReceiptPdf, receiptFilename } = require("../../../clicks-shared/services/receiptPdf");
const { randomUUID } = require("crypto");
const { acquireLease, PROCESS_HOLDER } = require("../../../clicks-shared/services/opsLease");
const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");

const LOCK_MS = 20 * 1000;
const LOCK_WAIT_MS = 4000;

function fetchImplFor(req) {
  return req.app.get("skipcashFetch") || fetch;
}

async function waitForLease(key) {
  // A holder per request, not per process: two requests on the same instance
  // (a double tap) must exclude each other too.
  const holder = `${PROCESS_HOLDER}:${randomUUID()}`;
  const deadline = Date.now() + LOCK_WAIT_MS;
  for (;;) {
    const lease = await acquireLease(key, LOCK_MS, { holder });
    if (lease) return lease;
    if (Date.now() >= deadline) return null;
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
}

async function loadOwnJob(req, res) {
  const { id } = req.params;
  if (!mongoose.isValidObjectId(id)) {
    res.status(404).json({ error: "Job not found", code: "JOB_NOT_FOUND" });
    return null;
  }
  const job = await Job.findOne({ _id: id, customer_id: req.user.id });
  if (!job) {
    res.status(404).json({ error: "Job not found", code: "JOB_NOT_FOUND" });
    return null;
  }
  return job;
}

function stateResponse(job, extra = {}) {
  const fee = feePayload(job);
  return {
    fee,
    paid: fee?.status === "paid",
    job_status: job.job_status,
    confirmed: job.job_status !== "pending" || Boolean(job.assignedTechnician),
    ...extra,
  };
}

function sessionResponse(job, attempt, { amount, cfg, reused }) {
  return {
    ...stateResponse(job),
    already_paid: false,
    pay_url: attempt.pay_url,
    payment_id: attempt.provider_payment_id,
    amount,
    currency: attempt.currency || "QAR",
    return_url: cfg.returnUrl,
    reused: Boolean(reused),
  };
}

/**
 * Open (or reuse) the card checkout for the fee. A double tap or a second
 * phone gets the same live link, as with a job's own payment.
 */
const createSession = async (req, res) => {
  let lease = null;
  try {
    const cfg = getSkipcashConfig();
    if (!cfg.jobPayments) {
      return res.status(503).json({
        error: "Card payment is not available right now",
        code: "SKIPCASH_DISABLED",
      });
    }
    const job = await loadOwnJob(req, res);
    if (!job) return undefined;

    const status = job.inspection_fee?.status || "none";
    if (status === "paid") return res.json(stateResponse(job, { already_paid: true }));
    if (job.job_status === "cancelled" || !["due", "expired"].includes(status)) {
      return res.status(409).json({
        error: "This request is not waiting for an inspection fee",
        code: "INSPECTION_FEE_NOT_DUE",
        ...stateResponse(job),
      });
    }
    const amount = formatAmount(job.inspection_fee.amount);
    if (!amount) {
      return res.status(409).json({
        error: "There is no inspection fee to pay on this request",
        code: "INSPECTION_FEE_NOT_DUE",
      });
    }

    lease = await waitForLease(`inspection-fee-checkout:${job._id}`);
    if (!lease) {
      return res.status(409).json({
        error: "A payment is already being prepared for this request. Try again in a moment.",
        code: "CHECKOUT_BUSY",
      });
    }

    const fetchImpl = fetchImplFor(req);
    const card = await cardForCheckout(req.user.id, req.body?.card_id);
    const open = await PaymentAttempt.find({
      kind: FEE_KIND,
      fee_job_id: job._id,
      status: "pending",
    }).sort({ createdAt: -1 });
    for (const attempt of open) {
      let remote;
      try {
        remote = await getPayment(attempt.provider_payment_id, { fetchImpl });
      } catch {
        // SkipCash unreachable: hand back the stored link, not a second live one.
        if (
          attempt === open[0] &&
          attempt.pay_url &&
          !linkTooOld(attempt) &&
          amountsMatch(attempt.amount, amount) &&
          sameCard(attempt, card)
        ) {
          return res.json(sessionResponse(job, attempt, { amount, cfg, reused: true }));
        }
        continue;
      }
      const settled = await settleFeeAttempt(attempt, {
        source: "checkout",
        statusId: remote.statusId,
        amount: remote.amount,
        transactionId: remote.transactionId,
        visaId: remote.visaId,
        payUrl: remote.payUrl,
      });
      if (settled.state === "paid") {
        return res.json(stateResponse(await Job.findById(job._id), { already_paid: true }));
      }
      if (
        settled.state === "pending" &&
        isReusableStatus(remote.statusId) &&
        linkReusable(attempt, remote.statusId) &&
        (remote.payUrl || attempt.pay_url) &&
        amountsMatch(attempt.amount, amount) &&
        sameCard(attempt, card)
      ) {
        return res.json(sessionResponse(job, settled.attempt, { amount, cfg, reused: true }));
      }
      if (settled.state === "pending") {
        if (!sameCard(attempt, card)) assertNotMidPayment(remote.statusId);
        await cancelAttemptLocally(attempt._id, "superseded by a new fee checkout");
      }
    }

    const customer = job.customer_id ? await Customer.findById(job.customer_id) : null;
    const created = await createCheckoutPayment(
      {
        amount,
        customer,
        job,
        transactionId: buildTransactionId(job._id),
        custom1: job._id.toString(),
        custom2: FEE_KIND,
      },
      { card, fetchImpl }
    );
    if (!created.payUrl) {
      return res.status(502).json({
        error: "SkipCash did not return a payment URL",
        code: "SKIPCASH_NO_PAY_URL",
      });
    }
    const attempt = await recordCreatedAttempt({
      kind: FEE_KIND,
      feeJobId: job._id,
      customerId: job.customer_id,
      result: created,
      amount: Number(amount),
      createdBy: { type: req.user.role, id: req.user.id },
      savedCardId: card?._id || null,
    });
    if (created.statusId != null && Number(created.statusId) === 2) {
      const settled = await settleFeeAttempt(attempt, {
        source: "create",
        statusId: created.statusId,
        amount: created.amount || amount,
      });
      if (settled.state === "paid") {
        return res.json(stateResponse(await Job.findById(job._id), { already_paid: true }));
      }
    }
    return res.json(sessionResponse(job, attempt, { amount, cfg, reused: false }));
  } catch (err) {
    console.error("inspection fee checkout failed:", err.message);
    if (!err.status || err.status >= 500) captureHandledError(err, req);
    return res.status(err.status || 500).json({
      error: err.message || "Failed to start the inspection fee payment",
      code: err.code || "INSPECTION_FEE_CHECKOUT_FAILED",
    });
  } finally {
    if (lease) await lease.release().catch(() => {});
  }
};

/** The app's poll while the customer is paying: asks SkipCash, then answers. */
const getStatus = async (req, res) => {
  try {
    const job = await loadOwnJob(req, res);
    if (!job) return undefined;
    if (["due", "expired"].includes(job.inspection_fee?.status)) {
      await liveCheckFee(job._id, { fetchImpl: fetchImplFor(req) });
    }
    return res.json(stateResponse(await Job.findById(job._id)));
  } catch (err) {
    captureHandledError(err, req);
    return res.status(500).json({ error: "Could not check the inspection fee payment" });
  }
};

function receiptSummary(receipt, jobId) {
  return {
    _id: receipt._id,
    kind: receipt.kind,
    receipt_number: receipt.receipt_number || "",
    total_amount: Number(receipt.total_amount) || 0,
    payment_status: receipt.payment_status,
    payment_method: receipt.payment_method,
    refunded_amount: Number(receipt.refunded_amount) || 0,
    issued_at: receipt.issued_at,
    pdf_url: `/api/jobs/${jobId}/inspection-fee/receipt/download`,
  };
}

const NO_RECEIPT = {
  error: "There is no inspection fee receipt for this request",
  code: "INSPECTION_FEE_NO_RECEIPT",
};

/** The receipt for the fee the customer paid by card. */
const getReceipt = async (req, res) => {
  try {
    const job = await loadOwnJob(req, res);
    if (!job) return undefined;
    const receipt = await feeReceiptFor(job);
    if (!receipt) return res.status(404).json(NO_RECEIPT);
    return res.json({ receipt: receiptSummary(receipt, job._id) });
  } catch (err) {
    captureHandledError(err, req);
    return res.status(500).json({ error: "Could not load the inspection fee receipt" });
  }
};

const downloadReceipt = async (req, res) => {
  try {
    const own = await loadOwnJob(req, res);
    if (!own) return undefined;
    const receipt = await feeReceiptFor(own);
    if (!receipt) return res.status(404).json(NO_RECEIPT);
    const job = await Job.findById(own._id)
      .populate("assignedTechnician", "firstName lastName")
      .populate("customer_id", "first_name last_name phone_number email client_id")
      .lean();
    const doc = typeof receipt.toObject === "function" ? receipt.toObject() : receipt;
    const pdf = await buildReceiptPdf({ receipt: doc, job: job || {}, repairs: [], photos: [] });
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${receiptFilename(job || {}, doc)}"`
    );
    return res.send(pdf);
  } catch (err) {
    captureHandledError(err, req);
    return res.status(500).json({ error: "Could not download the inspection fee receipt" });
  }
};

/** SkipCash's webhook for a fee payment (routed here by skipcashController). */
async function handleWebhook(body, res, existing) {
  let attempt = existing;
  if (!attempt) {
    const job = mongoose.isValidObjectId(body.Custom1) ? await Job.findById(body.Custom1) : null;
    if (!job) return res.status(404).json({ error: "Job not found for the inspection fee payment" });
    attempt = await ensureAttempt({
      kind: FEE_KIND,
      providerPaymentId: body.PaymentId,
      feeJobId: job._id,
      customerId: job.customer_id,
      amount: Number(body.Amount || job.inspection_fee?.amount) || 0,
      transactionId: body.TransactionId,
    });
    if (!attempt) return res.status(400).json({ error: "SkipCash webhook without PaymentId" });
  }
  const result = await settleFeeAttempt(attempt, {
    source: "webhook",
    statusId: body.StatusId,
    amount: body.Amount,
    transactionId: body.TransactionId,
    visaId: body.VisaId,
  });
  return res.json({
    ok: true,
    outcome: result.outcome || null,
    attempt_status: result.attempt?.status,
    fee_status: result.job?.inspection_fee?.status || null,
    job_status: result.job?.job_status || null,
  });
}

module.exports = { createSession, getStatus, getReceipt, downloadReceipt, handleWebhook };
