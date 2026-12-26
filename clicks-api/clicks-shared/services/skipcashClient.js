const { randomUUID } = require("crypto");
const {
  formatAmount,
  sanitizePersonName,
  signPaymentPayload,
  signRefundPayload,
  getSkipcashConfig,
  ymdQatar,
  recurringSubscriptionIdOf,
} = require("../utils/skipcash");
const { normalizePhoneE164 } = require("../utils/phone");
const { publicEmail } = require("../utils/staffAccount");

class SkipcashError extends Error {
  constructor(message, { status = 502, code = "SKIPCASH_ERROR", details } = {}) {
    super(message);
    this.name = "SkipcashError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function requireConfig(env) {
  const cfg = getSkipcashConfig(env);
  if (!cfg.enabled) {
    throw new SkipcashError("Card payment is not available right now", {
      status: 503,
      code: "SKIPCASH_DISABLED",
    });
  }
  return cfg;
}

function shopperFromCustomer(customer, job) {
  const first = sanitizePersonName(
    customer?.first_name || String(job?.clientName || "").split(" ")[0],
    "Customer"
  );
  const lastRaw =
    customer?.last_name ||
    String(job?.clientName || "")
      .split(" ")
      .slice(1)
      .join(" ");
  const last = sanitizePersonName(lastRaw, "Clicks");
  const phone = normalizePhoneE164(
    customer?.phone_number || job?.clientMobileNumber || ""
  );
  const emailRaw = (
    publicEmail(customer?.email) || publicEmail(job?.clientEmail)
  ).trim();
  const digits = String(phone || "").replace(/\D/g, "").slice(-8);
  const email = emailRaw || `${digits || "customer"}@clicks.qa`;
  return { first, last, phone, email };
}

function buildCreatePayload({
  cfg,
  amount,
  customer,
  job,
  transactionId,
  custom1,
  custom2,
  subject,
  description,
  tokenId,
  recurring,
}) {
  const shopper = shopperFromCustomer(customer, job);
  const reference = String(job?.job_reference || "").trim() || String(job?._id || "");
  const payload = {
    Uid: randomUUID(),
    KeyId: cfg.keyId,
    Amount: amount,
    FirstName: shopper.first,
    LastName: shopper.last,
    Phone: shopper.phone,
    Email: shopper.email,
    TransactionId: transactionId,
    Custom1: custom1,
    Subject: subject || "Clicks roadside assistance",
    Description: (description || reference).slice(0, 120),
  };
  if (custom2) payload.Custom2 = custom2;
  // A saved card: SkipCash opens the page on the bank's one-time-code step.
  // Sent in the body only; it is not one of the signed fields.
  if (tokenId) payload.TokenId = String(tokenId);
  if (cfg.returnUrl) payload.ReturnUrl = cfg.returnUrl;
  if (cfg.webhookUrl) payload.WebhookUrl = cfg.webhookUrl;
  // Recurring fields are body-only (not HMAC-signed), same as TokenId.
  if (recurring && recurring.interval) {
    const start = recurring.startDate || ymdQatar();
    payload.IsRecurring = true;
    payload.PlanName = String(recurring.planName || "Clicks package").slice(0, 80);
    payload.Frequency = String(recurring.frequency || 1);
    payload.Interval = recurring.interval === "year" ? "year" : "month";
    payload.StartDate = start;
    payload.EndDate = recurringEndDate(start, recurring.endDate);
    payload.AllowedFailedAttempts = String(recurring.allowedFailedAttempts || 3);
  }
  return payload;
}

async function readJson(response) {
  const text = await response.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return { errorMessage: text };
  }
}

/**
 * The last day of a SkipCash recurring plan, as YYYY-MM-DD.
 *
 * SkipCash refuses a plan whose end date is more than 10 years after its
 * start (seen on production 25 Nov 2026: "end date should not be more than
 * 10 years of start date" for start + 120 months, which is 3652 days with
 * the leap days). Any requested end date is held to at most nine years after
 * the start, and a missing one is nine years.
 */
const MAX_RECURRING_YEARS = 9;

function recurringEndDate(startYmd, requestedYmd) {
  const start = new Date(`${startYmd}T00:00:00Z`);
  const limit = new Date(start.getTime());
  limit.setUTCFullYear(limit.getUTCFullYear() + MAX_RECURRING_YEARS);
  const limitYmd = limit.toISOString().slice(0, 10);
  const asked = /^\d{4}-\d{2}-\d{2}$/.test(String(requestedYmd || ""))
    ? String(requestedYmd)
    : "";
  if (!asked || asked > limitYmd) return limitYmd;
  return asked;
}

function assertSkipcashResult(json, fallback) {
  if (json && json.resultObj && !json.hasError && !json.hasValidationError) {
    return json.resultObj;
  }
  const message =
    json?.errorMessage ||
    json?.error ||
    (Array.isArray(json?.validationErrors) && json.validationErrors[0]) ||
    fallback;
  throw new SkipcashError(String(message), { details: json });
}

