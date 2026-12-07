/**
 * Technicians selling packages (owner, 6 Dec 2026) and the Earnings total
 * that shows only the gross profit finance has audited.
 *
 * Sell flow: Settings > Sell a package in the technician app. The customer
 * pays cash, by card machine or by Fawran (the payment link was taken out on
 * 7 Dec 2026); cash goes onto the technician's cash balance and settlement,
 * Fawran waits for finance (on the finance portal, or a full admin on the
 * admin website).
 */
const request = require("supertest");

jest.mock("../../clicks-admin-api/src/utils/techApiNotify", () => ({
  postToTechApi: jest.fn(async () => true),
}));
const { postToTechApi } = require("../../clicks-admin-api/src/utils/techApiNotify");
const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const {
  seedCustomer,
  seedCustomerVehicle,
  seedTechnician,
  seedFinanceUser,
  seedSource,
  seedCompletedJob,
} = require("../helpers/seed");
const { technicianToken, bearer } = require("../helpers/tokens");
const {
  Customer,
  CustomerVehicle,
  CustomerSubscription,
  SubscriptionPlan,
  TechnicianEarnings,
  TechnicianSettlement,
  Notification,
  Job,
  VehicleMake,
  VehicleModel,
  VehicleType,
} = require("../../clicks-shared/models");
const { seedMembershipPlans } = require("../../clicks-shared/services/membershipPlans");

let techApp;
let adminApp;
let texts;

beforeAll(async () => {
  process.env.LAUNCH_CUSTOMER_MEMBERSHIP = "true";
  process.env.PACKAGE_SALE_FAWRAN_NUMBER = "+974 4000 0000";
  process.env.INTERNAL_API_SECRET = process.env.INTERNAL_API_SECRET || "package-sale-internal";
  await connectTestDb();
  await TechnicianSettlement.createIndexes();
  ({ app: techApp } = require("../../clicks-customer-tech-api/src/createApp").createTechApp());
  adminApp = require("../../clicks-admin-api/src/createApp").createAdminApp();
});

afterAll(async () => {
  delete process.env.PACKAGE_SALE_FAWRAN_NUMBER;
  await disconnectTestDb();
});

beforeEach(async () => {
  await clearCollections();
  await seedMembershipPlans(SubscriptionPlan);
  texts = [];
  techApp.set("sendSms", async (to, message) => {
    texts.push({ to, message });
    return { ok: true };
  });
  postToTechApi.mockClear();
});

