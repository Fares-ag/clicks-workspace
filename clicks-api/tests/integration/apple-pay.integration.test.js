/**
 * Apple Pay (iOS app) through SkipCash: POST /api/jobs/:id/skipcash/apple-pay.
 *
 * The token is charged against the job's ONE live SkipCash payment, the amount
 * is the server's, and a job is only marked paid after SkipCash's own record
 * says so (the Apple Pay call's answer is not documented).
 */
const request = require("supertest");
const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const { seedCustomer, seedCustomerJob } = require("../helpers/seed");
const { customerToken, technicianToken, bearer } = require("../helpers/tokens");
const { configureSkipcashEnv, fakeSkipcash, sendWebhook } = require("../helpers/skipcash");
const { Job, PaymentAttempt } = require("../../clicks-shared/models");
const { getApplePayConfig } = require("../../clicks-shared/utils/skipcash");

let techApp;
let sc;

/** Shape of PKPaymentToken.paymentData, as the app sends it (a JSON string). */
const TOKEN = JSON.stringify({
  version: "EC_v1",
  data: "ZW5jcnlwdGVkLXBheW1lbnQtZGF0YQ==",
  signature: "c2lnbmF0dXJl",
  header: { ephemeralPublicKey: "a2V5", publicKeyHash: "aGFzaA==", transactionId: "abc123" },
});

beforeAll(async () => {
  configureSkipcashEnv();
  process.env.APPLE_PAY_ENABLED = "true";
  process.env.APPLE_PAY_MERCHANT_ID = "merchant.com.roya.clicksUser";
  await connectTestDb();
  ({ app: techApp } = require("../../clicks-customer-tech-api/src/createApp").createTechApp());
});

afterAll(async () => {
  delete process.env.APPLE_PAY_ENABLED;
  delete process.env.APPLE_PAY_MERCHANT_ID;
  await disconnectTestDb();
});

beforeEach(async () => {
  await clearCollections();
  process.env.APPLE_PAY_ENABLED = "true";
  sc = fakeSkipcash();
  techApp.set("skipcashFetch", sc.fetch);
});

async function payableJob(overrides = {}) {
  const customer = await seedCustomer();
  const job = await seedCustomerJob({ customer, jobStatus: "in_progress", ...overrides });
  return { customer, job };
}

const applePay = (job, customer, body = { token: TOKEN }) =>
  request(techApp)
    .post(`/api/jobs/${job._id}/skipcash/apple-pay`)
    .set(bearer(customerToken(customer._id)))
    .set("X-Forwarded-For", "37.210.1.2, 10.0.0.1")
    .send(body);

describe("Apple Pay happy path", () => {
  test("charges the server's amount, confirms with SkipCash, marks the job paid by card", async () => {
    const { customer, job } = await payableJob({ price: 150 });

    const res = await applePay(job, customer, { token: TOKEN, amount: "1.00" });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ paid: true, payment_status: "paid", payment_method: "card" });
    expect(sc.calls).toMatchObject({ create: 1, applePay: 1 });

    // The payment was created for the server's price, not the app's "1.00".
    const [payment] = [...sc.payments.values()];
    expect(payment.amount).toBe("150.00");

    // Contract with SkipCash: parsed token under token.paymentData + customer ip,
    // and no Authorization header (as in SkipCash's own samples).
    const sent = sc.applePayRequests[0];
    expect(sent.id).toBe(payment.id);
    expect(sent.body).toEqual({ token: { paymentData: JSON.parse(TOKEN) }, ip: "37.210.1.2" });
    expect(sent.headers.Authorization).toBeUndefined();

    const after = await Job.findById(job._id);
    expect(after.payment_status).toBe("paid");
    const attempt = await PaymentAttempt.findOne({ job_id: job._id });
    expect(attempt.status).toBe("paid");
    expect(attempt.events.map((e) => e.source)).toContain("apple_pay");
  });

  test("uses the card page's live payment instead of creating a second one", async () => {
    const { customer, job } = await payableJob();
    const session = await request(techApp)
      .post(`/api/jobs/${job._id}/skipcash/session`)
      .set(bearer(customerToken(customer._id)));
    expect(session.status).toBe(200);

    const res = await applePay(job, customer);

    expect(res.status).toBe(200);
    expect(res.body.paid).toBe(true);
    expect(sc.calls.create).toBe(1); // one payment for the job, shared
    expect(sc.applePayRequests[0].id).toBe(session.body.payment_id);
    expect(await PaymentAttempt.countDocuments({ job_id: job._id })).toBe(1);
  });

  test("a job that is already paid is not charged again", async () => {
    const { customer, job } = await payableJob();
    expect((await applePay(job, customer)).body.paid).toBe(true);

    const again = await applePay(job, customer);
    expect(again.status).toBe(200);
    expect(again.body.paid).toBe(true);
    expect(sc.calls.applePay).toBe(1);
  });
});

