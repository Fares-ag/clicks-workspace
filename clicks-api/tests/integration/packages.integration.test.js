// Packages: a range of plans by category, allowances per week or month, one
// live package per category per car, and the rules that came out of the
// scenario review of 20 Nov 2026.
const request = require("supertest");
const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const {
  seedCustomer,
  seedCustomerVehicle,
  seedSource,
  seedAdmin,
  JOB_LAT,
  JOB_LNG,
} = require("../helpers/seed");
const { customerToken, adminToken, bearer } = require("../helpers/tokens");
const { configureSkipcashEnv, fakeSkipcash } = require("../helpers/skipcash");
const {
  CustomerSubscription,
  SubscriptionPlan,
  ServiceRequest,
  Job,
} = require("../../clicks-shared/models");
const {
  resolveCover,
  allowanceSummary,
} = require("../../clicks-shared/services/membershipEntitlement");
const { createJobRecord } = require("../../clicks-shared/services/createJobRecord");
const { cancelJob } = require("../../clicks-shared/services/cancelJob");

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;

let techApp;
let adminApp;

beforeAll(async () => {
  configureSkipcashEnv();
  process.env.LAUNCH_CUSTOMER_MEMBERSHIP = "true";
  await connectTestDb();
  ({ app: techApp } = require("../../clicks-customer-tech-api/src/createApp").createTechApp());
  adminApp = require("../../clicks-admin-api/src/createApp").createAdminApp();
});

afterAll(async () => {
  delete process.env.SKIPCASH_JOB_PAYMENTS;
  await disconnectTestDb();
});

beforeEach(async () => {
  delete process.env.SKIPCASH_JOB_PAYMENTS;
  await clearCollections();
  await seedAdmin();
  techApp.set("skipcashFetch", fakeSkipcash().fetch);
});

const superAdmin = () => bearer(adminToken("Super Admin"));

// "3 full washes a week" for a month.
const WASH = {
  code: "wash-weekly",
  name_en: "Weekly Wash",
  name_ar: "غسيل أسبوعي",
  category: "wash",
  description_en: "Three washes every week.",
  discountPercent: 10,
  eligibleServiceTypes: ["Car Wash - Full", "Car Wash - Exterior"],
  intervals: [
    {
      interval: "month",
      durationMonths: 1,
      priceQar: 120,
      included: [
        { serviceTypes: ["Car Wash - Full", "Car Wash - Exterior"], quota: 3, bucket: "wash", per: "week" },
      ],
    },
  ],
};

// "An oil change a month" for three months.
const CARE = {
  code: "care",
  name_en: "Care",
  category: "maintenance",
  discountPercent: 0,
  eligibleServiceTypes: [],
  intervals: [
    {
      interval: "month",
      durationMonths: 3,
      priceQar: 150,
      included: [{ serviceTypes: ["Oil Change"], quota: 1, bucket: "oil", per: "month" }],
    },
  ],
};

async function createPlan(body) {
  const res = await request(adminApp).post("/api/subscription-plans").set(superAdmin()).send(body);
  expect(res.status).toBe(201);
  return SubscriptionPlan.findById(res.body.plan.id);
}

async function grant(vehicle, plan, extra = {}) {
  return request(adminApp)
    .post("/api/customer-subscriptions")
    .set(superAdmin())
    .send({
      customer_vehicle_id: vehicle._id.toString(),
      plan_id: plan._id.toString(),
      interval: "month",
      reason: "Test",
      ...extra,
    });
}

async function memberOf(planBody) {
  const customer = await seedCustomer();
  const vehicle = await seedCustomerVehicle(customer);
  const plan = await createPlan(planBody);
  const res = await grant(vehicle, plan);
  expect(res.status).toBe(201);
  const sub = await CustomerSubscription.findOne({ customer_vehicle_id: vehicle._id, plan_id: plan._id });
  return { customer, vehicle, plan, sub };
}

/** A booking the app stamped as covered, for the given moment (null = now). */
function booking(customer, vehicle, sub, serviceType, when) {
  return ServiceRequest.create({
    customer_id: customer._id,
    customer_vehicle_id: vehicle._id,
    service_type: serviceType,
    timing: when ? "scheduled" : "immediate",
    scheduled_for: when || null,
    location: { type: "Point", coordinates: [JOB_LNG, JOB_LAT] },
    status: "pending",
    membership_cover: "included",
    membership_subscription_id: sub._id,
    membership_discount_percent: 0,
  });
}

