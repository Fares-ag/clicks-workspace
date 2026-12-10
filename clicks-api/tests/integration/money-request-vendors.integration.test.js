/**
 * Owner's list, 9 Dec 2026 (second one):
 *  - finance keeps a vendor's Arabic name and transfer details (Fawran);
 *  - the technician picks the vendor from finance's list (required from app
 *    1.2.16; an older app still types a shop's name);
 *  - finance's money request lists show the vendor's name, phone and
 *    transfer details.
 */
const request = require("supertest");

jest.mock("../../clicks-admin-api/src/utils/techApiNotify", () => ({
  postToTechApi: jest.fn(async () => true),
}));
const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const { listenServer, closeServer } = require("../helpers/socket");
const { seedArrivedJob, seedFinanceUser, seedSource, seedTechnician } = require("../helpers/seed");
const { technicianToken, bearer } = require("../helpers/tokens");
const { Job, MoneyRequest, Vendor } = require("../../clicks-shared/models");

let techApp;
let server;
let adminApp;

beforeAll(async () => {
  await connectTestDb();
  const { createTechAppWithSocket } = require("../../clicks-customer-tech-api/src/createApp");
  ({ app: techApp, server } = await createTechAppWithSocket());
  await listenServer(server);
  adminApp = require("../../clicks-admin-api/src/createApp").createAdminApp();
});

afterAll(async () => {
  await closeServer(server);
  await disconnectTestDb();
});

beforeEach(async () => {
  await clearCollections();
});

async function financeAuth() {
  const password = "vendor-list-pass";
  const user = await seedFinanceUser(password);
  const res = await request(adminApp).post("/api/finance/auth/login").send({ email: user.email, password });
  expect(res.status).toBe(200);
  return { Authorization: `Bearer ${res.body.accessToken}` };
}

async function technicianWithJob() {
  const technician = await seedTechnician();
  const source = await seedSource();
  const job = await seedArrivedJob({ technician, source });
  await Job.updateOne({ _id: job._id }, { $set: { job_reference: "4821" } });
  return { technician, job, tech: bearer(technicianToken(technician._id)) };
}

const ask = (tech, body, version) => {
  const call = request(techApp).post("/api/technicians/money-requests").set(tech);
  if (version) call.set("x-app-version", version);
  return call.send({ purpose: "job_part", amount: 350, note: "Alternator belt", job: "4821", ...body });
};

describe("finance: a vendor's Arabic name and transfer details", () => {
  test("kept on create and edit, returned in the list, and searched", async () => {
    const finance = await financeAuth();
    const created = await request(adminApp)
      .post("/api/finance/vendors")
      .set(finance)
      .send({
        name: "Al Noor Batteries",
        nameAr: "  بطاريات النور ",
        phone: "+974 5555 1234",
        transferDetails: " Fawran 5555 1234 ",
      });
    expect(created.status).toBe(201);
    expect(created.body.vendor).toMatchObject({
      name: "Al Noor Batteries",
      nameAr: "بطاريات النور",
      transferDetails: "Fawran 5555 1234",
    });

    const id = created.body.vendor._id;
    const edited = await request(adminApp)
      .patch(`/api/finance/vendors/${id}`)
      .set(finance)
      .send({ transferDetails: "Fawran 7000 0000", nameAr: ["not", "a", "name"] });
    expect(edited.status).toBe(200);
    // A list is not a name: it is stored as nothing.
    expect(edited.body.vendor).toMatchObject({ transferDetails: "Fawran 7000 0000", nameAr: "" });
    // A query in place of a value never reaches the database.
    const injected = await request(adminApp)
      .patch(`/api/finance/vendors/${id}`)
      .set(finance)
      .send({ nameAr: { $ne: "" } });
    expect(injected.status).toBe(400);

    await request(adminApp).patch(`/api/finance/vendors/${id}`).set(finance).send({ nameAr: "بطاريات النور" }).expect(200);
    for (const search of ["النور", "7000 0000", "noor"]) {
      const list = await request(adminApp)
        .get(`/api/finance/vendors?search=${encodeURIComponent(search)}`)
        .set(finance);
      expect(list.status).toBe(200);
      expect(list.body.vendors.map((v) => v.name)).toEqual(["Al Noor Batteries"]);
    }
    const none = await request(adminApp).get("/api/finance/vendors?search=zzz").set(finance);
    expect(none.body.vendors).toEqual([]);
  });
});

describe("technician app: the vendor list", () => {
  test("active vendors only, by name, with both names and nothing of finance's", async () => {
    const { tech } = await technicianWithJob();
    await Vendor.create([
      { name: "Zed Tyres", nameAr: "إطارات زد", phone: "111", transferDetails: "Fawran 111" },
      { name: "Al Noor Batteries", nameAr: "بطاريات النور", category: "Batteries" },
      { name: "Closed Shop", isActive: false },
    ]);
    const res = await request(techApp).get("/api/technicians/money-requests/vendors").set(tech);
    expect(res.status).toBe(200);
    expect(res.body.vendors.map((v) => v.name)).toEqual(["Al Noor Batteries", "Zed Tyres"]);
    expect(res.body.vendors[0]).toEqual({
      id: expect.any(String),
      name: "Al Noor Batteries",
      name_ar: "بطاريات النور",
      category: "Batteries",
    });
    expect(JSON.stringify(res.body)).not.toMatch(/Fawran|phone|transfer/i);

    const unsigned = await request(techApp).get("/api/technicians/money-requests/vendors");
    expect(unsigned.status).toBe(401);
  });
});