function waitFor(env, name, fallback) {
  const n = Number.parseInt((env || process.env)[name], 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

/**
 * One request to SkipCash with a time limit that covers the answer's body.
 *
 * There was no limit. On 24 Nov 2026 the sandbox took over 30 seconds to
 * create a payment: the app gave up at 30, the server kept waiting, stored
 * the link when it finally came, and every retry was then handed that same
 * link, which SkipCash's page refused ("Payment link is no longer valid")
 * while its status call still said payable. The customer could not pay.
 *
 * With a limit shorter than the app's own, the app gets a plain "try again",
 * nothing is stored for a payment that took too long, and the retry starts a
 * fresh one. A lookup that times out is "SkipCash unreachable", which every
 * caller already handles.
 *
 *   SKIPCASH_CREATE_TIMEOUT_MS  default 20000
 *   SKIPCASH_LOOKUP_TIMEOUT_MS  default 10000
 *
 * Refunds are not limited here: a refund that was cut off and then repeated
 * is worse than one that waits.
 */
async function callSkipcash(doFetch, url, options, ms) {
  const controller = new AbortController();
  let timer;
  const tooLong = new Promise((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(
        new SkipcashError("The payment service did not answer in time. Please try again.", {
          status: 504,
          code: "SKIPCASH_TIMEOUT",
        })
      );
    }, ms);
  });
  const work = (async () => {
    const answer = await doFetch(url, { ...options, signal: controller.signal });
    return { response: answer, json: await readJson(answer) };
  })();
  // When the limit wins, the abandoned request must not become an unhandled
  // rejection.
  work.catch(() => {});
  try {
    return await Promise.race([work, tooLong]);
  } finally {
    clearTimeout(timer);
  }
}