describe("Apple Pay never guesses about money", () => {
  test("SkipCash declines: 402, job stays unpaid", async () => {
    const { customer, job } = await payableJob();
    sc.setApplePayMode("decline");

    const res = await applePay(job, customer);

    expect(res.status).toBe(402);
    expect(res.body).toMatchObject({ paid: false, code: "APPLE_PAY_DECLINED", error: "Card declined" });
    expect((await Job.findById(job._id)).payment_status).toBe("unpaid");
  });

  test("an undocumented/empty answer is settled from SkipCash's record, not from the answer", async () => {
    const { customer, job } = await payableJob();
    sc.setApplePayMode("silent"); // charged, but the reply says nothing

    const res = await applePay(job, customer);

    expect(res.status).toBe(200);
    expect(res.body.paid).toBe(true);
    expect((await Job.findById(job._id)).payment_status).toBe("paid");
  });

  test("the call times out after SkipCash charged: the lookup still finds it paid", async () => {
    const { customer, job } = await payableJob();
    sc.setApplePayMode("throw");

    const res = await applePay(job, customer);

    expect(res.status).toBe(200);
    expect(res.body.paid).toBe(true);
  });

  test("accepted but not captured yet: 202 processing, then the webhook settles it", async () => {
    const { customer, job } = await payableJob();
    sc.setApplePayMode("pending");

    const res = await applePay(job, customer);
    expect(res.status).toBe(202);
    expect(res.body).toMatchObject({ paid: false, processing: true });
    expect((await Job.findById(job._id)).payment_status).toBe("unpaid");

    const paymentId = res.body.payment_id;
    sc.setStatus(paymentId, 2);
    const hook = await sendWebhook(techApp, {
      PaymentId: paymentId,
      Amount: "150.00",
      StatusId: 2,
      TransactionId: sc.payments.get(paymentId).transactionId,
      Custom1: String(job._id),
      VisaId: "visa-1",
    });
    expect(hook.status).toBe(200);
    expect((await Job.findById(job._id)).payment_status).toBe("paid");
  });

  test("lookup unavailable after an accepted call: 202, never 'paid' on the answer alone", async () => {
    const { customer, job } = await payableJob();
    const realFetch = sc.fetch;
    let afterApplePay = false;
    techApp.set("skipcashFetch", async (url, opts = {}) => {
      if (afterApplePay && String(opts.method || "GET").toUpperCase() === "GET") {
        return { ok: false, status: 503, text: async () => JSON.stringify({ errorMessage: "down" }) };
      }
      const out = await realFetch(url, opts);
      if (String(url).includes("/apple/")) afterApplePay = true;
      return out;
    });

    const res = await applePay(job, customer);

    expect(res.status).toBe(202);
    expect(res.body.processing).toBe(true);
    expect((await Job.findById(job._id)).payment_status).toBe("unpaid");
  });
});

describe("Apple Pay guards", () => {
  test.each([
    ["missing", {}],
    ["not JSON", { token: "not-json" }],
    ["JSON without payment data", { token: JSON.stringify({ version: "EC_v1" }) }],
    ["oversized", { token: JSON.stringify({ data: "x".repeat(30000) }) }],
  ])("a %s token is refused before SkipCash is called", async (_label, body) => {
    const { customer, job } = await payableJob();
    const res = await applePay(job, customer, body);
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("APPLE_PAY_INVALID_TOKEN");
    expect(sc.calls).toMatchObject({ create: 0, applePay: 0 });
  });

  test("another customer's job is forbidden", async () => {
    const { job } = await payableJob();
    const other = await seedCustomer({
      email: `other-${Date.now()}@test.local`,
      phone_number: `+97450${String(Date.now()).slice(-7)}`,
    });
    const res = await applePay(job, other);
    expect(res.status).toBe(403);
    expect(sc.calls.applePay).toBe(0);
  });

  test("technicians cannot use the endpoint", async () => {
    const { job } = await payableJob();
    const res = await request(techApp)
      .post(`/api/jobs/${job._id}/skipcash/apple-pay`)
      .set(bearer(technicianToken(job.assignedTechnician)))
      .send({ token: TOKEN });
    expect([401, 403]).toContain(res.status);
  });

  test("a job that is not payable yet is refused", async () => {
    const { customer, job } = await payableJob({ jobStatus: "en_route" });
    const res = await applePay(job, customer);
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("SKIPCASH_NOT_PAYABLE");
  });

  test("off by default: 503 APPLE_PAY_DISABLED, and the public config says so", async () => {
    process.env.APPLE_PAY_ENABLED = "false";
    const { customer, job } = await payableJob();
    const res = await applePay(job, customer);
    expect(res.status).toBe(503);
    expect(res.body.code).toBe("APPLE_PAY_DISABLED");

    const cfg = await request(techApp).get("/api/config/public");
    expect(cfg.body.flags.apple_pay).toBe(false);
    expect(cfg.body.apple_pay).toBeNull();
  });
});

describe("public config and env rules", () => {
  test("the app gets what it needs to show the sheet", async () => {
    const cfg = await request(techApp).get("/api/config/public");
    expect(cfg.body.flags.apple_pay).toBe(true);
    expect(cfg.body.apple_pay).toEqual({
      merchant_id: "merchant.com.roya.clicksUser",
      merchant_name: "Clicks",
      country_code: "QA",
      currency_code: "QAR",
      supported_networks: ["visa", "masterCard", "amex"],
    });
  });

  test("Apple Pay needs the flag, card payment on, and a Merchant ID", () => {
    const on = { APPLE_PAY_ENABLED: "true", APPLE_PAY_MERCHANT_ID: "merchant.x" };
    expect(getApplePayConfig(on, true).enabled).toBe(true);
    expect(getApplePayConfig(on, false).enabled).toBe(false);
    expect(getApplePayConfig({ APPLE_PAY_ENABLED: "true" }, true).enabled).toBe(false);
    expect(getApplePayConfig({ APPLE_PAY_MERCHANT_ID: "merchant.x" }, true).enabled).toBe(false);
  });
});
