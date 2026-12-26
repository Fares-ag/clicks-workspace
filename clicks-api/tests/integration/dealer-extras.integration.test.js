/**
 * Dealerships: workshop visits advised, the dealer statement and reports, and
 * the admin site's plans, branches and Dealerships list (15 Dec 2026).
 *
 *  - only the technician assigned to a dealership's job can advise a visit;
 *    the dealership's After-sales sets New / Called / Booked / Not needed;
 *    an insurer is refused; the technician is never named;
 *  - a dealership's statement: one line per car enrolled in the month at its
 *    plan's price, plus covered visits and tows of cars without a plan;
 *  - an insurer's statement and report are exactly as before;
 *  - full admins manage plans and branches; ?kind= filters the list.
 * Every person, plate and company here is made up.
 */
const request = require("supertest");

const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const { adminToken, technicianToken, bearer } = require("../helpers/tokens");
const { seedAdmin, seedSource, seedTechnician } = require("../helpers/seed");
const models = require("../../clicks-shared/models");
const registry = require("../../clicks-shared/services/countryRegistry");

const { Job, CoveredVehicle, InsurerUser, CoverPlan, DealerBranch } = models;

const PASSWORD = "dealer-pass-12";
const DISPATCHER_ID = "507f1f77bcf86cd799439022";
let adminApp;
let techApp;
let seq = 0;

const admin = () => bearer(adminToken("Super Admin"));
const dispatcher = () => bearer(adminToken("Job Dispatcher", DISPATCHER_ID));
const day = (offset) => new Date(Date.now() + offset * 86400000);

async function makeAccount(kind, body = {}) {
  seq += 1;
  const res = await request(adminApp)
    .post("/api/insurers")
    .set(admin())
    .send({
      name: `${kind === "dealer" ? "Demo Motors" : "Demo Insurance"} ${seq}`,
      ...(kind === "dealer" ? { kind: "dealer" } : {}),
      feePerVisit: 85,
      feePerTow: 180,
      feePerCarPerYear: 10,
      visitLimit: 4,
      ...body,
    });
  expect(res.status).toBe(201);
  return res.body.insurer;
}

async function portalLogin(account, role = "owner") {
  seq += 1;
  const email = `login-${seq}@dealer.test`;
  const made = await request(adminApp)
    .post(`/api/insurers/${account.id}/users`)
    .set(admin())
    .send({ name: `Mona ${role}`, email, password: PASSWORD, role });
  expect(made.status).toBe(201);
  const res = await request(adminApp).post("/api/insurer/auth/login").send({ email, password: PASSWORD });
  expect(res.status).toBe(200);
  return { auth: bearer(res.body.accessToken), userId: made.body.user.id, email };
}

async function makeCar(account, extra = {}) {
  seq += 1;
  const vin = `JT3HN86R0X${String(100000 + seq).slice(-6)}0`;
  return CoveredVehicle.create({
    insurer_id: account.id,
    plate: "",
    plateKey: `~${vin}`,
    vinNumber: vin,
    vinKey: vin,
    vinTail: vin.slice(-6),
    holderName: "Khalid Example",
    holderPhone: "+974 5000 0142",
    vehicleMake: "Toyota",
    vehicleModel: "Land Cruiser",
    vehicleYear: 2026,
    coverStart: day(-2),
    coverEnd: day(363),
    handoverDate: day(-2),
    invoiceNumber: `INV-${seq}`,
    status: "active",
    ...extra,
  });
}

async function makeJob(account, car, { technician, status = "arrived", jobType = "Battery Replacement", covered = true, completedAt } = {}) {
  const source = await seedSource("Phone");
  return Job.create({
    clientName: "Khalid Example",
    clientMobileNumber: "+97450000142",
    issue: "Battery is flat",
    location: "25.2854, 51.531",
    locationCoordinates: { type: "Point", coordinates: [51.531, 25.2854] },
    dateTime: new Date(),
    jobType,
    vehicleMake: car ? car.vehicleMake : "Toyota",
    vehicleModel: car ? car.vehicleModel : "Camry",
    vehicleYear: car ? car.vehicleYear : 2024,
    price: 0,
    source: source._id,
    job_status: status,
    payment_status: "unpaid",
    ...(technician ? { assignedTechnician: technician._id } : {}),
    ...(status === "completed" ? { completed_at: completedAt || new Date(), arrived_at: new Date(Date.now() - 600000) } : {}),
    insurer: {
      insurer_id: account.id,
      insurerName: account.name,
      caseNumber: `SAN-${String(++seq).padStart(5, "0")}`,
      covered_vehicle_id: car ? car._id : null,
      covered,
      requested_at: new Date(Date.now() - 3600000),
    },
  });
}