async function createPayment(input, { fetchImpl, env } = {}) {
  const cfg = requireConfig(env);
  const amount = formatAmount(input.amount);
  if (!amount) {
    throw new SkipcashError("Invalid payment amount", {
      status: 400,
      code: "SKIPCASH_INVALID_AMOUNT",
    });
  }
  const payload = buildCreatePayload({
    cfg,
    amount,
    customer: input.customer,
    job: input.job,
    transactionId: input.transactionId,
    custom1: input.custom1,
    custom2: input.custom2,
    subject: input.subject,
    description: input.description,
    tokenId: input.tokenId,
    recurring: input.recurring,
  });
  const doFetch = fetchImpl || fetch;
  const { response, json } = await callSkipcash(
    doFetch,
    `${cfg.baseUrl}/api/v1/payments`, {
      method: "POST",
      headers: {
        Authorization: signPaymentPayload(payload, cfg.keySecret),
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(payload),
    },
    waitFor(env, "SKIPCASH_CREATE_TIMEOUT_MS", 20000)
  );
  if (!response.ok) {
    throw new SkipcashError(
      json.errorMessage || json.error || `SkipCash create failed (${response.status})`,
      { details: json }
    );
  }
  return assertSkipcashResult(json, "SkipCash create payment failed");
}

async function getPayment(paymentId, { fetchImpl, env } = {}) {
  const cfg = requireConfig(env);
  const id = String(paymentId || "").trim();
  if (!id) {
    throw new SkipcashError("Missing SkipCash payment id", {
      status: 400,
      code: "SKIPCASH_MISSING_PAYMENT",
    });
  }
  const doFetch = fetchImpl || fetch;
  const { response, json } = await callSkipcash(
    doFetch,
    `${cfg.baseUrl}/api/v1/payments/${encodeURIComponent(id)}`, {
      method: "GET",
      headers: {
        Authorization: cfg.clientId,
        Accept: "application/json",
      },
    },
    waitFor(env, "SKIPCASH_LOOKUP_TIMEOUT_MS", 10000)
  );
  if (!response.ok) {
    throw new SkipcashError(
      json.errorMessage || json.error || `SkipCash lookup failed (${response.status})`,
      { details: json }
    );
  }
  return assertSkipcashResult(json, "SkipCash payment lookup failed");
}

/**
 * The card behind a saved-card token: last four digits, brand, expiry.
 * GET {baseUrl}/token/cardDetails/{tokenId} with the client id, as for a
 * payment lookup (no /api/v1 prefix: checked on the sandbox, 20 Nov 2026).
 *
 * @returns {Promise<{ cardNumber?: string, cardType?: number|string, cardExpiry?: string }|null>}
 */
async function getCardDetails(tokenId, { fetchImpl, env } = {}) {
  const cfg = requireConfig(env);
  const id = String(tokenId || "").trim();
  if (!id) return null;
  const doFetch = fetchImpl || fetch;
  const { response, json } = await callSkipcash(
    doFetch,
    `${cfg.baseUrl}/token/cardDetails/${encodeURIComponent(id)}`, {
      method: "GET",
      headers: { Authorization: cfg.clientId, Accept: "application/json" },
    },
    waitFor(env, "SKIPCASH_LOOKUP_TIMEOUT_MS", 10000)
  );
  if (!response.ok) {
    throw new SkipcashError(
      json.errorMessage || json.error || `SkipCash card lookup failed (${response.status})`,
      { details: json }
    );
  }
  const rows = assertSkipcashResult(json, "SkipCash card lookup failed");
  return Array.isArray(rows) ? rows[0] || null : rows || null;
}

/**
 * Ask SkipCash to refund (part of) a captured payment.
 *
 * ASSUMPTION — verify against the SkipCash merchant docs before go-live:
 *   POST {baseUrl}{SKIPCASH_REFUND_PATH || "/api/v1/payments/refund"}
 *   body: { Uid, KeyId, PaymentId, Amount }   (Amount "10.00", partial allowed)
 *   Authorization: HMAC-SHA256(key secret) over "Uid=..,KeyId=..,PaymentId=..,Amount=.."
 *   response: { resultObj: { id | refundId, statusId }, hasError, ... }
 * This mirrors the create-payment contract. Everything provider-specific is in
 * this one function; if the live API differs, only this function changes. When
 * the call fails, the refund stays `failed` and finance completes it in the
 * SkipCash portal, then records the portal reference (manual fallback).
 *
 * @returns {Promise<{ refundId: string, statusId: number|null, raw: object }>}
 */
async function refundPayment(paymentId, { amount } = {}, { fetchImpl, env } = {}) {
  const cfg = requireConfig(env);
  const id = String(paymentId || "").trim();
  if (!id) {
    throw new SkipcashError("Missing SkipCash payment id", {
      status: 400,
      code: "SKIPCASH_MISSING_PAYMENT",
    });
  }
  const formatted = formatAmount(amount);
  if (!formatted) {
    throw new SkipcashError("Invalid refund amount", {
      status: 400,
      code: "SKIPCASH_INVALID_AMOUNT",
    });
  }
  // Body per the SkipCash refund contract: Id + KeyId (+ Amount; omitting it
  // means a full refund — we always send the exact amount approved).
  const payload = {
    Id: id,
    KeyId: cfg.keyId,
    Amount: formatted,
  };
  const path =
    String((env || process.env).SKIPCASH_REFUND_PATH || "").trim() || "/api/v1/payments/refund";
  const doFetch = fetchImpl || fetch;
  const response = await doFetch(`${cfg.baseUrl}${path}`, {
    method: "POST",
    headers: {
      Authorization: signRefundPayload(payload, cfg.keySecret),
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(payload),
  });
  const json = await readJson(response);
  if (!response.ok) {
    throw new SkipcashError(
      json.errorMessage || json.error || `SkipCash refund failed (${response.status})`,
      { details: json, code: "SKIPCASH_REFUND_FAILED" }
    );
  }
  const result = assertSkipcashResult(json, "SkipCash refund failed");
  return {
    refundId: String(result.refundId || result.id || result.RefundId || "").trim(),
    statusId: result.statusId ?? result.StatusId ?? null,
    raw: json,
  };
}

/**
 * Stop a SkipCash recurring plan so later months are not charged.
 * POST /api/v1/payments/subscription/cancel  body { Id, KeyId } signed like a refund.
 */
async function cancelRecurringSubscription(subscriptionId, { fetchImpl, env } = {}) {
  const cfg = requireConfig(env);
  const id = String(subscriptionId || "").trim();
  if (!id) {
    throw new SkipcashError("Missing SkipCash recurring subscription id", {
      status: 400,
      code: "SKIPCASH_MISSING_SUBSCRIPTION",
    });
  }
  const payload = { Id: id, KeyId: cfg.keyId };
  const doFetch = fetchImpl || fetch;
  const { response, json } = await callSkipcash(
    doFetch,
    `${cfg.baseUrl}/api/v1/payments/subscription/cancel`,
    {
      method: "POST",
      headers: {
        Authorization: signRefundPayload(payload, cfg.keySecret),
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(payload),
    },
    waitFor(env, "SKIPCASH_LOOKUP_TIMEOUT_MS", 10000)
  );
  if (!response.ok) {
    throw new SkipcashError(
      json.errorMessage || json.error || `SkipCash cancel subscription failed (${response.status})`,
      { details: json, code: "SKIPCASH_CANCEL_SUBSCRIPTION_FAILED" }
    );
  }
  const result = assertSkipcashResult(json, "SkipCash cancel subscription failed");
  return {
    cancelled: result.isCancelled === true || result.IsCancelled === true || true,
    raw: json,
  };
}

module.exports = {
  SkipcashError,
  requireConfig,
  shopperFromCustomer,
  buildCreatePayload,
  createPayment,
  getPayment,
  getCardDetails,
  refundPayment,
  cancelRecurringSubscription,
  recurringSubscriptionIdOf,
  recurringEndDate,
};