async function jobFor(customer, vehicle, source, sr) {
  const { job } = await createJobRecord({
    customer_id: customer._id,
    customer_vehicle_id: vehicle._id,
    clientName: "Member",
    clientMobileNumber: customer.phone_number,
    issue: sr.service_type,
    location: `${JOB_LAT},${JOB_LNG}`,
    dateTime: new Date(),
    jobType: "Car Wash",
    price: 80,
    source: source._id,
    service_request_id: sr._id,
  });
  return Job.findById(job._id);
}

const inDays = (n) => new Date(Date.now() + n * DAY);

describe("A range of packages", () => {
  test("the catalog carries category, description and what each quantity is per", async () => {
    await createPlan(WASH);
    await createPlan(CARE);
    const customer = await seedCustomer();
    const res = await request(techApp)
      .get("/api/membership/plans")
      .set(bearer(customerToken(customer._id)));
    expect(res.status).toBe(200);
    expect(res.body.categories.map((c) => c.code)).toEqual(["wash", "maintenance"]);
    const wash = res.body.plans.find((p) => p.code === "wash-weekly");
    expect(wash).toMatchObject({ category: "wash", description_en: "Three washes every week." });
    expect(wash.intervals[0].included[0]).toMatchObject({ quota: 3, per: "week" });
  });

  test("a car holds a wash package and a maintenance package, not two of one kind", async () => {
    const customer = await seedCustomer();
    const vehicle = await seedCustomerVehicle(customer);
    const wash = await createPlan(WASH);
    const care = await createPlan(CARE);
    const secondWash = await createPlan({ ...WASH, code: "wash-daily", name_en: "Daily Wash" });

    expect((await grant(vehicle, wash)).status).toBe(201);
    expect((await grant(vehicle, care)).status).toBe(201);
    const refused = await grant(vehicle, secondWash);
    expect(refused.status).toBe(409);
    expect(refused.body.code).toBe("MEMBERSHIP_ALREADY_ACTIVE");

    const live = await CustomerSubscription.find({ customer_vehicle_id: vehicle._id, status: "active" });
    expect(live.map((s) => s.category).sort()).toEqual(["maintenance", "wash"]);

    // Buying in the app is refused the same way, and says which kind.
    const checkout = await request(techApp)
      .post("/api/membership/checkout")
      .set(bearer(customerToken(customer._id)))
      .send({
        plan_id: secondWash._id.toString(),
        interval: "month",
        customer_vehicle_id: vehicle._id.toString(),
      });
    expect(checkout.status).toBe(409);
    expect(checkout.body).toMatchObject({ code: "MEMBERSHIP_ALREADY_ACTIVE", category: "wash" });

    // Each package covers its own service on the same car.
    const washCover = await resolveCover({
      customerId: customer._id,
      vehicleId: vehicle._id,
      serviceType: "Car Wash - Full",
    });
    const oilCover = await resolveCover({
      customerId: customer._id,
      vehicleId: vehicle._id,
      serviceType: "Oil Change",
    });
    expect(washCover.cover).toBe("included");
    expect(oilCover.cover).toBe("included");
    expect(String(washCover.subscription._id)).not.toBe(String(oilCover.subscription._id));
  });

  test("a held package carries its Arabic name for the app", async () => {
    const customer = await seedCustomer();
    const vehicle = await seedCustomerVehicle(customer);
    const wash = await createPlan(WASH);
    expect((await grant(vehicle, wash)).status).toBe(201);

    const mine = await request(techApp)
      .get("/api/membership/me")
      .set(bearer(customerToken(customer._id)));
    expect(mine.status).toBe(200);
    expect(mine.body.subscriptions).toHaveLength(1);
    expect(mine.body.subscriptions[0]).toMatchObject({
      planName: WASH.name_en,
      planNameAr: WASH.name_ar,
    });
  });

  test("another car needs its own package", async () => {
    const { customer, vehicle } = await memberOf(WASH);
    const second = await seedCustomerVehicle(customer);
    const own = await resolveCover({ customerId: customer._id, vehicleId: vehicle._id, serviceType: "Car Wash - Full" });
    const other = await resolveCover({ customerId: customer._id, vehicleId: second._id, serviceType: "Car Wash - Full" });
    expect(own.cover).toBe("included");
    expect(other.cover).toBe("none");
  });
});