function qatarToday() {
  return new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

async function financeAuth() {
  const password = "package-sale-pass";
  const user = await seedFinanceUser(password);
  const res = await request(adminApp).post("/api/finance/auth/login").send({ email: user.email, password });
  expect(res.status).toBe(200);
  return { Authorization: `Bearer ${res.body.accessToken}` };
}

async function setup() {
  const technician = await seedTechnician({ firstName: "Yousef", lastName: "Karim" });
  const customer = await seedCustomer({ first_name: "Ahmed", last_name: "Mohamed", phone_number: "+97455123344" });
  const vehicle = await seedCustomerVehicle(customer, { plate_number: "129874" });
  const plan = await SubscriptionPlan.findOne({ code: "basic" });
  return { technician, customer, vehicle, plan, tech: bearer(technicianToken(technician._id)) };
}

function sell(tech, fields) {
  return request(techApp).post("/api/technicians/package-sales").set(tech).send(fields);
}

describe("Earnings: Total Earnings is the audited gross profit", () => {
  test("only audited jobs count, with a refund taken off", async () => {
    const technician = await seedTechnician();
    const source = await seedSource();
    const make = async (fields) => {
      const job = await seedCompletedJob({ technician, source, price: 200 });
      await Job.updateOne({ _id: job._id }, { $set: fields });
      return job;
    };
    await make({
      finance_status: "audited",
      finance_revenue: 200,
      finance_cost_total: 80,
      finance_net_profit: 120,
    });
    await make({
      finance_status: "audited",
      finance_revenue: 300,
      finance_cost_total: 100,
      finance_net_profit: 200,
      refunded_amount: 50,
    });
    // Done but not audited yet: not counted.
    await make({});

    const res = await request(techApp)
      .get("/api/technicians/dashboard")
      .set(bearer(technicianToken(technician._id)));
    expect(res.status).toBe(200);
    const perf = res.body.performance;
    expect(perf.totalEarnings).toBe(270);
    expect(perf.totalEarningsBasis).toBe("audited_gross_profit");
    expect(perf.auditedJobs).toBe(2);
    expect(perf.jobsAwaitingAudit).toBe(1);
  });
});

describe("finding the customer", () => {
  test("by phone, with each car's packages", async () => {
    const { tech, customer, vehicle } = await setup();
    const res = await request(techApp)
      .get("/api/technicians/package-sales/customer")
      .query({ phone: "55123344" })
      .set(tech);
    expect(res.status).toBe(200);
    expect(res.body.found).toBe(true);
    expect(res.body.customer.id).toBe(String(customer._id));
    expect(res.body.customer.has_app).toBe(true);
    expect(res.body.vehicles).toHaveLength(1);
    expect(res.body.vehicles[0].id).toBe(String(vehicle._id));
    expect(res.body.vehicles[0].plate).toBe("129874");
  });

  test("a number that is not in Sanad RSA", async () => {
    const { tech } = await setup();
    const res = await request(techApp)
      .get("/api/technicians/package-sales/customer")
      .query({ phone: "+97466667777" })
      .set(tech);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ found: false, phone: "+97466667777" });
  });

  test("a new customer: the account (theirs to take over) and the car", async () => {
    const { tech, technician, plan } = await setup();
    const make = await VehicleMake.create({ makeName: "Nissan", isActive: true });
    const model = await VehicleModel.create({ modelName: "Patrol", makeId: make._id, isActive: true });
    await VehicleType.create({ typeName: "SUV", isActive: true });
    const res = await request(techApp)
      .post("/api/technicians/package-sales/customers")
      .set(tech)
      .send({
        phone: "+97433102000",
        name: "Khalid Hassan",
        vehicle: { vehicle_make: make._id, vehicle_model: model._id, year: 2021, plate_number: "33102" },
      });
    expect(res.status).toBe(201);
    expect(res.body.customer).toMatchObject({ name: "Khalid Hassan", has_app: false });
    expect(res.body.vehicles[0]).toMatchObject({ label: "Nissan Patrol", plate: "33102" });
    const stored = await Customer.findById(res.body.customer.id).lean();
    expect(stored.account_origin).toBe("staff");
    expect(stored.claimed_at).toBeNull();
    expect(stored.email).toMatch(/@onboarding\.invalid$/);
    expect(String(stored.created_by_technician)).toBe(String(technician._id));

    // A sale to them says they have no app yet (the paid screen words it so).
    const sold = await sell(tech, {
      vehicle_id: res.body.vehicles[0].id,
      plan_id: String(plan._id),
      interval: "month",
      method: "card",
      reference: "R-9",
    });
    expect(sold.status).toBe(201);
    expect(sold.body.sale.customer.has_app).toBe(false);

    // The same number again is refused, and a plate cannot be on two accounts.
    const again = await request(techApp)
      .post("/api/technicians/package-sales/customers")
      .set(tech)
      .send({
        phone: "+97433102000",
        name: "Someone Else",
        vehicle: { vehicle_make: make._id, vehicle_model: model._id, year: 2021, plate_number: "99999" },
      });
    expect(again.status).toBe(409);
    expect(again.body.code).toBe("PHONE_ALREADY_REGISTERED");
    const plate = await request(techApp)
      .post("/api/technicians/package-sales/customers")
      .set(tech)
      .send({
        phone: "+97433102999",
        name: "Other Person",
        vehicle: { vehicle_make: make._id, vehicle_model: model._id, year: 2021, plate_number: "33102" },
      });
    expect(plate.status).toBe(409);
    expect(plate.body.code).toBe("PLATE_ALREADY_REGISTERED");
    expect(await Customer.countDocuments({ phone_number: "+97433102999" })).toBe(0);
  });
});

