const request = require("supertest");
const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const { seedCustomer, seedCustomerJob } = require("../helpers/seed");
const { customerToken, bearer } = require("../helpers/tokens");
const { RepairProcedure, ServiceRequest } = require("../../clicks-shared/models");

let techApp;

beforeAll(async () => {
  await connectTestDb();
  ({ app: techApp } = require("../../clicks-customer-tech-api/src/createApp").createTechApp());
});

afterAll(async () => {
  await disconnectTestDb();
});

beforeEach(async () => {
  await clearCollections();
});

function history(customer) {
  return request(techApp)
    .get("/api/jobs/customer/history")
    .set(bearer(customerToken(customer._id)));
}

describe("Customer job history shows what was charged", () => {
  test("a job with parts carries base + parts as pricing.total; price stays the base", async () => {
    const customer = await seedCustomer();
    const job = await seedCustomerJob({ customer, jobStatus: "completed", price: 150 });
    await RepairProcedure.create([
      { job_id: job._id, technician_id: job.assignedTechnician, description: "Bulb", price: 12.5, quantity: 2 },
      { job_id: job._id, technician_id: job.assignedTechnician, description: "Fuse", price: 10 },
    ]);

    const res = await history(customer);
    expect(res.status).toBe(200);
    const row = res.body.jobs.find((j) => String(j._id) === String(job._id));
    expect(row.price).toBe(150);
    expect(row.pricing.total).toBe(185);
    expect(row.pricing.currency).toBe("QAR");
  });

  test("a job without parts totals its base price; an unpriced job has no pricing", async () => {
    const customer = await seedCustomer();
    const plain = await seedCustomerJob({ customer, jobStatus: "completed", price: 99.5 });
    const unpriced = await seedCustomerJob({ customer, jobStatus: "cancelled", price: null });

    const res = await history(customer);
    const byId = Object.fromEntries(res.body.jobs.map((j) => [String(j._id), j]));
    expect(byId[String(plain._id)].pricing.total).toBe(99.5);
    expect(byId[String(unpriced._id)].pricing).toBeUndefined();
  });

  test("one customer's parts never leak into another customer's rows", async () => {
    const a = await seedCustomer({ phone_number: "+97450000001", email: "a@test.local" });
    const b = await seedCustomer({ phone_number: "+97450000002", email: "b@test.local" });
    const jobA = await seedCustomerJob({ customer: a, jobStatus: "completed", price: 100 });
    const jobB = await seedCustomerJob({ customer: b, jobStatus: "completed", price: 100 });
    await RepairProcedure.create({
      job_id: jobA._id,
      technician_id: jobA.assignedTechnician,
      description: "Belt",
      price: 40,
    });

    const resB = await history(b);
    expect(resB.body.jobs).toHaveLength(1);
    expect(String(resB.body.jobs[0]._id)).toBe(String(jobB._id));
    expect(resB.body.jobs[0].pricing.total).toBe(100);
  });

  test("a pending booking with no technician is listed, and one already turned into a job is not", async () => {
    const customer = await seedCustomer();
    const waiting = await ServiceRequest.create({
      customer_id: customer._id,
      service_type: "Battery Change",
      timing: "immediate",
      status: "pending",
      location: { type: "Point", coordinates: [51.53, 25.28] },
      location_label: "West Bay",
    });
    const job = await seedCustomerJob({ customer, jobStatus: "pending" });
    await ServiceRequest.create({
      customer_id: customer._id,
      service_type: "Oil Change",
      timing: "immediate",
      status: "assigned",
      job_id: job._id,
      location: { type: "Point", coordinates: [51.53, 25.28] },
    });

    const res = await history(customer);
    expect(res.status).toBe(200);
    expect(res.body.pending_bookings).toHaveLength(1);
    expect(res.body.pending_bookings[0].id).toBe(String(waiting._id));
    expect(res.body.pending_bookings[0].service_type).toBe("Battery Change");
    expect(res.body.pending_bookings[0].location.address).toBe("West Bay");
    expect(res.body.jobs.some((j) => String(j._id) === String(job._id))).toBe(true);
  });
});