describe("Allowances per week and per month", () => {
  test("three washes a week: the fourth that week is not free, next week starts again", async () => {
    const { customer, vehicle, sub } = await memberOf(WASH);
    const source = await seedSource();

    const jobs = [];
    for (const day of [1, 2, 3, 4]) {
      const sr = await booking(customer, vehicle, sub, "Car Wash - Full", inDays(day));
      jobs.push(await jobFor(customer, vehicle, source, sr));
    }
    expect(jobs.map((j) => j.membership.cover)).toEqual([
      "included",
      "included",
      "included",
      "discounted", // used up for this week: the member discount instead
    ]);

    // A booking made today for a day in the package's second week.
    const nextWeek = await booking(customer, vehicle, sub, "Car Wash - Full", inDays(8));
    const later = await jobFor(customer, vehicle, source, nextWeek);
    expect(later.membership.cover).toBe("included");
    expect(later.membership.reserved_key).toBe("wash#w1");

    const fresh = await CustomerSubscription.findById(sub._id);
    expect(fresh.usage.find((u) => u.bucket === "wash#w0").reserved).toBe(3);
    expect(fresh.usage.find((u) => u.bucket === "wash#w1").reserved).toBe(1);

    // What the app shows today: nothing left this week, with the reset date.
    const [row] = allowanceSummary(fresh);
    expect(row).toMatchObject({ per: "week", quota: 3, remaining: 0 });
    expect(new Date(row.resets_at).getTime()).toBeGreaterThan(Date.now());
  });

  test("the cover offered at booking is for the week of the appointment", async () => {
    const { customer, vehicle, sub } = await memberOf(WASH);
    const source = await seedSource();
    for (const day of [1, 2, 3]) {
      const sr = await booking(customer, vehicle, sub, "Car Wash - Full", inDays(day));
      await jobFor(customer, vehicle, source, sr);
    }
    const ask = (at) =>
      resolveCover({ customerId: customer._id, vehicleId: vehicle._id, serviceType: "Car Wash - Full", at });
    expect((await ask(inDays(5))).cover).toBe("discounted");
    expect((await ask(inDays(9))).cover).toBe("included");
  });

  test("a monthly allowance resets each package month", async () => {
    const { customer, vehicle, sub } = await memberOf(CARE);
    const source = await seedSource();
    const first = await jobFor(customer, vehicle, source, await booking(customer, vehicle, sub, "Oil Change", inDays(2)));
    const sameMonth = await jobFor(customer, vehicle, source, await booking(customer, vehicle, sub, "Oil Change", inDays(10)));
    const nextMonth = await jobFor(customer, vehicle, source, await booking(customer, vehicle, sub, "Oil Change", inDays(40)));
    expect(first.membership.cover).toBe("included");
    expect(sameMonth.membership.cover).toBe("none"); // no discount on this plan
    expect(nextMonth.membership.cover).toBe("included");
    expect(nextMonth.membership.reserved_key).toBe("oil#m1");
  });

  test("a visit after the package has ended is not covered", async () => {
    const { customer, vehicle, sub } = await memberOf(WASH);
    const source = await seedSource();
    const after = new Date(new Date(sub.endDate).getTime() + DAY);

    const offered = await resolveCover({
      customerId: customer._id,
      vehicleId: vehicle._id,
      serviceType: "Car Wash - Full",
      at: after,
    });
    expect(offered.cover).toBe("none");

    // Even if a booking was stamped as covered, the job is not.
    const job = await jobFor(customer, vehicle, source, await booking(customer, vehicle, sub, "Car Wash - Full", after));
    expect(job.membership.cover).toBe("none");
    expect((await CustomerSubscription.findById(sub._id)).usage).toHaveLength(0);
  });

  test("one covered visit per service per day", async () => {
    const { customer, vehicle, sub } = await memberOf(WASH);
    const source = await seedSource();
    const morning = inDays(2);
    const afternoon = new Date(morning.getTime() + 3 * HOUR);
    const a = await jobFor(customer, vehicle, source, await booking(customer, vehicle, sub, "Car Wash - Full", morning));
    const b = await jobFor(customer, vehicle, source, await booking(customer, vehicle, sub, "Car Wash - Exterior", afternoon));
    // Same Qatar day unless the three hours cross midnight; then both are free.
    const sameDay = a.membership.visit_day === b.membership.visit_day || b.membership.visit_day == null;
    expect(a.membership.cover).toBe("included");
    if (sameDay) expect(b.membership.cover).toBe("discounted");
    else expect(b.membership.cover).toBe("included");
  });
});