const advise = (job, technician, note = "Brake pads worn, book a workshop check") =>
  request(techApp).post(`/api/jobs/${job._id}/visit-advised`).set(bearer(technicianToken(technician._id))).send({ note });

beforeAll(async () => {
  await connectTestDb();
  process.env.INTERNAL_API_SECRET = process.env.INTERNAL_API_SECRET || "test-internal-secret";
  adminApp = require("../../clicks-admin-api/src/createApp").createAdminApp();
  ({ app: techApp } = require("../../clicks-customer-tech-api/src/createApp").createTechApp());
});

afterAll(async () => {
  await disconnectTestDb();
});

beforeEach(async () => {
  await clearCollections();
  registry.clearCountryCache();
  await registry.seedQatarCountry();
  await seedAdmin();
  await seedAdmin({ _id: DISPATCHER_ID, role: "Job Dispatcher" });
});

describe("Workshop visit advised", () => {
  test("only the assigned technician advises; After-sales follows up; the technician is never named", async () => {
    const dealer = await makeAccount("dealer");
    const car = await makeCar(dealer);
    const tech = await seedTechnician({ firstName: "Rashid", lastName: "Mechanic", phone: "+97455512345" });
    const other = await seedTechnician({ email: "other-tech@test.local", phone: "+97455599999" });
    const job = await makeJob(dealer, car, { technician: tech });

    expect((await advise(job, other)).status).toBe(403);
    expect((await advise(job, tech, "")).status).toBe(400);
    const ok = await advise(job, tech);
    expect(ok.status).toBe(200);
    expect(ok.body.workshopVisitAdvised).toMatchObject({ status: "new", note: "Brake pads worn, book a workshop check" });
    const saved = await Job.findById(job._id).lean();
    expect(String(saved.workshopVisitAdvised.by_technician)).toBe(String(tech._id));

    const { auth } = await portalLogin(dealer, "staff");
    const list = await request(adminApp).get("/api/insurer/visits-advised").set(auth);
    expect(list.status).toBe(200);
    expect(list.body.total).toBe(1);
    expect(list.body.summary).toEqual({ new: 1, called: 0, booked: 0, not_needed: 0 });
    const row = list.body.visits[0];
    expect(row).toMatchObject({
      id: String(job._id),
      car: "Toyota Land Cruiser 2026",
      owner: { name: "Khalid Example", phone: "+974 5000 0142" },
      advised: { note: "Brake pads worn, book a workshop check" },
      status: "new",
    });
    expect(row.plate).toMatch(/^VIN /);
    const text = JSON.stringify(list.body);
    expect(text).not.toMatch(/Rashid|Mechanic|55512345|technician|price|cost/i);
    expect(text).not.toContain(String(tech._id));

    // Called, then booked, with a note; a wrong status is refused.
    expect((await request(adminApp).patch(`/api/insurer/visits-advised/${job._id}`).set(auth).send({ status: "maybe" })).status).toBe(400);
    const called = await request(adminApp).patch(`/api/insurer/visits-advised/${job._id}`).set(auth).send({ status: "called", note: "No answer, try tomorrow" });
    expect(called.status).toBe(200);
    expect(called.body.visit).toMatchObject({ status: "called", status_text: "Called", status_note: "No answer, try tomorrow", status_by_name: "Mona staff" });
    const booked = await request(adminApp).patch(`/api/insurer/visits-advised/${job._id}`).set(auth).send({ status: "booked", note: "Sunday 9:00" });
    expect(booked.body.visit).toMatchObject({ status: "booked", status_note: "Sunday 9:00" });
    const filtered = await request(adminApp).get("/api/insurer/visits-advised").set(auth).query({ status: "booked" });
    expect(filtered.body.total).toBe(1);
    expect((await request(adminApp).get("/api/insurer/visits-advised").set(auth).query({ status: "new" })).body.total).toBe(0);

    // A viewer reads but cannot change.
    const viewer = await portalLogin(dealer, "viewer");
    expect((await request(adminApp).get("/api/insurer/visits-advised").set(viewer.auth)).status).toBe(200);
    expect((await request(adminApp).patch(`/api/insurer/visits-advised/${job._id}`).set(viewer.auth).send({ status: "new" })).status).toBe(403);

    // Another dealership never sees it.
    const rival = await makeAccount("dealer");
    const rivalLogin = await portalLogin(rival);
    expect((await request(adminApp).get("/api/insurer/visits-advised").set(rivalLogin.auth)).body.total).toBe(0);
    expect((await request(adminApp).patch(`/api/insurer/visits-advised/${job._id}`).set(rivalLogin.auth).send({ status: "new" })).status).toBe(404);
  });

  test("an insurer's car cannot be advised, and an insurer's portal is refused", async () => {
    const insurer = await makeAccount("insurer");
    const car = await CoveredVehicle.create({
      insurer_id: insurer.id, plate: "31 4827", plateKey: "314827", holderName: "Khalid Example",
      coverStart: day(-30), coverEnd: day(300), status: "active",
    });
    const tech = await seedTechnician();
    const job = await makeJob(insurer, car, { technician: tech });
    const res = await advise(job, tech);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("NOT_DEALER_CAR");

    const { auth } = await portalLogin(insurer);
    expect((await request(adminApp).get("/api/insurer/visits-advised").set(auth)).status).toBe(404);
    expect((await request(adminApp).patch(`/api/insurer/visits-advised/${job._id}`).set(auth).send({ status: "called" })).status).toBe(404);
  });

  test("an After-sales login bound to a service centre sees only the brands it serves", async () => {
    const dealer = await makeAccount("dealer");
    const centre = await DealerBranch.create({ insurer_id: dealer.id, type: "service_centre", name: "Lexus Centre", brands: ["Lexus"] });
    const tech = await seedTechnician();
    const toyota = await makeJob(dealer, await makeCar(dealer), { technician: tech });
    const lexus = await makeJob(dealer, await makeCar(dealer, { vehicleMake: "Lexus", vehicleModel: "LX" }), { technician: tech });
    expect((await advise(toyota, tech)).status).toBe(200);
    expect((await advise(lexus, tech)).status).toBe(200);

    const staff = await portalLogin(dealer, "staff");
    await InsurerUser.updateOne({ _id: staff.userId }, { $set: { branch_id: centre._id } });
    const list = await request(adminApp).get("/api/insurer/visits-advised").set(staff.auth);
    expect(list.body.visits.map((v) => v.id)).toEqual([String(lexus._id)]);
    expect((await request(adminApp).patch(`/api/insurer/visits-advised/${toyota._id}`).set(staff.auth).send({ status: "called" })).status).toBe(404);

    const owner = await portalLogin(dealer, "owner");
    expect((await request(adminApp).get("/api/insurer/visits-advised").set(owner.auth)).body.total).toBe(2);
  });
});