describe("technician app: asking with a vendor", () => {
  test("the picked vendor is kept with its names; finance sees its phone and transfer details", async () => {
    const { tech } = await technicianWithJob();
    const vendor = await Vendor.create({
      name: "Al Noor Batteries",
      nameAr: "بطاريات النور",
      phone: "+974 5555 1234",
      transferDetails: "Fawran 5555 1234",
    });

    const asked = await ask(tech, { vendor_id: String(vendor._id), shop: "typed words are ignored" }, "1.2.16");
    expect(asked.status).toBe(201);
    expect(asked.body.request).toMatchObject({
      shop: "Al Noor Batteries",
      vendor: { id: String(vendor._id), name: "Al Noor Batteries", name_ar: "بطاريات النور" },
    });
    // Finance's details are not the technician's.
    expect(asked.body.request.vendor.phone).toBeUndefined();
    expect(asked.body.request.vendor.transfer_details).toBeUndefined();

    const finance = await financeAuth();
    const list = await request(adminApp).get("/api/finance/money-requests").set(finance);
    expect(list.status).toBe(200);
    expect(list.body.requests[0].vendor).toEqual({
      id: String(vendor._id),
      name: "Al Noor Batteries",
      name_ar: "بطاريات النور",
      phone: "+974 5555 1234",
      transfer_details: "Fawran 5555 1234",
    });

    // Finance corrects the vendor: every request naming it shows the new details.
    await Vendor.updateOne({ _id: vendor._id }, { $set: { transferDetails: "Fawran 7000 0000", phone: "7000 0000" } });
    const again = await request(adminApp).get("/api/finance/money-requests").set(finance);
    expect(again.body.requests[0].vendor).toMatchObject({ phone: "7000 0000", transfer_details: "Fawran 7000 0000" });

    // Found by the vendor's name, in either language.
    for (const search of ["noor", "النور"]) {
      const found = await request(adminApp)
        .get(`/api/finance/money-requests?search=${encodeURIComponent(search)}`)
        .set(finance);
      expect(found.body.total).toBe(1);
    }
    const missed = await request(adminApp).get("/api/finance/money-requests?search=zed").set(finance);
    expect(missed.body.total).toBe(0);
  });

  test("the new app must pick a vendor, and only one finance still uses", async () => {
    const { tech } = await technicianWithJob();
    const closed = await Vendor.create({ name: "Closed Shop", isActive: false });

    const none = await ask(tech, {}, "1.2.16");
    expect(none.status).toBe(400);
    expect(none.body.code).toBe("VENDOR_REQUIRED");
    const later = await ask(tech, { shop: "A shop I typed" }, "1.3.0+40");
    expect(later.body.code).toBe("VENDOR_REQUIRED");

    for (const vendor_id of [String(closed._id), "507f1f77bcf86cd799439099", "not-an-id", ["x"]]) {
      const refused = await ask(tech, { vendor_id }, "1.2.16");
      expect(refused.status).toBe(404);
      expect(refused.body.code).toBe("VENDOR_NOT_FOUND");
    }
    expect(await MoneyRequest.countDocuments({})).toBe(0);
  });

  test("an app from before the list still asks with a typed shop, or none", async () => {
    const { tech } = await technicianWithJob();
    const typed = await ask(tech, { shop: "Al Noor, Industrial Area" }, "1.2.15");
    expect(typed.status).toBe(201);
    expect(typed.body.request).toMatchObject({ shop: "Al Noor, Industrial Area", vendor: null });

    const bare = await ask(tech, {}, "1.2.14+28");
    expect(bare.status).toBe(201);
    const unnamed = await ask(tech, {});
    expect(unnamed.status).toBe(201);

    const finance = await financeAuth();
    const list = await request(adminApp).get("/api/finance/money-requests").set(finance);
    expect(list.body.requests.map((row) => row.vendor)).toEqual([null, null, null]);
    expect(list.body.requests.map((row) => row.shop)).toContain("Al Noor, Industrial Area");
  });

  test("sent for a job: the job's cost row names the vendor", async () => {
    const { tech, job } = await technicianWithJob();
    const vendor = await Vendor.create({ name: "Al Noor Batteries" });
    const asked = await ask(tech, { vendor_id: String(vendor._id) }, "1.2.16");
    expect(asked.status).toBe(201);
    const id = asked.body.request.id;

    const finance = await financeAuth();
    await request(adminApp)
      .post(`/api/finance/money-requests/${id}/approve`)
      .set(finance)
      .send({ amount: 350, batch_number: "B-7" })
      .expect(200);
    const sent = await request(adminApp).post(`/api/finance/money-requests/${id}/sent`).set(finance).send({ amount: 350 });
    expect(sent.status).toBe(200);
    expect(sent.body.request.job_cost_added).toBe(true);

    const stored = await Job.findById(job._id).lean();
    expect(stored.finance_extra_costs).toHaveLength(1);
    expect(String(stored.finance_extra_costs[0].vendor_id)).toBe(String(vendor._id));
    expect(stored.finance_extra_costs[0].label).toBe(`Parts (money request ${asked.body.request.label})`);
  });
});
