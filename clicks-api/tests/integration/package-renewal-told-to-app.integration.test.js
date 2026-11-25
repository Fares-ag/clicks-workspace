// The app must be able to tell the customer, before they pay and afterwards,
// whether a package charges the card again by itself. The server says so in
// two places: the public switches (what a new purchase will do) and each
// package (what this one will do).
const request = require("supertest");
const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const { seedCustomer, seedCustomerVehicle } = require("../helpers/seed");
const { customerToken, bearer } = require("../helpers/tokens");
const { configureSkipcashEnv, fakeSkipcash, sendWebhook } = require("../helpers/skipcash");
const { CustomerSubscription, SubscriptionPlan } = require("../../clicks-shared/models");
const { seedMembershipPlans } = require("../../clicks-shared/services/membershipPlans");

let techApp;
let sc;

beforeAll(async () => {
  configureSkipcashEnv();
  process.env.LAUNCH_CUSTOMER_MEMBERSHIP = "true";
  await connectTestDb();
  ({ app: techApp } = require("../../clicks-customer-tech-api/src/createApp").createTechApp());
});

afterAll(async () => {
  delete process.env.SKIPCASH_MEMBERSHIP_RECURRING;
  await disconnectTestDb();
});

beforeEach(async () => {
  delete process.env.SKIPCASH_MEMBERSHIP_RECURRING;
  await clearCollections();
  await seedMembershipPlans(SubscriptionPlan);
  sc = fakeSkipcash();
  techApp.set("skipcashFetch", sc.fetch);
});

async function buy() {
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
  expect(res.status).toBe(200);
  sc.setStatus(res.body.payment_id, 2);
  const paid = await sendWebhook(techApp, {
    PaymentId: res.body.payment_id,
    Amount: res.body.amount,
    StatusId: 2,
    TransactionId: `tx-${res.body.payment_id}`.slice(0, 40),
    Custom1: res.body.subscription_id,
    Custom2: "membership",
    VisaId: "visa-1",
    RecurringSubscriptionId: sc.payments.get(res.body.payment_id).recurringSubscriptionId,
  });
  expect(paid.status).toBe(200);
  return { customer, vehicle, plan, subscriptionId: res.body.subscription_id };
}

const mine = async (customer) => {
  const res = await request(techApp).get("/api/membership/me").set(bearer(customerToken(customer._id)));
  expect(res.status).toBe(200);
  return res.body.subscriptions;
};

describe("What a new purchase will do", () => {
  test("card packages renew by themselves: both switch lists say so", async () => {
    const config = await request(techApp).get("/api/config/public");
    expect(config.body.flags.membership_card).toBe(true);
    expect(config.body.flags.membership_auto_renew).toBe(true);

    const flags = await request(techApp).get("/api/launch-flags");
    expect(flags.body.membershipAutoRenew).toBe(true);
  });

  test("SKIPCASH_MEMBERSHIP_RECURRING=false: packages are still sold by card, and are not said to renew", async () => {
    process.env.SKIPCASH_MEMBERSHIP_RECURRING = "false";
    const config = await request(techApp).get("/api/config/public");
    expect(config.body.flags.membership_card).toBe(true);
    expect(config.body.flags.membership_auto_renew).toBe(false);
    expect((await request(techApp).get("/api/launch-flags")).body.membershipAutoRenew).toBe(false);

    const { customer } = await buy();
    expect(sc.lastCreateBody().IsRecurring).toBeUndefined();
    const [sub] = await mine(customer);
    expect(sub.status).toBe("active");
    expect(sub.auto_renew).toBe(false);
  });
});

describe("What this package will do", () => {
  test("bought by card with renewal on: it renews, until the customer cancels", async () => {
    const { customer, subscriptionId } = await buy();
    let [sub] = await mine(customer);
    expect(sub.status).toBe("active");
    expect(sub.auto_renew).toBe(true);
    expect(sub.cancel_at_period_end).toBe(false);

    const cancel = await request(techApp)
      .post(`/api/membership/${subscriptionId}/cancel`)
      .set(bearer(customerToken(customer._id)))
      .send({});
    expect(cancel.status).toBe(200);
    expect(cancel.body.subscription.auto_renew).toBe(false);

    [sub] = await mine(customer);
    expect(sub.status).toBe("active"); // paid for, so it runs to its end
    expect(sub.cancel_at_period_end).toBe(true);
    expect(sub.auto_renew).toBe(false);
  });

  test("a package with no recurring plan behind it (given by staff, or bought before renewal) does not renew", async () => {
    const { customer, subscriptionId } = await buy();
    await CustomerSubscription.updateOne(
      { _id: subscriptionId },
      { $set: { "skipcash.recurring_subscription_id": "" } }
    );
    const [sub] = await mine(customer);
    expect(sub.status).toBe("active");
    expect(sub.auto_renew).toBe(false);
  });

  test("renewal stopped at SkipCash (by staff) shows as not renewing even before the package is marked to end", async () => {
    const { customer, subscriptionId } = await buy();
    await CustomerSubscription.updateOne(
      { _id: subscriptionId },
      { $set: { "skipcash.recurring_cancelled_at": new Date() } }
    );
    const [sub] = await mine(customer);
    expect(sub.auto_renew).toBe(false);
  });
});
