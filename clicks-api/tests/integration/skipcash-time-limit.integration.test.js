// A time limit on calls to SkipCash.
//
// Found on a phone, 24 Nov 2026: the sandbox took over 30 seconds to create a
// package payment. The app gave up, the server stored the link when it
// finally came, and every retry was handed that same link, which SkipCash's
// page refused. The customer could not buy the package.
const request = require("supertest");
const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const { seedCustomer, seedCustomerVehicle } = require("../helpers/seed");
const { customerToken, bearer } = require("../helpers/tokens");
const { configureSkipcashEnv, fakeSkipcash } = require("../helpers/skipcash");
const { CustomerSubscription, SubscriptionPlan, PaymentAttempt } = require("../../clicks-shared/models");
const { seedMembershipPlans } = require("../../clicks-shared/services/membershipPlans");
const { createPayment, getPayment } = require("../../clicks-shared/services/skipcashClient");

let techApp;
let sc;

/** A SkipCash that never answers. */
const silent = () => new Promise(() => {});

/** A SkipCash that answers after [ms]. */
const slow = (fetchImpl, ms) => async (url, opts) => {
  await new Promise((r) => setTimeout(r, ms));
  return fetchImpl(url, opts);
};

beforeAll(async () => {
  configureSkipcashEnv();
  process.env.LAUNCH_CUSTOMER_MEMBERSHIP = "true";
  await connectTestDb();
  ({ app: techApp } = require("../../clicks-customer-tech-api/src/createApp").createTechApp());
});

afterAll(async () => {
  delete process.env.SKIPCASH_CREATE_TIMEOUT_MS;
  delete process.env.SKIPCASH_LOOKUP_TIMEOUT_MS;
  await disconnectTestDb();
});

beforeEach(async () => {
  await clearCollections();
  await seedMembershipPlans(SubscriptionPlan);
  sc = fakeSkipcash();
  techApp.set("skipcashFetch", sc.fetch);
  process.env.SKIPCASH_CREATE_TIMEOUT_MS = "80";
  process.env.SKIPCASH_LOOKUP_TIMEOUT_MS = "80";
});

function checkout(customer, vehicle, plan) {
  return request(techApp)
    .post("/api/membership/checkout")
    .set(bearer(customerToken(customer._id)))
    .send({
      plan_id: plan._id.toString(),
      interval: "month",
      customer_vehicle_id: vehicle._id.toString(),
    });
}

const paymentInput = {
  amount: 120,
  customer: { first_name: "Ahmed", last_name: "Mohamed", phone_number: "+97455512345" },
  job: { _id: "6b05c1c00d2f32f513ea4640" },
  transactionId: "tx-time-limit",
  custom1: "6b05c1c00d2f32f513ea4640",
};

describe("The SkipCash client gives up instead of waiting for ever", () => {
  test("starting a payment: no answer in time is SKIPCASH_TIMEOUT", async () => {
    const started = Date.now();
    await expect(createPayment(paymentInput, { fetchImpl: silent })).rejects.toMatchObject({
      name: "SkipcashError",
      code: "SKIPCASH_TIMEOUT",
      status: 504,
    });
    expect(Date.now() - started).toBeLessThan(2000);
  });

  test("checking a payment: no answer in time is SKIPCASH_TIMEOUT", async () => {
    await expect(getPayment("pay-1", { fetchImpl: silent })).rejects.toMatchObject({
      code: "SKIPCASH_TIMEOUT",
    });
  });

  test("an answer that comes inside the limit is used as before", async () => {
    process.env.SKIPCASH_CREATE_TIMEOUT_MS = "1500";
    const created = await createPayment(paymentInput, { fetchImpl: slow(sc.fetch, 60) });
    expect(created.payUrl).toBeTruthy();
    expect(sc.calls.create).toBe(1);
  });

  test("the request is told to stop when the limit passes", async () => {
    let signal;
    const watching = (_url, opts) => {
      signal = opts.signal;
      return silent();
    };
    await expect(createPayment(paymentInput, { fetchImpl: watching })).rejects.toMatchObject({
      code: "SKIPCASH_TIMEOUT",
    });
    expect(signal.aborted).toBe(true);
  });
});

describe("Buying a package when SkipCash is slow", () => {
  test("the customer is told to try again, nothing is kept, and the next try gets a fresh link", async () => {
    const customer = await seedCustomer();
    const vehicle = await seedCustomerVehicle(customer);
    const plan = await SubscriptionPlan.findOne({ code: "plus" });

    techApp.set("skipcashFetch", silent);
    const first = await checkout(customer, vehicle, plan);
    expect(first.status).toBe(504);
    expect(first.body.code).toBe("SKIPCASH_TIMEOUT");
    // No package waiting for a payment that was never started, and no link.
    expect(await CustomerSubscription.countDocuments({})).toBe(0);
    expect(await PaymentAttempt.countDocuments({})).toBe(0);

    techApp.set("skipcashFetch", sc.fetch);
    const second = await checkout(customer, vehicle, plan);
    expect(second.status).toBe(200);
    expect(second.body.pay_url).toBeTruthy();
    expect(second.body.reused).toBeUndefined();
    expect(sc.calls.create).toBe(1);
    expect(await CustomerSubscription.countDocuments({ status: "pending_payment" })).toBe(1);
  });

  test("SkipCash refusing the payment leaves no unpaid package behind either", async () => {
    const customer = await seedCustomer();
    const vehicle = await seedCustomerVehicle(customer);
    const plan = await SubscriptionPlan.findOne({ code: "plus" });

    techApp.set("skipcashFetch", async () => ({
      ok: false,
      status: 500,
      text: async () => JSON.stringify({ errorMessage: "Gateway error" }),
    }));
    const res = await checkout(customer, vehicle, plan);
    expect(res.status).toBeGreaterThanOrEqual(500);
    expect(await CustomerSubscription.countDocuments({})).toBe(0);
  });

  test("a second tap while the first link is good still gets the same link", async () => {
    const customer = await seedCustomer();
    const vehicle = await seedCustomerVehicle(customer);
    const plan = await SubscriptionPlan.findOne({ code: "plus" });

    const a = await checkout(customer, vehicle, plan);
    const b = await checkout(customer, vehicle, plan);
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    expect(b.body.pay_url).toBe(a.body.pay_url);
    expect(sc.calls.create).toBe(1);
  });
});
