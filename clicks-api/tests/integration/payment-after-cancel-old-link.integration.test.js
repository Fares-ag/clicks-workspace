// 26 Dec 2026: a card payment that lands after the job was cancelled goes back
// to the customer, and an old payment link is replaced instead of reused.
const request = require("supertest");
const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const { seedCustomer, seedCustomerJob } = require("../helpers/seed");
const { customerToken, bearer } = require("../helpers/tokens");
const { configureSkipcashEnv, fakeSkipcash, sendWebhook } = require("../helpers/skipcash");
const { Job, PaymentAttempt, Refund, Receipt } = require("../../clicks-shared/models");
const { reconcilePendingAttempts } = require("../../clicks-shared/services/paymentReconciler");

let techApp;
let sc;

beforeAll(async () => {
  configureSkipcashEnv();
  await connectTestDb();
  ({ app: techApp } = require("../../clicks-customer-tech-api/src/createApp").createTechApp());
});

afterAll(async () => {
  await disconnectTestDb();
});

beforeEach(async () => {
  await clearCollections();
  sc = fakeSkipcash();
  techApp.set("skipcashFetch", sc.fetch);
});

const session = (customer, job) =>
  request(techApp)
    .post(`/api/jobs/${job._id}/skipcash/session`)
    .set(bearer(customerToken(customer._id)))
    .send();
const status = (customer, job) =>
  request(techApp)
    .get(`/api/jobs/${job._id}/skipcash/status`)
    .set(bearer(customerToken(customer._id)));
const paidHook = (job, paymentId) =>
  sendWebhook(techApp, {
    PaymentId: paymentId,
    Amount: "150.00",
    StatusId: 2,
    TransactionId: "tx-cancelled",
    Custom1: job._id.toString(),
    VisaId: "v",
  });
const age = (paymentId, minutes) =>
  PaymentAttempt.collection.updateOne(
    { provider_payment_id: paymentId },
    { $set: { createdAt: new Date(Date.now() - minutes * 60 * 1000) } }
  );

async function openJob() {
  const customer = await seedCustomer();
  const job = await seedCustomerJob({ customer, jobStatus: "in_progress", price: 150 });
  const res = await session(customer, job);
  expect(res.status).toBe(200);
  return { customer, job, link: res.body };
}

describe("Paid after the job was cancelled", () => {
  test("one refund case, no receipt, and the customer is told", async () => {
    const { customer, job, link } = await openJob();
    await Job.updateOne({ _id: job._id }, { $set: { job_status: "cancelled" } });

    const hook = await paidHook(job, link.payment_id);
    expect(hook.status).toBe(200);
    expect(hook.body.payment_status).toBe("unpaid");
    await paidHook(job, link.payment_id); // SkipCash repeats itself

    const refunds = await Refund.find({ job_id: job._id });
    expect(refunds).toHaveLength(1);
    expect(refunds[0]).toMatchObject({ amount: 150, source: "paid_after_cancel", status: "requested" });
    expect(refunds[0].reason).toMatch(/cancelled/);
    const attempt = await PaymentAttempt.findOne({ provider_payment_id: link.payment_id });
    expect(String(attempt.refund_case_id)).toBe(String(refunds[0]._id));
    // Not income: the job stays unpaid and has no receipt.
    expect((await Job.findById(job._id)).payment_status).toBe("unpaid");
    expect(await Receipt.countDocuments({ job_id: job._id })).toBe(0);

    const told = await status(customer, job);
    expect(told.status).toBe(200);
    expect(told.body).toMatchObject({ refund_opened: true, amount: "150.00", payment_status: "unpaid" });
  });

  test("the same when the app is the first to hear of the payment", async () => {
    const { customer, job, link } = await openJob();
    await Job.updateOne({ _id: job._id }, { $set: { job_status: "cancelled" } });
    sc.setStatus(link.payment_id, 2);
    const told = await status(customer, job);
    expect(told.body.refund_opened).toBe(true);
    expect(await Refund.countDocuments({ job_id: job._id })).toBe(1);
  });

  test("a cancelled job nobody paid says nothing about a refund", async () => {
    const { customer, job } = await openJob();
    await Job.updateOne({ _id: job._id }, { $set: { job_status: "cancelled" } });
    expect((await status(customer, job)).body.refund_opened).toBeUndefined();
    expect(await Refund.countDocuments()).toBe(0);
  });
});

describe("Old payment links", () => {
  test("a link under half an hour old is handed out again; an older one is replaced", async () => {
    const { customer, job, link } = await openJob();
    await age(link.payment_id, 20);
    expect((await session(customer, job)).body.payment_id).toBe(link.payment_id);

    await age(link.payment_id, 31);
    const fresh = await session(customer, job);
    expect(fresh.status).toBe(200);
    expect(fresh.body.payment_id).not.toBe(link.payment_id);
    expect(fresh.body.reused).toBe(false);
    expect((await PaymentAttempt.findOne({ provider_payment_id: link.payment_id })).status).toBe("cancelled");
  });

  test("an old link that is being paid this minute is kept", async () => {
    const { customer, job, link } = await openJob();
    await age(link.payment_id, 60);
    sc.setStatus(link.payment_id, 12);
    expect((await session(customer, job)).body.payment_id).toBe(link.payment_id);
  });

  test("an old link that was already paid settles the job, no new link", async () => {
    const { customer, job, link } = await openJob();
    await age(link.payment_id, 60);
    sc.setStatus(link.payment_id, 2);
    expect((await session(customer, job)).body.already_paid).toBe(true);
    expect(sc.calls.create).toBe(1);
  });

  test("money paid on the replaced link is still found without a webhook", async () => {
    const { customer, job, link } = await openJob();
    await age(link.payment_id, 31);
    const fresh = await session(customer, job);
    await paidHook(job, fresh.body.payment_id);
    sc.setStatus(link.payment_id, 2);
    await reconcilePendingAttempts({ fetchImpl: sc.fetch });
    expect(await Refund.countDocuments({ job_id: job._id, source: "duplicate_capture" })).toBe(1);
  });
});
