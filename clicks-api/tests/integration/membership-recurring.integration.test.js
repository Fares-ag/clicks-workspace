const request = require("supertest");
const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const { seedCustomer, seedCustomerVehicle } = require("../helpers/seed");
const { customerToken, bearer } = require("../helpers/tokens");
const { configureSkipcashEnv, fakeSkipcash, sendWebhook } = require("../helpers/skipcash");
const {
  CustomerSubscription,
  SubscriptionPlan,
  PaymentAttempt,
} = require("../../clicks-shared/models");
const { seedMembershipPlans } = require("../../clicks-shared/services/membershipPlans");

let techApp;
let sc;

beforeAll(async () => {
  configureSkipcashEnv();
  process.env.LAUNCH_CUSTOMER_MEMBERSHIP = "true";
  delete process.env.SKIPCASH_MEMBERSHIP_RECURRING;
  await connectTestDb();
  ({ app: techApp } = require("../../clicks-customer-tech-api/src/createApp").createTechApp());
});

afterAll(async () => {
  await disconnectTestDb();
});

beforeEach(async () => {
  await clearCollections();
  await seedMembershipPlans(SubscriptionPlan);
  sc = fakeSkipcash();
  techApp.set("skipcashFetch", sc.fetch);
});

async function checkoutMonth() {
  const customer = await seedCustomer();
  const vehicle = await seedCustomerVehicle(customer);
  const plan = await SubscriptionPlan.findOne({ code: "plus" });
  const res = await request(techApp)
    .post("/api/membership/checkout")
    .set(bearer(customerToken(customer._id)))
    .send({
      plan_id: plan._id.toString(),
      interval: "month",
      customer_vehicle_id: vehicle._id.toString(),
    });
  return { customer, vehicle, plan, res };
}

async function payFirst({ res }) {
  sc.setStatus(res.body.payment_id, 2);
  const payment = sc.payments.get(res.body.payment_id);
  return sendWebhook(techApp, {
    PaymentId: res.body.payment_id,
    Amount: res.body.amount,
    StatusId: 2,
    TransactionId: `tx-${res.body.payment_id}`.slice(0, 40),
    Custom1: res.body.subscription_id,
    Custom2: "membership",
    VisaId: "visa-1",
    RecurringSubscriptionId: payment.recurringSubscriptionId,
  });
}