describe("Dealer statement and reports", () => {
  test("one line per car enrolled at its plan's price, plus covered visits and tows outside a plan", async () => {
    const dealer = await makeAccount("dealer");
    const gold = await CoverPlan.create({ insurer_id: dealer.id, name: "Gold 3 years", months: 36, pricePerCar: 250, coveredServices: ["Towing", "Battery Replacement"] });
    const silver = await CoverPlan.create({ insurer_id: dealer.id, name: "Silver 1 year", months: 12, pricePerCar: 90 });
    const showroom = await DealerBranch.create({ insurer_id: dealer.id, type: "showroom", name: "Salwa Road Showroom" });
    const onGold1 = await makeCar(dealer, { plan_id: gold._id, branch_id: showroom._id });
    await makeCar(dealer, { plan_id: gold._id, branch_id: showroom._id, vehicleMake: "Lexus", vehicleModel: "LX" });
    await makeCar(dealer, { plan_id: silver._id });
    const noPlan = await makeCar(dealer);
    await makeCar(dealer, { status: "cancelled" }); // taken off: not charged

    // Covered jobs: one on a plan (inside its price), a visit and a tow of a car without one.
    await makeJob(dealer, onGold1, { status: "completed" });
    await makeJob(dealer, noPlan, { status: "completed" });
    await makeJob(dealer, noPlan, { status: "completed", jobType: "Towing" });
    await makeJob(dealer, noPlan, { status: "completed", covered: false }); // paid by the owner

    const { auth } = await portalLogin(dealer);
    const res = await request(adminApp).get("/api/insurer/statement").set(auth);
    expect(res.status).toBe(200);
    const s = res.body;
    expect(s.lines).toEqual([
      { key: `plan:${gold._id}`, item: "Cars enrolled on Gold 3 years", number: 2, rate: 250, amount: 500 },
      { key: `plan:${silver._id}`, item: "Cars enrolled on Silver 1 year", number: 1, rate: 90, amount: 90 },
      { key: "cars", item: "Cars enrolled without a plan", number: 1, rate: 10, amount: 10 },
      { key: "visits", item: "Covered visits outside a plan", number: 1, rate: 85, amount: 85 },
      { key: "tows", item: "Covered tows outside a plan", number: 1, rate: 180, amount: 180 },
    ]);
    expect(s.total).toBe(865);
    expect(s.cars).toHaveLength(4);
    expect(s.cars.find((c) => c.id === String(onGold1._id))).toMatchObject({
      plan: { name: "Gold 3 years" },
      branch: { name: "Salwa Road Showroom" },
      amount: 250,
      car: "Toyota Land Cruiser 2026",
    });
    expect(s.cases).toHaveLength(2);
    expect(s.cases.map((c) => c.amount).sort()).toEqual([180, 85]);
    expect(s).toMatchObject({ covered_cases: 3, plan_cases: 1, not_covered: 1 });
    expect(JSON.stringify(s)).not.toMatch(/technician|cost/i);

    // The Excel file has the cars sheet.
    const file = await request(adminApp).get("/api/insurer/statement/export").set(auth).buffer(true).parse((r, cb) => {
      const chunks = [];
      r.on("data", (c) => chunks.push(c));
      r.on("end", () => cb(null, Buffer.concat(chunks)));
    });
    expect(file.status).toBe(200);
    const XLSX = require("../../clicks-admin-api/node_modules/xlsx");
    const book = XLSX.read(file.body, { type: "buffer" });
    expect(book.SheetNames).toEqual(["Summary", "Cases", "Cars enrolled"]);
    expect(XLSX.utils.sheet_to_json(book.Sheets["Cars enrolled"], { header: 1 })).toHaveLength(5);

    // Reports: by showroom, brand, model, year, and cars ending in 60 days.
    await makeCar(dealer, { coverEnd: day(20), holderName: "Sara Example" });
    await makeCar(dealer, { coverEnd: day(90) });
    const r = await request(adminApp).get("/api/insurer/reports").set(auth);
    expect(r.status).toBe(200);
    expect(r.body.dealer.brands).toEqual([{ name: "Toyota", cases: 4, arrival_minutes: expect.any(Number) }]);
    expect(r.body.dealer.branches.map((b) => b.name).sort()).toEqual(["No showroom", "Salwa Road Showroom"]);
    expect(r.body.dealer.models[0]).toMatchObject({ name: "Toyota Land Cruiser", cases: 4 });
    expect(r.body.dealer.years).toEqual([expect.objectContaining({ name: "2026", cases: 4 })]);
    expect(r.body.dealer.ending_soon.map((c) => c.holderName)).toEqual(["Sara Example"]);
    expect(r.body.dealer.ending_soon[0].days_left).toBeGreaterThanOrEqual(19);
  });

  test("an insurer's statement and report are exactly as before", async () => {
    const insurer = await makeAccount("insurer");
    const car = await CoveredVehicle.create({
      insurer_id: insurer.id, plate: "31 4827", plateKey: "314827", holderName: "Khalid Example",
      coverStart: day(0), coverEnd: day(300), status: "active",
    });
    await makeJob(insurer, car, { status: "completed" });
    await makeJob(insurer, car, { status: "completed", jobType: "Towing" });
    const { auth } = await portalLogin(insurer);
    const s = (await request(adminApp).get("/api/insurer/statement").set(auth)).body;
    expect(s.lines).toEqual([
      { key: "visits", item: "Covered visits", number: 1, rate: 85, amount: 85 },
      { key: "tows", item: "Covered tows", number: 1, rate: 180, amount: 180 },
      { key: "cars", item: "Cars starting cover this month", number: 1, rate: 10, amount: 10 },
    ]);
    expect(s.total).toBe(275);
    expect(s).not.toHaveProperty("cars");
    expect(s).not.toHaveProperty("plan_cases");
    const r = (await request(adminApp).get("/api/insurer/reports").set(auth)).body;
    expect(r).not.toHaveProperty("dealer");
    expect(r.cases).toBe(2);
  });
});

