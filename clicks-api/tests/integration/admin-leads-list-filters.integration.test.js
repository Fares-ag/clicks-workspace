const request = require("supertest");
const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const { adminToken, bearer } = require("../helpers/tokens");
const { seedAdmin, seedSource } = require("../helpers/seed");
const Lead = require("../../clicks-shared/models/Lead");
const mongoose = require("mongoose");

let adminApp;

beforeAll(async () => {
  await connectTestDb();
  adminApp = require("../../clicks-admin-api/src/createApp").createAdminApp();
});

afterAll(async () => {
  await disconnectTestDb();
});

beforeEach(async () => {
  await clearCollections();
  await seedAdmin();
});

async function seedLead(source, overrides = {}) {
  return Lead.create({
    clientName: overrides.clientName || "Filter Customer",
    clientMobileNumber: overrides.clientMobileNumber || "+97433330001",
    inquiry: overrides.inquiry || "Need a jump start",
    source: source._id,
    status: overrides.status || "new",
    serviceType: overrides.serviceType || "",
    timing: overrides.timing,
    business_id: overrides.business_id || null,
    businessName: overrides.businessName || null,
    service_request_id: overrides.service_request_id || undefined,
    converted_at: overrides.converted_at,
    lost_at: overrides.lost_at,
    createdAt: overrides.createdAt,
  });
}

describe("Admin leads list filters", () => {
  test("status=converted returns only converted leads", async () => {
    const source = await seedSource("Lead filter status");
    await seedLead(source, { status: "new", clientName: "Open one" });
    await seedLead(source, { status: "converted", clientName: "Won one" });
    const token = adminToken("Super Admin");

    const res = await request(adminApp)
      .get("/api/leads")
      .query({ status: "converted" })
      .set(bearer(token));

    expect(res.status).toBe(200);
    expect(res.body.leads.map((l) => l.clientName)).toEqual(["Won one"]);
  });

  test("status=open matches new, contacted and qualified", async () => {
    const source = await seedSource("Lead filter open");
    await seedLead(source, { status: "new", clientName: "New" });
    await seedLead(source, { status: "lost", clientName: "Lost" });
    await seedLead(source, { status: "qualified", clientName: "Qualified" });
    const token = adminToken("Super Admin");

    const res = await request(adminApp)
      .get("/api/leads")
      .query({ status: "open" })
      .set(bearer(token));

    expect(res.status).toBe(200);
    const names = res.body.leads.map((l) => l.clientName).sort();
    expect(names).toEqual(["New", "Qualified"]);
  });

  test("leadOrigin=business matches business portal leads", async () => {
    const source = await seedSource("Lead filter origin");
    await seedLead(source, { clientName: "Walk-in" });
    await seedLead(source, {
      clientName: "Partner",
      business_id: new mongoose.Types.ObjectId(),
      businessName: "Partner Co",
    });
    const token = adminToken("Super Admin");

    const res = await request(adminApp)
      .get("/api/leads")
      .query({ leadOrigin: "business" })
      .set(bearer(token));

    expect(res.status).toBe(200);
    expect(res.body.leads.map((l) => l.clientName)).toEqual(["Partner"]);
  });

  test("serviceType filters the job-type on the lead", async () => {
    const source = await seedSource("Lead filter type");
    await seedLead(source, { clientName: "Tow", serviceType: "Towing" });
    await seedLead(source, { clientName: "Tire", serviceType: "Flat Tire" });
    const token = adminToken("Super Admin");

    const res = await request(adminApp)
      .get("/api/leads")
      .query({ serviceType: "Towing" })
      .set(bearer(token));

    expect(res.status).toBe(200);
    expect(res.body.leads.map((l) => l.clientName)).toEqual(["Tow"]);
  });

  test("source and dateFrom/dateTo filter together", async () => {
    const sourceA = await seedSource("Lead filter source A");
    const sourceB = await seedSource("Lead filter source B");
    // "Old A" is three months back; the window is the week around today, so the test does not age out.
    const day = (d) => d.toISOString().slice(0, 10);
    const old = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
    await seedLead(sourceA, { clientName: "Old A", createdAt: old });
    await Lead.collection.updateOne(
      { clientName: "Old A" },
      { $set: { createdAt: old } }
    );
    await seedLead(sourceA, { clientName: "New A" });
    await seedLead(sourceB, { clientName: "New B" });
    const token = adminToken("Super Admin");

    const res = await request(adminApp)
      .get("/api/leads")
      .query({
        source: String(sourceA._id),
        dateFrom: day(new Date(Date.now() - 3 * 24 * 60 * 60 * 1000)),
        dateTo: day(new Date(Date.now() + 3 * 24 * 60 * 60 * 1000)),
      })
      .set(bearer(token));

    expect(res.status).toBe(200);
    expect(res.body.leads.map((l) => l.clientName)).toEqual(["New A"]);
  });

  test("GET /api/leads/stats counts today and live pipeline", async () => {
    const source = await seedSource("Lead stats");
    await seedLead(source, { status: "new", clientName: "New" });
    await seedLead(source, { status: "qualified", clientName: "Qualified" });
    await seedLead(source, { status: "converted", clientName: "Won", converted_at: new Date() });
    const token = adminToken("Super Admin");

    const res = await request(adminApp)
      .get("/api/leads/stats")
      .set(bearer(token));

    expect(res.status).toBe(200);
    expect(res.body.leads.createdToday).toBe(3);
    expect(res.body.leads.open).toBe(2);
    expect(res.body.leads.new).toBe(1);
    expect(res.body.leads.qualified).toBe(1);
    expect(res.body.leads.convertedToday).toBe(1);
  });

  test("kpi=createdToday lists today's leads", async () => {
    const source = await seedSource("Lead kpi list");
    await seedLead(source, { clientName: "Today" });
    const token = adminToken("Super Admin");

    const res = await request(adminApp)
      .get("/api/leads")
      .query({ kpi: "createdToday" })
      .set(bearer(token));

    expect(res.status).toBe(200);
    expect(res.body.leads.some((l) => l.clientName === "Today")).toBe(true);
  });
});

describe("Admin create lead uniqueness", () => {
  test("two manual leads without a service request both succeed", async () => {
    const source = await seedSource("Manual lead unique");
    const token = adminToken("Super Admin");
    const body = {
      clientName: "Walk-in customer",
      clientMobileNumber: "+97455511111",
      inquiry: "Battery jump",
      source: String(source._id),
    };

    const first = await request(adminApp).post("/api/leads").set(bearer(token)).send(body);
    expect(first.status).toBe(201);

    const second = await request(adminApp)
      .post("/api/leads")
      .set(bearer(token))
      .send({ ...body, clientName: "Another walk-in", clientMobileNumber: "+97455511112" });
    expect(second.status).toBe(201);
    expect(second.body.lead?._id || second.body.lead?.lead_id).toBeTruthy();
    expect(second.body.lead._id || second.body.lead.lead_id).not.toBe(
      first.body.lead._id || first.body.lead.lead_id
    );
  });
});