describe("Cancelling a covered visit", () => {
  async function heldJob(when) {
    const member = await memberOf(WASH);
    const source = await seedSource();
    const job = await jobFor(
      member.customer,
      member.vehicle,
      source,
      await booking(member.customer, member.vehicle, member.sub, "Car Wash - Full", when)
    );
    expect(job.membership.cover).toBe("included");
    return { ...member, job };
  }
  const washRow = async (sub, key) =>
    (await CustomerSubscription.findById(sub._id)).usage.find((u) => u.bucket === key);

  test("in good time: the visit comes back", async () => {
    const { customer, sub, job } = await heldJob(inDays(3));
    await cancelJob({ jobId: job._id, actor: "customer", actorId: customer._id });
    expect(await washRow(sub, job.membership.reserved_key)).toMatchObject({ used: 0, reserved: 0 });
    expect((await Job.findById(job._id)).membership.forfeited_at).toBeNull();
  });

  test("by the customer under two hours before: the visit is used", async () => {
    const { customer, sub, job } = await heldJob(new Date(Date.now() + HOUR));
    await cancelJob({ jobId: job._id, actor: "customer", actorId: customer._id });
    expect(await washRow(sub, job.membership.reserved_key)).toMatchObject({ used: 1, reserved: 0 });
    expect((await Job.findById(job._id)).membership.forfeited_at).not.toBeNull();
  });

  test("by Sanad, however late: the visit comes back", async () => {
    const { sub, job } = await heldJob(new Date(Date.now() + HOUR));
    await cancelJob({ jobId: job._id, actor: "admin", reason: "No technician free" });
    expect(await washRow(sub, job.membership.reserved_key)).toMatchObject({ used: 0, reserved: 0 });
  });
});

describe("What the admin can enter", () => {
  test("a slip of the finger is refused: 100 a week, an unknown category", async () => {
    const tooMany = JSON.parse(JSON.stringify(WASH));
    tooMany.intervals[0].included[0].quota = 100;
    const a = await request(adminApp).post("/api/subscription-plans").set(superAdmin()).send(tooMany);
    expect(a.status).toBe(400);
    expect(a.body.message).toMatch(/at most 21 visits a week/);

    const b = await request(adminApp)
      .post("/api/subscription-plans")
      .set(superAdmin())
      .send({ ...WASH, category: "spaceships" });
    expect(b.status).toBe(400);
    expect(b.body.message).toMatch(/Category must be one of/);
  });

  test("a plan made before categories is 'general' and still works as it did", async () => {
    const legacy = await SubscriptionPlan.create({
      code: "old",
      name_en: "Old",
      discountPercent: 0,
      intervals: [
        { interval: "month", durationMonths: 1, priceQar: 30, included: [{ serviceTypes: ["Oil Change"], quota: 1, bucket: "oil" }] },
      ],
    });
    expect(legacy.category).toBe("general");
    const customer = await seedCustomer();
    const vehicle = await seedCustomerVehicle(customer);
    expect((await grant(vehicle, legacy)).status).toBe(201);
    const source = await seedSource();
    const sub = await CustomerSubscription.findOne({ customer_vehicle_id: vehicle._id });
    const job = await jobFor(customer, vehicle, source, await booking(customer, vehicle, sub, "Oil Change", inDays(1)));
    expect(job.membership).toMatchObject({ cover: "included", reserved_key: "oil" });
  });
});

describe("Card payment for packages only", () => {
  test("SKIPCASH_JOB_PAYMENTS=false: packages are sold by card, jobs are not", async () => {
    const config = () => request(techApp).get("/api/config/public");
    let flags = (await config()).body.flags;
    expect(flags).toMatchObject({ skipcash: true, membership_card: true });

    process.env.SKIPCASH_JOB_PAYMENTS = "false";
    flags = (await config()).body.flags;
    expect(flags).toMatchObject({ skipcash: false, membership_card: true });

    const customer = await seedCustomer();
    const vehicle = await seedCustomerVehicle(customer);
    const auth = bearer(customerToken(customer._id));

    const job = await Job.findOne({});
    const jobPay = await request(techApp)
      .post(`/api/jobs/${job?._id || "507f1f77bcf86cd799439011"}/skipcash/session`)
      .set(auth)
      .send({});
    expect(jobPay.status).toBe(503);
    expect(jobPay.body.code).toBe("SKIPCASH_DISABLED");

    const plan = await createPlan(WASH);
    const buy = await request(techApp)
      .post("/api/membership/checkout")
      .set(auth)
      .send({ plan_id: plan._id.toString(), interval: "month", customer_vehicle_id: vehicle._id.toString() });
    expect(buy.status).toBe(200);
    expect(buy.body.pay_url).toBeTruthy();
  });
});