describe("Package auto-renew via SkipCash recurring", () => {
  test("checkout asks SkipCash for a monthly recurring plan", async () => {
    const { res } = await checkoutMonth();
    expect(res.status).toBe(200);
    const body = sc.lastCreateBody();
    expect(body.IsRecurring).toBe(true);
    expect(body.Interval).toBe("month");
    expect(body.Frequency).toBe("1");
    expect(body.PlanName).toMatch(/Clicks/i);
    expect(body.StartDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(body.EndDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(body.WebhookUrl).toContain("/api/webhooks/skipcash");
    // SkipCash refuses an end date more than 10 years after the start
    // (production, 25 Nov 2026). Counted in days, as a strict reader would.
    const days =
      (Date.parse(`${body.EndDate}T00:00:00Z`) - Date.parse(`${body.StartDate}T00:00:00Z`)) / 86400000;
    expect(days).toBeGreaterThan(365);
    expect(days).toBeLessThan(3650);
  });

  test("an end date asked for beyond nine years is held to nine", () => {
    const { recurringEndDate } = require("../../clicks-shared/services/skipcashClient");
    expect(recurringEndDate("2026-11-25", "2036-11-25")).toBe("2035-11-25");
    expect(recurringEndDate("2026-11-25", "")).toBe("2035-11-25");
    expect(recurringEndDate("2026-11-25", "2027-11-25")).toBe("2027-11-25");
    // A leap day start stays a real date.
    expect(recurringEndDate("2028-02-29", null)).toMatch(/^2037-03-01$|^2037-02-28$/);
  });

  test("the first paid webhook stores the recurring id and activates", async () => {
    const ctx = await checkoutMonth();
    expect((await payFirst(ctx)).status).toBe(200);
    const sub = await CustomerSubscription.findById(ctx.res.body.subscription_id);
    expect(sub.status).toBe("active");
    expect(sub.skipcash.recurring_subscription_id).toMatch(/^rec-/);
    expect(sub.history.map((h) => h.action)).toContain("activated");
  });

  test("a later instalment extends the package and resets usage", async () => {
    const ctx = await checkoutMonth();
    expect((await payFirst(ctx)).status).toBe(200);
    const sub = await CustomerSubscription.findById(ctx.res.body.subscription_id);
    const firstEnd = new Date(sub.endDate);
    sub.usage = [{ bucket: "wash", used: 1, reserved: 0 }];
    await sub.save();

    const nextId = "pay-renew-1";
    sc.seed({
      id: nextId,
      statusId: 2,
      amount: ctx.res.body.amount,
      currency: "QAR",
      recurringSubscriptionId: sub.skipcash.recurring_subscription_id,
      custom1: String(sub._id),
      custom2: "membership",
    });
    const hook = await sendWebhook(techApp, {
      PaymentId: nextId,
      Amount: ctx.res.body.amount,
      StatusId: 2,
      TransactionId: "tx-renew-1",
      Custom1: String(sub._id),
      Custom2: "membership",
      VisaId: "visa-2",
      RecurringSubscriptionId: sub.skipcash.recurring_subscription_id,
    });
    expect(hook.status).toBe(200);
    expect(hook.body.outcome).toBe("renewed");

    const renewed = await CustomerSubscription.findById(sub._id);
    expect(renewed.status).toBe("active");
    expect(new Date(renewed.endDate).getTime()).toBeGreaterThan(firstEnd.getTime());
    expect(renewed.usage).toEqual([]);
    expect(renewed.history.map((h) => h.action)).toContain("renewed");
    expect(renewed.skipcash.payment_id).toBe(nextId);
    const attempts = await PaymentAttempt.find({ subscription_id: sub._id }).sort({ createdAt: 1 });
    expect(attempts).toHaveLength(2);
    expect(attempts[1].status).toBe("paid");
  });

  test("cancelling at period end stops SkipCash recurring", async () => {
    const ctx = await checkoutMonth();
    expect((await payFirst(ctx)).status).toBe(200);
    const sub = await CustomerSubscription.findById(ctx.res.body.subscription_id);
    const cancel = await request(techApp)
      .post(`/api/membership/${sub._id}/cancel`)
      .set(bearer(customerToken(ctx.customer._id)))
      .send({ terms_accepted: true });
    expect(cancel.status).toBe(200);
    expect(cancel.body.subscription.cancel_at_period_end).toBe(true);
    expect(sc.cancelledSubscriptions).toContain(sub.skipcash.recurring_subscription_id);
    const fresh = await CustomerSubscription.findById(sub._id);
    expect(fresh.skipcash.recurring_cancelled_at).toBeTruthy();
  });

  test("an instalment after cancel is refunded instead of extending", async () => {
    const ctx = await checkoutMonth();
    expect((await payFirst(ctx)).status).toBe(200);
    const sub = await CustomerSubscription.findById(ctx.res.body.subscription_id);
    await request(techApp)
      .post(`/api/membership/${sub._id}/cancel`)
      .set(bearer(customerToken(ctx.customer._id)))
      .send({});
    const firstEnd = new Date(sub.endDate);

    const nextId = "pay-after-cancel";
    sc.seed({
      id: nextId,
      statusId: 2,
      amount: ctx.res.body.amount,
      currency: "QAR",
      recurringSubscriptionId: sub.skipcash.recurring_subscription_id,
      custom1: String(sub._id),
    });
    const hook = await sendWebhook(techApp, {
      PaymentId: nextId,
      Amount: ctx.res.body.amount,
      StatusId: 2,
      TransactionId: "tx-after-cancel",
      Custom1: String(sub._id),
      Custom2: "membership",
      VisaId: "visa-3",
      RecurringSubscriptionId: sub.skipcash.recurring_subscription_id,
    });
    expect(hook.status).toBe(200);
    expect(hook.body.outcome).toBe("duplicate_capture");
    const still = await CustomerSubscription.findById(sub._id);
    expect(new Date(still.endDate).getTime()).toBe(firstEnd.getTime());
  });
});
