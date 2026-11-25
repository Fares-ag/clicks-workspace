/**
 * In-memory SkipCash for integration tests, injected through the existing
 * `app.set("skipcashFetch", fetchImpl)` / `{ fetchImpl }` pattern.
 *
 *   const sc = fakeSkipcash();
 *   techApp.set("skipcashFetch", sc.fetch);
 *   sc.setStatus(paymentId, 2);           // customer paid
 *   await sendWebhook(techApp, { PaymentId, Amount, StatusId: 2, Custom1 });
 */
const request = require("supertest");
const { signWebhookPayload } = require("../../clicks-shared/utils/skipcash");

const SECRET = "skipcash-ws-de-secret";
const KEY_ID = "11111111-1111-1111-1111-111111111111";
const CLIENT_ID = "skipcash-client-id";

function configureSkipcashEnv() {
  process.env.SKIPCASH_KEY_ID = KEY_ID;
  process.env.SKIPCASH_KEY_SECRET = SECRET;
  process.env.SKIPCASH_CLIENT_ID = CLIENT_ID;
  process.env.SKIPCASH_ENV = "sandbox";
  process.env.SKIPCASH_RETURN_URL = "https://clicks.qa/app/skipcash-return";
  process.env.SKIPCASH_WEBHOOK_URL = "https://clicks-tech-api-production.up.railway.app/api/webhooks/skipcash";
  delete process.env.SKIPCASH_WEBHOOK_SECRET;
  delete process.env.SKIPCASH_ENABLED;
}

function jsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(body),
  };
}

function ok(resultObj) {
  return jsonResponse({
    resultObj,
    returnCode: 200,
    errorCode: 0,
    hasError: false,
    hasValidationError: false,
  });
}

let seq = 0;

function fakeSkipcash() {
  const payments = new Map();
  // Saved-card tokens SkipCash knows: token id -> card details.
  const tokens = new Map();
  const calls = { create: 0, get: 0, refund: 0, cardDetails: 0, cancelSubscription: 0 };
  const refunds = [];
  const cancelledSubscriptions = [];
  let failRefund = null;
  let failGet = false;
  let lastCreateBody = null;

  async function fetchImpl(url, opts = {}) {
    const method = String(opts.method || "GET").toUpperCase();
    const path = String(url).replace(/^https?:\/\/[^/]+/, "");
    if (method === "POST" && path === "/api/v1/payments/refund") {
      calls.refund += 1;
      const body = JSON.parse(opts.body || "{}");
      refunds.push({ body, authorization: opts.headers?.Authorization });
      if (failRefund) return jsonResponse({ hasError: true, errorMessage: failRefund }, 400);
      const p = payments.get(body.Id);
      if (p) p.refunded = (p.refunded || 0) + Number(body.Amount);
      return ok({ id: `refund-${refunds.length}`, statusId: 7 });
    }
    if (method === "POST" && path === "/api/v1/payments/subscription/cancel") {
      calls.cancelSubscription += 1;
      const body = JSON.parse(opts.body || "{}");
      cancelledSubscriptions.push(body.Id);
      return ok({ isCancelled: true, message: "Subscription cancel" });
    }
    if (method === "POST" && path === "/api/v1/payments") {
      calls.create += 1;
      const body = JSON.parse(opts.body || "{}");
      lastCreateBody = body;
      if (body.TokenId && !tokens.has(String(body.TokenId))) {
        // As the sandbox answers a token it does not know (20 Nov 2026).
        return jsonResponse(
          {
            returnCode: 400,
            errorCode: 0,
            errorMessage: "Unknown card token id!",
            validationErrors: [{ propertyName: "TokenId", errorMessage: "Unknown card token id!" }],
            hasError: false,
            hasValidationError: true,
          },
          400
        );
      }
      seq += 1;
      const id = `pay-${Date.now().toString(36)}-${seq}`;
      const payment = {
        id,
        statusId: 0,
        amount: String(body.Amount),
        currency: "QAR",
        payUrl: `https://skipcashtest.azurewebsites.net/pay/${id}`,
        transactionId: body.TransactionId,
        custom1: body.Custom1,
        custom2: body.Custom2,
        created: new Date().toISOString(),
        // Empty until the customer ticks "Save Card" and pays.
        tokenId: "",
        cardType: "Credit Card",
        cardNumber: null,
        // The saved card this payment was opened for, if any.
        paidWithToken: body.TokenId ? String(body.TokenId) : "",
        recurringSubscriptionId: body.IsRecurring ? `rec-${id}` : "",
        isRecurring: Boolean(body.IsRecurring),
      };
      payments.set(id, payment);
      return ok({ ...payment });
    }
    if (method === "GET" && path.startsWith("/token/cardDetails/")) {
      calls.cardDetails += 1;
      if (failGet) return jsonResponse({ errorMessage: "unavailable" }, 503);
      const ids = decodeURIComponent(path.slice("/token/cardDetails/".length)).split("|");
      return ok(ids.map((id) => tokens.get(id)).filter(Boolean));
    }
    if (method === "GET" && path.startsWith("/api/v1/payments/")) {
      calls.get += 1;
      if (failGet) return jsonResponse({ errorMessage: "unavailable" }, 503);
      const id = decodeURIComponent(path.slice("/api/v1/payments/".length));
      const payment = payments.get(id);
      if (!payment) return jsonResponse({ errorMessage: "not found" }, 404);
      return ok({ ...payment });
    }
    return jsonResponse({ errorMessage: `unexpected ${method} ${path}` }, 500);
  }

  return {
    fetch: fetchImpl,
    payments,
    tokens,
    calls,
    /**
     * The customer ticked "Save Card" on SkipCash's page for this payment:
     * once paid it carries a token, and SkipCash can describe the card.
     */
    saveCardOn(id, { tokenId, cardNumber = "411111******1111", cardType = 1, cardExpiry = "03/2031" } = {}) {
      const p = payments.get(id);
      if (!p) throw new Error(`fake SkipCash has no payment ${id}`);
      p.tokenId = tokenId;
      p.cardNumber = cardNumber;
      p.scheme = Number(cardType) === 2 ? "MASTERCARD" : "VISA";
      tokens.set(tokenId, { cardNumber: String(cardNumber).slice(-4), cardType, cardExpiry });
      return p;
    },
    /** SkipCash stops accepting a token (card replaced by the bank, say). */
    forgetToken(tokenId) {
      tokens.delete(tokenId);
    },
    refunds,
    cancelledSubscriptions,
    lastCreateBody() {
      return lastCreateBody;
    },
    setStatus(id, statusId) {
      const p = payments.get(id);
      if (!p) throw new Error(`fake SkipCash has no payment ${id}`);
      p.statusId = statusId;
      return p;
    },
    /** Register a payment the code never created (e.g. pre-ledger). */
    seed(payment) {
      payments.set(payment.id, { statusId: 0, currency: "QAR", ...payment });
    },
    failRefundWith(message) {
      failRefund = message;
    },
    failLookups(value = true) {
      failGet = value;
    },
  };
}

async function sendWebhook(app, payload) {
  return request(app)
    .post("/api/webhooks/skipcash")
    .set("Authorization", signWebhookPayload(payload, SECRET))
    .send(payload);
}

module.exports = {
  SECRET,
  configureSkipcashEnv,
  fakeSkipcash,
  sendWebhook,
  jsonResponse,
};