describe("selling", () => {
  test("no payment link: cash, card machine or Fawran only", async () => {
    const { tech, vehicle, plan } = await setup();
    const plans = await request(techApp)
      .get("/api/technicians/package-sales/plans")
      .query({ vehicle_id: String(vehicle._id) })
      .set(tech);
    expect(plans.status).toBe(200);
    expect(plans.body.methods).toEqual({ cash: true, card: true, fawran: true });
    expect(plans.body.link_hours).toBeUndefined();
    expect(plans.body.plans.every((row) => row.available)).toBe(true);

    const link = await sell(tech, {
      vehicle_id: String(vehicle._id),
      plan_id: String(plan._id),
      interval: "month",
      method: "link",
    });
    expect(link.status).toBe(400);
    expect(link.body.code).toBe("PACKAGE_SALE_METHOD");
    expect(await CustomerSubscription.countDocuments({})).toBe(0);
    expect(texts).toHaveLength(0);

    const resend = await request(techApp)
      .post(`/api/technicians/package-sales/${String(plan._id)}/resend`)
      .set(tech);
    expect(resend.status).toBe(404);
  });

  test("a waiting Fawran offer holds the car until it is cancelled", async () => {
    const { tech, vehicle, plan } = await setup();
    const res = await sell(tech, {
      vehicle_id: String(vehicle._id),
      plan_id: String(plan._id),
      interval: "month",
      method: "fawran",
    });
    expect(res.status).toBe(201);
    const sale = res.body.sale;
    expect(sale.number).toMatch(/^PKG-\d{5}$/);
    expect(sale.sold_by.name).toBe("Yousef Karim");
    expect(sale.pay_url).toBeUndefined();

    // A second package of the same kind waits until this one is settled.
    const second = await sell(tech, {
      vehicle_id: String(vehicle._id),
      plan_id: String(plan._id),
      interval: "month",
      method: "cash",
    });
    expect(second.status).toBe(409);
    expect(second.body.code).toBe("PACKAGE_SALE_WAITING");
    const plans = await request(techApp)
      .get("/api/technicians/package-sales/plans")
      .query({ vehicle_id: String(vehicle._id) })
      .set(tech);
    expect(plans.body.plans.find((row) => row.code === "basic")).toMatchObject({
      available: false,
      blocked: "sale_waiting",
      waiting_sale_id: sale.id,
    });

    const cancelled = await request(techApp).post(`/api/technicians/package-sales/${sale.id}/cancel`).set(tech);
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.sale.status).toBe("not_paid");
    expect(cancelled.body.sale.ended_reason).toBe("technician");

    // Finance no longer sees it waiting, and the car is free again.
    const finance = await financeAuth();
    const list = await request(adminApp).get("/api/finance/package-sales").set(finance);
    expect(list.body.waiting_fawran).toHaveLength(0);
    const again = await sell(tech, {
      vehicle_id: String(vehicle._id),
      plan_id: String(plan._id),
      interval: "month",
      method: "card",
      reference: "R-1",
    });
    expect(again.status).toBe(201);
    const mine = await request(techApp).get("/api/technicians/package-sales").set(tech);
    expect(mine.body.summary).toMatchObject({ month_count: 1, month_total: 29, waiting_finance: 0 });
    expect(mine.body.summary.waiting_payment).toBeUndefined();
  });

  test("cash: on at once, on the cash balance, and in the next settlement", async () => {
    const { tech, technician, vehicle, plan } = await setup();
    const res = await sell(tech, {
      vehicle_id: String(vehicle._id),
      plan_id: String(plan._id),
      interval: "month",
      method: "cash",
    });
    expect(res.status).toBe(201);
    expect(res.body.sale.status).toBe("paid");
    expect(res.body.cash_balance).toBe(29);
    expect(texts).toHaveLength(1);
    expect(texts[0].message).toContain("is active");
    const earnings = await TechnicianEarnings.findOne({ technician_id: technician._id }).lean();
    expect(earnings.cash_balance).toBe(29);

    const finance = await financeAuth();
    const today = qatarToday();
    const created = await request(adminApp)
      .post("/api/finance/settlements")
      .set(finance)
      .send({ technician_id: technician._id, period_from: today, period_to: today });
    expect(created.status).toBe(201);
    const line = created.body.settlement.entries.find((entry) => entry.type === "package_sale_cash");
    expect(line).toBeTruthy();
    expect(line.amount).toBe(29);
    expect(line.package_sale_id).toBe(res.body.sale.id);
    expect(created.body.settlement.totals.package_sale_cash).toBe(29);
    expect(created.body.settlement.totals.cash_to_collect).toBe(29);

    // A second cash sale while that draft is open goes straight into it.
    const plus = await SubscriptionPlan.findOne({ code: "plus" });
    const other = await seedCustomerVehicle(await seedCustomer({ phone_number: "+97455000111" }));
    const next = await sell(tech, {
      vehicle_id: String(other._id),
      plan_id: String(plus._id),
      interval: "month",
      method: "cash",
    });
    expect(next.status).toBe(201);
    const draft = await TechnicianSettlement.findById(created.body.settlement._id).lean();
    expect(draft.entries.filter((entry) => entry.type === "package_sale_cash")).toHaveLength(2);
    expect(draft.totals.cash_to_collect).toBe(68);
  });

  test("card machine: needs the receipt number, adds no cash", async () => {
    const { tech, technician, vehicle, plan } = await setup();
    const missing = await sell(tech, {
      vehicle_id: String(vehicle._id),
      plan_id: String(plan._id),
      interval: "month",
      method: "card",
    });
    expect(missing.status).toBe(400);
    expect(missing.body.code).toBe("PACKAGE_SALE_RECEIPT_REQUIRED");
    const res = await sell(tech, {
      vehicle_id: String(vehicle._id),
      plan_id: String(plan._id),
      interval: "month",
      method: "card",
      reference: "000123",
    });
    expect(res.status).toBe(201);
    expect(res.body.sale).toMatchObject({ status: "paid", reference: "000123", method: "card" });
    const earnings = await TechnicianEarnings.findOne({ technician_id: technician._id }).lean();
    expect(Number(earnings?.cash_balance) || 0).toBe(0);
  });

  test("Fawran: waits for finance, then on when finance confirms", async () => {
    const { tech, vehicle, plan } = await setup();
    const res = await sell(tech, {
      vehicle_id: String(vehicle._id),
      plan_id: String(plan._id),
      interval: "month",
      method: "fawran",
    });
    expect(res.status).toBe(201);
    expect(res.body.sale.status).toBe("waiting_finance");
    expect(res.body.fawran_number).toBe("+974 4000 0000");
    const summary = await request(techApp).get("/api/technicians/package-sales/summary").set(tech);
    expect(summary.body).toMatchObject({ enabled: true, waiting_finance: 1, month_count: 0 });

    const finance = await financeAuth();
    const list = await request(adminApp).get("/api/finance/package-sales").set(finance);
    expect(list.status).toBe(200);
    expect(list.body.waiting_fawran).toHaveLength(1);
    expect(list.body.by_technician[0]).toMatchObject({ name: "Yousef Karim", fawran_waiting: 1 });

    const confirmed = await request(adminApp)
      .post(`/api/finance/package-sales/${res.body.sale.id}/confirm-fawran`)
      .set(finance)
      .send({ reference: "FW 2612 0617" });
    expect(confirmed.status).toBe(200);
    expect(confirmed.body.outcome).toBe("activated");
    expect(confirmed.body.sale).toMatchObject({ status: "paid", reference: "FW 2612 0617" });
    expect(postToTechApi).toHaveBeenCalledWith(
      "/api/technicians/internal/package-sale-updated",
      expect.objectContaining({ sale_id: res.body.sale.id, event: "fawran_confirmed" })
    );
    const again = await request(adminApp)
      .post(`/api/finance/package-sales/${res.body.sale.id}/confirm-fawran`)
      .set(finance)
      .send({});
    expect(again.status).toBe(409);

    // The technician API sends the customer's receipt, once.
    const internal = () =>
      request(techApp)
        .post("/api/technicians/internal/package-sale-updated")
        .set("x-internal-secret", process.env.INTERNAL_API_SECRET)
        .send(postToTechApi.mock.calls[0][1]);
    expect((await internal()).status).toBe(200);
    expect((await internal()).status).toBe(200);
    expect(texts.filter((t) => t.message.includes("is active"))).toHaveLength(1);
  });

  test("Fawran not received: the offer ends and nothing goes on", async () => {
    const { tech, vehicle, plan } = await setup();
    const res = await sell(tech, {
      vehicle_id: String(vehicle._id),
      plan_id: String(plan._id),
      interval: "month",
      method: "fawran",
    });
    const finance = await financeAuth();
    const noReason = await request(adminApp)
      .post(`/api/finance/package-sales/${res.body.sale.id}/reject-fawran`)
      .set(finance)
      .send({});
    expect(noReason.status).toBe(400);
    const rejected = await request(adminApp)
      .post(`/api/finance/package-sales/${res.body.sale.id}/reject-fawran`)
      .set(finance)
      .send({ note: "Nothing arrived by 7 Dec" });
    expect(rejected.status).toBe(200);
    expect(rejected.body.sale.status).toBe("not_received");
    const sub = await CustomerSubscription.findById(res.body.sale.id).lean();
    expect(sub.status).toBe("cancelled");
    expect(sub.startDate).toBeNull();
  });

  test("a car that has a package of this kind is refused", async () => {
    const { tech, vehicle, plan } = await setup();
    await sell(tech, { vehicle_id: String(vehicle._id), plan_id: String(plan._id), interval: "month", method: "cash" });
    const plus = await SubscriptionPlan.findOne({ code: "plus" });
    const res = await sell(tech, {
      vehicle_id: String(vehicle._id),
      plan_id: String(plus._id),
      interval: "month",
      method: "cash",
    });
    if (plus.category === plan.category) {
      expect(res.status).toBe(409);
      expect(res.body.code).toBe("MEMBERSHIP_ALREADY_ACTIVE");
    } else {
      expect(res.status).toBe(201);
    }
  });

  test("the admin package list shows who sold it", async () => {
    const { tech, vehicle, plan } = await setup();
    await sell(tech, { vehicle_id: String(vehicle._id), plan_id: String(plan._id), interval: "month", method: "cash" });
    const { seedAdmin } = require("../helpers/seed");
    const { adminToken } = require("../helpers/tokens");
    await seedAdmin();
    const res = await request(adminApp)
      .get("/api/customer-subscriptions")
      .query({ source: "technician" })
      .set(bearer(adminToken("Super Admin")));
    expect(res.status).toBe(200);
    expect(res.body.subscriptions).toHaveLength(1);
    expect(res.body.subscriptions[0].sale).toMatchObject({
      sold_by_name: "Yousef Karim",
      method: "cash",
      method_label: "Cash",
      status: "paid",
    });
  });

  test("the finance report: totals by method, by technician, filters and search", async () => {
    const { tech, vehicle, plan } = await setup();
    await sell(tech, { vehicle_id: String(vehicle._id), plan_id: String(plan._id), interval: "month", method: "cash" });
    const other = await seedCustomerVehicle(await seedCustomer({ first_name: "Salem", phone_number: "+97455000222" }), {
      plate_number: "778812",
    });
    await sell(tech, {
      vehicle_id: String(other._id),
      plan_id: String(plan._id),
      interval: "month",
      method: "card",
      reference: "000777",
    });
    const third = await seedCustomerVehicle(await seedCustomer({ phone_number: "+97455000333" }));
    await sell(tech, { vehicle_id: String(third._id), plan_id: String(plan._id), interval: "month", method: "fawran" });

    const finance = await financeAuth();
    const res = await request(adminApp).get("/api/finance/package-sales").set(finance);
    expect(res.status).toBe(200);
    expect(res.body.sales).toHaveLength(3);
    expect(res.body.totals).toMatchObject({
      sold: 2,
      amount: 58,
      cash: 1,
      card: 1,
      fawran: 0,
      cash_amount: 29,
      card_amount: 29,
      fawran_waiting: 1,
      fawran_waiting_amount: 29,
      currency: "QAR",
    });
    expect(res.body.totals.link).toBeUndefined();
    expect(res.body.by_technician).toEqual([
      expect.objectContaining({ name: "Yousef Karim", sold: 2, cash: 1, card: 1, fawran_waiting: 1, total: 58, cash_total: 29 }),
    ]);
    expect(res.body.technicians.map((t) => t.name)).toContain("Yousef Karim");
    const counts = await request(adminApp).get("/api/finance/package-sales/counts").set(finance);
    expect(counts.status).toBe(200);
    expect(counts.body.fawran_waiting).toBe(1);
    expect(counts.body.latest_waiting_at).toBeTruthy();

    const byStatus = await request(adminApp).get("/api/finance/package-sales").query({ status: "paid" }).set(finance);
    expect(byStatus.body.sales).toHaveLength(2);
    // Filters on the list leave the month's figures alone.
    expect(byStatus.body.totals.sold).toBe(2);
    const byMethod = await request(adminApp).get("/api/finance/package-sales").query({ method: "card" }).set(finance);
    expect(byMethod.body.sales.map((sale) => sale.reference)).toEqual(["000777"]);
    const byPlate = await request(adminApp).get("/api/finance/package-sales").query({ q: "778812" }).set(finance);
    expect(byPlate.body.sales).toHaveLength(1);
    expect(byPlate.body.sales[0].customer.name).toContain("Salem");
    const byPhone = await request(adminApp).get("/api/finance/package-sales").query({ q: "55000222" }).set(finance);
    expect(byPhone.body.sales).toHaveLength(1);
    const lastMonth = await request(adminApp).get("/api/finance/package-sales").query({ month: "2020-01" }).set(finance);
    expect(lastMonth.body.sales).toHaveLength(0);
    // A Fawran transfer still waiting shows whatever month is open.
    expect(lastMonth.body.waiting_fawran).toHaveLength(1);
    const bad = await request(adminApp).get("/api/finance/package-sales").query({ month: "2026-13" }).set(finance);
    expect(bad.status).toBe(400);
  });

  test("a full admin sees package sales on the admin website and can confirm Fawran", async () => {
    const { tech, vehicle, plan } = await setup();
    const res = await sell(tech, {
      vehicle_id: String(vehicle._id),
      plan_id: String(plan._id),
      interval: "month",
      method: "fawran",
    });
    const { seedAdmin } = require("../helpers/seed");
    const { adminToken } = require("../helpers/tokens");
    await seedAdmin();
    const admin = bearer(adminToken("Super Admin"));
    const list = await request(adminApp).get("/api/finance-overview/package-sales").set(admin);
    expect(list.status).toBe(200);
    expect(list.body.waiting_fawran).toHaveLength(1);
    const badges = await request(adminApp).get("/api/dashboard/nav-badges").set(admin);
    expect(badges.body.packageSalesFawranWaiting).toBe(1);

    const confirmed = await request(adminApp)
      .post(`/api/finance-overview/package-sales/${res.body.sale.id}/confirm-fawran`)
      .set(admin)
      .send({ reference: "FW 1" });
    expect(confirmed.status).toBe(200);
    expect(confirmed.body.sale.status).toBe("paid");
    expect(confirmed.body.sale.finance.by_name).toBe("Admin Tester (admin)");
    const { AdminAuditLog } = require("../../clicks-shared/models");
    const audit = await AdminAuditLog.findOne({ action: "package_sale.fawran_confirmed" }).lean();
    expect(audit).toBeTruthy();

    const dispatcherId = "507f1f77bcf86cd799439022";
    await seedAdmin({ _id: dispatcherId, role: "Job Dispatcher" });
    const dispatcher = bearer(adminToken("Job Dispatcher", dispatcherId));
    const refused = await request(adminApp).get("/api/finance-overview/package-sales").set(dispatcher);
    expect(refused.status).toBe(403);
    const refusedConfirm = await request(adminApp)
      .post(`/api/finance-overview/package-sales/${res.body.sale.id}/reject-fawran`)
      .set(dispatcher)
      .send({ note: "Not allowed here" });
    expect(refusedConfirm.status).toBe(403);
    const dispatcherBadges = await request(adminApp).get("/api/dashboard/nav-badges").set(dispatcher);
    expect(dispatcherBadges.body).not.toHaveProperty("packageSalesFawranWaiting");
  });

  test("the old free-text screen's endpoint is retired", async () => {
    const { tech } = await setup();
    const res = await request(techApp).post("/api/technicians/subscriptions").set(tech).send({});
    expect(res.status).toBe(410);
    expect(res.body.code).toBe("TECH_SUBSCRIPTION_RETIRED");
  });

  test("selling can be switched off", async () => {
    const { tech, vehicle, plan } = await setup();
    process.env.TECHNICIAN_PACKAGE_SALES = "off";
    try {
      const res = await sell(tech, {
        vehicle_id: String(vehicle._id),
        plan_id: String(plan._id),
        interval: "month",
        method: "cash",
      });
      expect(res.status).toBe(503);
      const summary = await request(techApp).get("/api/technicians/package-sales/summary").set(tech);
      expect(summary.body.enabled).toBe(false);
    } finally {
      delete process.env.TECHNICIAN_PACKAGE_SALES;
    }
  });
});