describe("Admin site: Dealerships, plans and branches", () => {
  test("?kind= filters the list; a dealership is made with kind dealer", async () => {
    const insurer = await makeAccount("insurer");
    const dealer = await makeAccount("dealer");
    expect(dealer.kind).toBe("dealer");
    expect(insurer.kind).toBe("insurer");
    const only = async (kind) =>
      (await request(adminApp).get("/api/insurers").set(admin()).query(kind ? { kind } : {})).body.insurers.map((i) => i.id);
    expect(await only("dealer")).toEqual([dealer.id]);
    expect(await only("insurer")).toEqual([insurer.id]);
    expect((await only()).sort()).toEqual([insurer.id, dealer.id].sort());
  });

  test("plans and branches: add, change, switch off, delete when unused; insurers and dispatchers refused", async () => {
    const dealer = await makeAccount("dealer");
    const insurer = await makeAccount("insurer");
    const base = `/api/insurers/${dealer.id}`;

    // An insurer has plans too since 22 Dec 2026; branches stay a dealership's.
    expect((await request(adminApp).get(`/api/insurers/${insurer.id}/plans`).set(admin())).status).toBe(200);
    expect((await request(adminApp).get(`/api/insurers/${insurer.id}/branches`).set(admin())).status).toBe(400);
    expect((await request(adminApp).get(`${base}/plans`).set(dispatcher())).status).toBe(403);
    expect((await request(adminApp).post(`${base}/plans`).set(admin()).send({ name: "No months" })).status).toBe(400);
    expect((await request(adminApp).post(`${base}/plans`).set(admin()).send({ name: "Bad", months: 12, coveredServices: ["Flying"] })).status).toBe(400);

    const made = await request(adminApp)
      .post(`${base}/plans`)
      .set(admin())
      .send({ name: "Gold 3 years", brands: "Toyota, Lexus", months: 36, coveredServices: ["Towing", "Battery Replacement"], visitLimit: 4, towLimit: 2, partsIncluded: true, pricePerCar: 250 });
    expect(made.status).toBe(201);
    expect(made.body.plan).toMatchObject({ name: "Gold 3 years", brands: ["Toyota", "Lexus"], months: 36, visitLimit: 4, towLimit: 2, partsIncluded: true, pricePerCar: 250, isActive: true });
    const planId = made.body.plan.id;
    const changed = await request(adminApp).patch(`${base}/plans/${planId}`).set(admin()).send({ pricePerCar: 275, visitLimit: "", isActive: false });
    expect(changed.status).toBe(200);
    expect(changed.body.plan).toMatchObject({ pricePerCar: 275, visitLimit: null, isActive: false });
    expect((await request(adminApp).get(`${base}/plans`).set(admin())).body.plans).toHaveLength(1);

    const branch = await request(adminApp)
      .post(`${base}/branches`)
      .set(admin())
      .send({ type: "service_centre", name: "Industrial Area Service", address: "Street 24", lat: 25.19, lng: 51.43, brands: ["Toyota"], hours: "Sat to Thu 7:00 to 19:00", phone: "+974 4400 0000" });
    expect(branch.status).toBe(201);
    expect(branch.body.branch).toMatchObject({ type: "service_centre", name: "Industrial Area Service", location: { lat: 25.19, lng: 51.43 }, brands: ["Toyota"], isActive: true });
    expect((await request(adminApp).post(`${base}/branches`).set(admin()).send({ type: "garage", name: "X" })).status).toBe(400);
    const branchId = branch.body.branch.id;
    const moved = await request(adminApp).patch(`${base}/branches/${branchId}`).set(admin()).send({ lat: "", lng: "", isActive: false });
    expect(moved.body.branch).toMatchObject({ location: null, isActive: false });
    expect((await request(adminApp).get(`${base}/branches`).set(admin())).body.branches).toHaveLength(1);

    // In use: not deleted. Unused: deleted.
    await makeCar(dealer, { plan_id: planId, branch_id: branchId });
    expect((await request(adminApp).delete(`${base}/plans/${planId}`).set(admin())).status).toBe(409);
    expect((await request(adminApp).delete(`${base}/branches/${branchId}`).set(admin())).status).toBe(409);
    await CoveredVehicle.deleteMany({ insurer_id: dealer.id });
    expect((await request(adminApp).delete(`${base}/plans/${planId}`).set(admin())).status).toBe(200);
    expect((await request(adminApp).delete(`${base}/branches/${branchId}`).set(admin())).status).toBe(200);
    expect(await CoverPlan.countDocuments({ insurer_id: dealer.id })).toBe(0);

    // Another dealership's plan is not found under this one.
    const rival = await makeAccount("dealer");
    const theirs = await CoverPlan.create({ insurer_id: rival.id, name: "Theirs", months: 12 });
    expect((await request(adminApp).patch(`${base}/plans/${theirs._id}`).set(admin()).send({ name: "Mine" })).status).toBe(404);
  });
});
