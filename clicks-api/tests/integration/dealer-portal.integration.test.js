/**
 * The dealership side of the insurance portal (15 Dec 2026).
 *
 *  - a dealership is an Insurer of kind "dealer": /me says so, and the
 *    dealership pages refuse an insurer's logins;
 *  - enrol at handover: a car with no plate, its plan chosen by brand, cover
 *    to handover + the plan's months, a duplicate VIN refused, the welcome
 *    text only when the dealership and the server both allow it;
 *  - a car is found by plate, full VIN, the VIN's last 6 characters, invoice
 *    number or the owner's phone; several matches are listed, not guessed;
 *  - a car on a plan is checked against the plan's services and its limits
 *    for the current year of cover;
 *  - the plate a job records is saved on a car that had none;
 *  - branches: Head office keeps them; Sales see their showroom's cars; a
 *    tow goes to the nearest service centre for the brand; After-sales see
 *    the cars towed to their centre and mark them received, ready, returned;
 *  - nothing here names the technician.
 * Every person, plate, VIN and company here is made up.
 */
const request = require("supertest");

const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const { adminToken, technicianToken, bearer } = require("../helpers/tokens");
const { seedAdmin, seedSource, seedTechnician } = require("../helpers/seed");
const models = require("../../clicks-shared/models");
const registry = require("../../clicks-shared/services/countryRegistry");

const { Job, CoveredVehicle, CoverPlan, Insurer, InsurerUser, Technician } = models;

const PASSWORD = "dealer-pass-12";
const DISPATCHER_ID = "507f1f77bcf86cd799439022";
// Al Waab, Doha, where the cars break down in these tests.
const LAT = 25.2854;
const LNG = 51.531;
const VIN_A = "JTMHV05J604123456";
const VIN_B = "JTMHV05J604654321";
const VIN_C = "SALGA2BE9KA123789";

let adminApp;
let techApp;
let seq = 0;

const admin = () => bearer(adminToken("Super Admin"));
const dispatcher = () => bearer(adminToken("Job Dispatcher", DISPATCHER_ID));
const day = (offset) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);

async function makeAccount(kind = "dealer", body = {}) {
  seq += 1;
  const res = await request(adminApp)
    .post("/api/insurers")
    .set(admin())
    .send({
      name: `${kind === "dealer" ? "Example Motors" : "Demo Insurance"} ${seq}`,
      visitLimit: 4,
      towLimit: 2,
      feePerVisit: 85,
      feePerTow: 180,
      contractStart: day(-800),
      contractEnd: day(800),
      ...body,
    });
  expect(res.status).toBe(201);
  if (kind === "dealer") await Insurer.updateOne({ _id: res.body.insurer.id }, { $set: { kind: "dealer" } });
  return { ...res.body.insurer, kind };
}

/** A portal login of the account, signed in, with its role and branch set. */
async function loginFor(account, { role = "owner", branch_id = null, name = "Aisha Example" } = {}) {
  seq += 1;
  const email = `staff-${seq}@dealer.test`;
  const made = await request(adminApp)
    .post(`/api/insurers/${account.id}/users`)
    .set(admin())
    .send({ name, email, password: PASSWORD, role: "owner" });
  expect(made.status).toBe(201);
  await InsurerUser.updateOne({ email }, { $set: { role, branch_id } });
  const res = await request(adminApp).post("/api/insurer/auth/login").send({ email, password: PASSWORD });
  expect(res.status).toBe(200);
  return { auth: bearer(res.body.accessToken), body: res.body, id: made.body.user.id };
}

async function makePlan(account, fields = {}) {
  return CoverPlan.create({
    insurer_id: account.id,
    countryCode: "QA",
    name: "Toyota 3 years",
    brands: ["Toyota"],
    months: 36,
    coveredServices: ["Towing", "Battery Replacement", "Flat Tire"],
    visitLimit: 2,
    towLimit: 1,
    pricePerCar: 250,
    ...fields,
  });
}

const enrolBody = (extra = {}) => ({
  vin: VIN_A,
  make: "Toyota",
  model: "Land Cruiser",
  year: 2026,
  holderName: "Khalid Example",
  holderPhone: "+974 5000 0142",
  invoiceNumber: "INV-2026-0001",
  ...extra,
});

const enrol = (auth, extra) => request(adminApp).post("/api/insurer/enrol").set(auth).send(enrolBody(extra));
const cover = (auth, q, jobType) =>
  request(adminApp).get("/api/insurer/cover").set(auth).query({ q, ...(jobType ? { jobType } : {}) });

async function dispatchJob(body = {}, as = dispatcher()) {
  const source = await seedSource("Phone");
  return request(adminApp)
    .post("/api/jobs")
    .set(as)
    .send({
      clientName: "Walk-in Caller",
      clientMobileNumber: "+97450000777",
      issue: "Car will not start",
      location: `${LAT}, ${LNG}`,
      dateTime: new Date().toISOString(),
      jobType: "Battery Replacement",
      price: 150,
      source: String(source._id),
      ...body,
    });
}

const jobIdOf = (res) => res.body.job?._id || res.body._id || res.body.job_id || res.body.job?.job_id;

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
  delete process.env.DEALER_WELCOME_TEXT;
  adminApp.set("sendDealerWelcomeText", undefined);
});

describe("A dealership's own words and pages", () => {
  test("/me says dealer or insurer; the dealership pages refuse an insurer", async () => {
    const dealer = await makeAccount("dealer");
    const insurer = await makeAccount("insurer");
    const d = await loginFor(dealer);
    const i = await loginFor(insurer);
    expect(d.body.insurer.kind).toBe("dealer");
    expect(i.body.insurer.kind).toBe("insurer");
    expect((await request(adminApp).get("/api/insurer/me").set(d.auth)).body.insurer.kind).toBe("dealer");

    for (const path of ["/api/insurer/branches", "/api/insurer/enrol/options", "/api/insurer/incoming"]) {
      expect((await request(adminApp).get(path).set(i.auth)).status).toBe(404);
      expect((await request(adminApp).get(path).set(d.auth)).status).toBe(200);
    }
    // Since 22 Dec 2026 an insurer has plans too (Silver, Gold), and garages instead of branches.
    expect((await request(adminApp).get("/api/insurer/plans").set(i.auth)).status).toBe(200);
    expect((await request(adminApp).get("/api/insurer/garages").set(d.auth)).status).toBe(404);
    expect((await enrol(i.auth)).status).toBe(404);
  });
});

describe("Enrol at handover", () => {
  test("a car with no plate is covered from today, on its brand's plan, until handover + the plan's months", async () => {
    const dealer = await makeAccount();
    const plan = await makePlan(dealer);
    await makePlan(dealer, { name: "Every brand 1 year", brands: [], months: 12, pricePerCar: 120 });
    const { auth } = await loginFor(dealer, { role: "sales", name: "Omar Seller" });

    const made = await enrol(auth, { handoverDate: "2026-12-14" });
    expect(made.status).toBe(201);
    expect(made.body.car).toMatchObject({ plate: "", vinNumber: VIN_A, holderName: "Khalid Example", soldBy: "Omar Seller" });
    expect(made.body.car.plan).toMatchObject({ id: String(plan._id), name: "Toyota 3 years" });
    expect(made.body.welcome_text).toBe("not_asked");
    const row = await CoveredVehicle.findOne({ vinKey: VIN_A }).lean();
    expect(row.coverStart.toISOString().slice(0, 10)).toBe("2026-12-14");
    expect(row.coverEnd.toISOString().slice(0, 10)).toBe("2029-12-14");
    expect(row.plateKey).toBe(`~${VIN_A}`);
    expect(row.invoiceNumber).toBe("INV-2026-0001");

    // Another brand takes the plan for every brand.
    const other = await enrol(auth, { vin: VIN_C, make: "Land Rover", model: "Defender", handoverDate: "2026-12-14" });
    expect(other.status).toBe(201);
    expect(other.body.car.plan.name).toBe("Every brand 1 year");
    expect((await CoveredVehicle.findOne({ vinKey: VIN_C }).lean()).coverEnd.toISOString().slice(0, 10)).toBe("2027-12-14");

    // The same VIN twice, written differently, is refused; so is a bad VIN.
    const twice = await enrol(auth, { vin: "jtmhv05j6-04123456" });
    expect(twice.status).toBe(409);
    expect(twice.body.code).toBe("VIN_TAKEN");
    expect((await enrol(auth, { vin: "12345" })).body.code).toBe("BAD_VIN");
    expect((await enrol(auth, { vin: VIN_B, holderPhone: "" })).body.code).toBe("NO_PHONE");
  });

  test("Sales and Head office enrol; After-sales and viewers cannot", async () => {
    const dealer = await makeAccount();
    for (const role of ["staff", "viewer"]) {
      const { auth } = await loginFor(dealer, { role });
      expect((await enrol(auth)).status).toBe(403);
    }
    const owner = await loginFor(dealer, { role: "owner" });
    expect((await enrol(owner.auth)).status).toBe(201);
  });

  test("the welcome text goes only when the dealership has it on and the server allows it", async () => {
    const dealer = await makeAccount();
    await makePlan(dealer);
    const { auth } = await loginFor(dealer, { role: "sales" });
    const sent = [];
    adminApp.set("sendDealerWelcomeText", async (body) => {
      sent.push(body);
      return "sent";
    });

    const off = await enrol(auth, { send_welcome_text: true });
    expect(off.body.welcome_text).toBe("off");
    process.env.DEALER_WELCOME_TEXT = "true";
    const stillOff = await enrol(auth, { vin: VIN_B, send_welcome_text: true });
    expect(stillOff.body.welcome_text).toBe("off");
    expect(sent).toHaveLength(0);

    await Insurer.updateOne({ _id: dealer.id }, { $set: { welcomeTextEnabled: true } });
    process.env.CUSTOMER_APP_LINK = "https://example.test/app";
    const on = await enrol(auth, { vin: VIN_C, send_welcome_text: true });
    expect(on.body.welcome_text).toBe("sent");
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ to: "+974 5000 0142", dealerName: dealer.name, appLink: "https://example.test/app" });
    delete process.env.CUSTOMER_APP_LINK;

    // The technician API makes the words itself and sends them.
    const texts = [];
    techApp.set("sendSms", async (to, message) => {
      texts.push({ to, message });
      return { ok: true };
    });
    const internal = await request(techApp)
      .post("/api/internal/dealer-welcome-text")
      .set("x-internal-secret", process.env.INTERNAL_API_SECRET)
      .send({ ...sent[0], coverEnd: "2029-12-14T00:00:00.000Z" });
    expect(internal.status).toBe(200);
    expect(texts[0].message).toBe(
      `${dealer.name}: your new car has roadside assistance by Sanad RSA until 14 December 2029. Get help any time in the Sanad RSA app: https://example.test/app`
    );
    expect((await request(techApp).post("/api/internal/dealer-welcome-text").send(sent[0])).status).toBe(401);
  });
});

describe("Finding a dealership's car", () => {
  test("by plate, full VIN, the VIN's last 6, invoice number and phone; several matches are listed", async () => {
    const dealer = await makeAccount();
    const { auth } = await loginFor(dealer);
    await enrol(auth, { plate: "31 4827" });
    await enrol(auth, { vin: VIN_B, invoiceNumber: "INV-2026-0002", holderPhone: "+974 5555 0199" });

    for (const q of ["31 4827", VIN_A, "jtmhv05j6 04123456", "123456", "INV-2026-0001", "50000142"]) {
      const res = await cover(auth, q, "Battery Replacement");
      expect(res.body).toMatchObject({ found: true, covered: true });
      expect(res.body.vehicle.vinNumber).toBe(VIN_A);
    }
    const plateless = await cover(auth, "654321");
    expect(plateless.body).toMatchObject({ found: true });
    expect(plateless.body.vehicle.plate).toBe("");

    // The same owner buys a second car: the phone now means two cars.
    await enrol(auth, { vin: VIN_C, make: "Lexus", model: "LX", invoiceNumber: "INV-2026-0003" });
    const two = await cover(auth, "+974 5000 0142");
    expect(two.body).toMatchObject({ found: false, ambiguous: true });
    expect(two.body.matches).toHaveLength(2);
    expect(two.body.matches.map((m) => m.vin_tail).sort()).toEqual(["123456", "123789"]);
    const picked = await cover(auth, two.body.matches.find((m) => m.vin_tail === "123789").term);
    expect(picked.body).toMatchObject({ found: true });
    expect(picked.body.vehicle.vinNumber).toBe(VIN_C);

    expect((await cover(auth, "999999")).body).toMatchObject({ found: false, covered: false });
  });

  test("the office finds a plateless car by VIN or phone, and a job made for it records its plate on the car", async () => {
    const dealer = await makeAccount();
    const { auth } = await loginFor(dealer);
    await enrol(auth);
    const check = (query) => request(adminApp).get("/api/insurers/cover-check").set(dispatcher()).query(query);

    expect((await check({ vin: VIN_A, jobType: "Battery Replacement" })).body).toMatchObject({ found: true, covered: true });
    const byPhone = await check({ phone: "50000142" });
    expect(byPhone.body.found).toBe(true);
    expect(byPhone.body.insurer).toMatchObject({ name: dealer.name, kind: "dealer" });
    expect((await check({ vehicle_id: byPhone.body.vehicle.id })).body.found).toBe(true);

    // A job by its VIN alone is the dealership's case.
    const byVin = await dispatchJob({ vinNumber: VIN_A, licensePlate: "" });
    expect(byVin.status).toBe(201);
    const first = await Job.findById(jobIdOf(byVin)).lean();
    expect(first.insurer).toMatchObject({ insurerName: dealer.name, covered: true });
    await Job.updateOne({ _id: first._id }, { $set: { job_status: "completed", completed_at: new Date() } });

    // The next job, picked from the cover box, records the new plate on the car.
    const withPlate = await dispatchJob({ licensePlate: "7 20561", insurer: { covered_vehicle_id: byPhone.body.vehicle.id } });
    expect(withPlate.status).toBe(201);
    const car = await CoveredVehicle.findOne({ vinKey: VIN_A }).lean();
    expect(car.plate).toBe("7 20561");
    expect(car.plateKey).toBe("720561");
    expect((await cover(auth, "7 20561")).body.found).toBe(true);
    expect((await check({ plate: "720561" })).body.found).toBe(true);
  });

  test("a technician's edit of the plate goes on a car that had none, and never replaces one", async () => {
    const dealer = await makeAccount();
    const { auth } = await loginFor(dealer);
    await enrol(auth);
    await enrol(auth, { vin: VIN_B, plate: "55 5555" });
    const technician = await seedTechnician();

    const made = await dispatchJob({ vinNumber: VIN_A, assignedTechnician: String(technician._id) });
    const jobId = jobIdOf(made);
    await Job.updateOne({ _id: jobId }, { $set: { job_status: "arrived", arrived_at: new Date() } });
    const edited = await request(techApp)
      .patch(`/api/jobs/${jobId}/details`)
      .set(bearer(technicianToken(technician._id)))
      .send({ licensePlate: "88 1234" });
    expect(edited.status).toBe(200);
    expect((await CoveredVehicle.findOne({ vinKey: VIN_A }).lean()).plateKey).toBe("881234");

    // A plate another car already has is never taken.
    await require("../../clicks-shared/services/dealerCover").savePlateOnCar(
      (await CoveredVehicle.findOne({ vinKey: VIN_A }).lean())._id,
      "99 9999"
    );
    expect((await CoveredVehicle.findOne({ vinKey: VIN_A }).lean()).plateKey).toBe("881234");
  });

  test("an insurer's search is unchanged: a VIN does not find its car", async () => {
    const insurer = await makeAccount("insurer");
    const { auth } = await loginFor(insurer);
    const added = await request(adminApp)
      .post("/api/insurer/cars/import")
      .set(auth)
      .send({ rows: [{ plate: "31 4827", vin: VIN_A, coverStart: day(-10), coverEnd: day(300), holderPhone: "+974 5000 0142" }] });
    expect(added.body).toMatchObject({ added: 1 });
    expect((await cover(auth, VIN_A)).body.found).toBe(false);
    expect((await cover(auth, "31 4827")).body.found).toBe(true);
    expect((await cover(auth, "50000142")).body.found).toBe(true);
    // A row with no plate is still refused for an insurer.
    const noPlate = await request(adminApp)
      .post("/api/insurer/cars/import")
      .set(auth)
      .send({ rows: [{ vin: VIN_B, coverStart: day(-10), coverEnd: day(300) }] });
    expect(noPlate.body.rejected[0].reason).toBe("The plate is missing");
    // And the office's VIN check does not reach an insurer's car.
    const office = await request(adminApp).get("/api/insurers/cover-check").set(dispatcher()).query({ vin: VIN_A });
    expect(office.body.found).toBe(false);
  });
});

describe("A plan's rules", () => {
  test("the plan's services and its limits for the current year of cover", async () => {
    const dealer = await makeAccount("dealer", { visitLimit: 10 });
    await makePlan(dealer, { coveredServices: ["Towing", "Battery Replacement"], visitLimit: 1, towLimit: 1 });
    const { auth } = await loginFor(dealer);
    // Handed over 400 days ago: now in its second year of cover.
    const made = await enrol(auth, { handoverDate: day(-400) });
    expect(made.status).toBe(201);

    const notInPlan = await cover(auth, VIN_A, "Flat Tire");
    expect(notInPlan.body).toMatchObject({ covered: false, reason: "service_not_covered" });
    expect(notInPlan.body.plan).toMatchObject({ name: "Toyota 3 years", visitLimit: 1 });
    expect(JSON.stringify(notInPlan.body)).not.toMatch(/pricePerCar/);

    // A visit in the first year does not count against the second.
    const old = await dispatchJob({ vinNumber: VIN_A });
    // Straight to the collection: Mongoose never changes a createdAt.
    await Job.collection.updateOne(
      { _id: new (require("mongoose").Types.ObjectId)(String(jobIdOf(old))) },
      { $set: { job_status: "completed", createdAt: new Date(Date.now() - 380 * 86400000) } }
    );
    const fresh = await cover(auth, VIN_A, "Battery Replacement");
    expect(fresh.body).toMatchObject({ covered: true });
    expect(fresh.body.usage).toMatchObject({ visits: 0, visitLimit: 1, visitsLeft: 1 });

    const now = await dispatchJob({ vinNumber: VIN_A });
    await Job.updateOne({ _id: jobIdOf(now) }, { $set: { job_status: "completed" } });
    const used = await cover(auth, VIN_A, "Battery Replacement");
    expect(used.body).toMatchObject({ covered: false, reason: "limit_used" });
    expect(used.body.usage).toMatchObject({ visits: 1, visitsLeft: 0 });

    // The car list shows the plan's limit, not the dealership's.
    const cars = await request(adminApp).get("/api/insurer/cars").set(auth);
    expect(cars.body.cars[0]).toMatchObject({ visitLimit: 1, plate: "" });
    expect(cars.body.cars[0].plan.name).toBe("Toyota 3 years");
  });
});

describe("Branches, the nearest service centre and the cars coming in", () => {
  async function setUp() {
    const dealer = await makeAccount();
    await makePlan(dealer, { coveredServices: ["Towing", "Battery Replacement"], visitLimit: 5, towLimit: 5 });
    const owner = await loginFor(dealer);
    const add = (body) => request(adminApp).post("/api/insurer/branches").set(owner.auth).send(body);
    const showroomA = (await add({ type: "showroom", name: "Salwa Road showroom" })).body.branch;
    const showroomB = (await add({ type: "showroom", name: "Lusail showroom" })).body.branch;
    // Near the breakdown but Lexus only; a little further and for Toyota; far away for every brand.
    const lexus = (await add({ type: "service_centre", name: "Lexus centre", brands: ["Lexus"], lat: 25.29, lng: 51.535 })).body.branch;
    const near = (await add({ type: "service_centre", name: "Toyota Al Sadd", brands: ["toyota"], lat: 25.28, lng: 51.5, address: "Al Sadd" })).body.branch;
    const far = (await add({ type: "service_centre", name: "Industrial Area centre", lat: 25.18, lng: 51.4 })).body.branch;
    return { dealer, owner, showroomA, showroomB, lexus, near, far };
  }

  test("Head office keeps branches; others cannot; Sales see only their showroom's cars", async () => {
    const { dealer, owner, showroomA, showroomB } = await setUp();
    const staff = await loginFor(dealer, { role: "staff" });
    expect((await request(adminApp).post("/api/insurer/branches").set(staff.auth).send({ type: "showroom", name: "X" })).status).toBe(403);
    const list = await request(adminApp).get("/api/insurer/branches").set(staff.auth);
    expect(list.body.branches).toHaveLength(5);
    const changed = await request(adminApp)
      .patch(`/api/insurer/branches/${showroomB.id}`)
      .set(owner.auth)
      .send({ hours: "Sat to Thu 9:00 to 21:00", phone: "+974 4000 0200" });
    expect(changed.body.branch).toMatchObject({ hours: "Sat to Thu 9:00 to 21:00" });
    expect((await request(adminApp).post("/api/insurer/branches").set(owner.auth).send({ type: "garage", name: "X" })).status).toBe(400);

    const salesA = await loginFor(dealer, { role: "sales", branch_id: showroomA.id });
    await enrol(salesA.auth, { branch_id: showroomB.id }); // Sales enrol at their own showroom, whatever is sent
    await enrol(owner.auth, { vin: VIN_B, branch_id: showroomB.id });
    const seenBySales = await request(adminApp).get("/api/insurer/cars").set(salesA.auth);
    expect(seenBySales.body.cars.map((c) => c.vinNumber)).toEqual([VIN_A]);
    expect(seenBySales.body.cars[0].branch).toMatchObject({ name: "Salwa Road showroom" });
    expect((await request(adminApp).get("/api/insurer/cars").set(owner.auth)).body.cars).toHaveLength(2);

    // Head office moves a login to another branch.
    const moved = await request(adminApp)
      .put(`/api/insurer/logins/${salesA.id}/branch`)
      .set(owner.auth)
      .send({ branch_id: showroomB.id });
    expect(moved.status).toBe(200);
    expect((await request(adminApp).get("/api/insurer/cars").set(salesA.auth)).body.cars.map((c) => c.vinNumber)).toEqual([VIN_B]);

    // Who works where, and the plan's price, are for Head office only.
    const ownerList = await request(adminApp).get("/api/insurer/branches").set(owner.auth);
    expect(ownerList.body.people.find((p) => p.id === salesA.id)).toMatchObject({ role: "sales", branch_id: showroomB.id });
    expect(list.body.people).toBeUndefined();
    expect((await request(adminApp).get("/api/insurer/plans").set(owner.auth)).body.plans[0].pricePerCar).toBe(250);
    expect((await request(adminApp).get("/api/insurer/plans").set(staff.auth)).body.plans[0].pricePerCar).toBeUndefined();
  });

  test("a tow goes to the nearest centre for the brand; dispatch's own choice wins", async () => {
    const { owner, near, far } = await setUp();
    await enrol(owner.auth);

    const check = await request(adminApp)
      .get("/api/insurers/cover-check")
      .set(dispatcher())
      .query({ vin: VIN_A, jobType: "Towing", lat: LAT, lng: LNG });
    expect(check.body.tow_destination).toMatchObject({ id: near.id, name: "Toyota Al Sadd" });
    expect(check.body.tow_choices.map((c) => c.name)).toEqual(["Toyota Al Sadd", "Industrial Area centre"]);

    const tow = await dispatchJob({ vinNumber: VIN_A, jobType: "Towing" });
    expect(tow.status).toBe(201);
    const job = await Job.findById(jobIdOf(tow)).lean();
    expect(job.insurer.towDestination).toMatchObject({ name: "Toyota Al Sadd", address: "Al Sadd" });
    expect(String(job.insurer.towDestination.branch_id)).toBe(near.id);
    await Job.updateOne({ _id: job._id }, { $set: { job_status: "completed", completed_at: new Date() } });

    const chosen = await dispatchJob({ vinNumber: VIN_A, jobType: "Towing", insurer: { tow_destination_branch_id: far.id } });
    const second = await Job.findById(jobIdOf(chosen)).lean();
    expect(second.insurer.towDestination.name).toBe("Industrial Area centre");

    // Not a tow: no destination.
    const battery = await dispatchJob({ vinNumber: VIN_A, jobType: "Battery Replacement" });
    expect((await Job.findById(jobIdOf(battery)).lean()).insurer.towDestination).toBeUndefined();
  });

  test("After-sales follow the cars towed to their centre: received, ready, returned", async () => {
    const { dealer, owner, near, far } = await setUp();
    await enrol(owner.auth);
    await enrol(owner.auth, { vin: VIN_B });
    const technician = await seedTechnician();

    const toNear = await dispatchJob({ vinNumber: VIN_A, jobType: "Towing", assignedTechnician: String(technician._id) });
    const toFar = await dispatchJob({ vinNumber: VIN_B, jobType: "Towing", insurer: { tow_destination_branch_id: far.id } });
    const nearId = jobIdOf(toNear);
    const farId = jobIdOf(toFar);
    // The car is on the truck, 2 km from the centre.
    await Job.updateOne({ _id: nearId }, { $set: { job_status: "in_progress", arrived_at: new Date() } });
    await Technician.updateOne(
      { _id: technician._id },
      { $set: { currentLocation: { type: "Point", coordinates: [51.5, 25.298] }, lastLocationAt: new Date() } }
    );

    const afterSales = await loginFor(dealer, { role: "staff", branch_id: near.id });
    const mine = await request(adminApp).get("/api/insurer/incoming").set(afterSales.auth);
    expect(mine.status).toBe(200);
    expect(mine.body.incoming.map((r) => r.id)).toEqual([String(nearId)]);
    expect(mine.body.incoming[0]).toMatchObject({ stage: { key: "on_the_way" }, centre: { name: "Toyota Al Sadd" } });
    expect(mine.body.incoming[0].eta_minutes).toBeGreaterThanOrEqual(2);
    expect(mine.body.incoming[0].eta_minutes).toBeLessThanOrEqual(5);
    const raw = JSON.stringify(mine.body);
    expect(raw).not.toMatch(/firstName|Test Technician|price|tech-.*@test\.local/);
    expect(raw).not.toContain(technician.phone);
    expect((await request(adminApp).get("/api/insurer/incoming").set(owner.auth)).body.incoming).toHaveLength(2);

    const step = (auth, id, name) => request(adminApp).post(`/api/insurer/incoming/${id}/${name}`).set(auth);
    expect((await step(afterSales.auth, nearId, "ready")).body.code).toBe("NOT_RECEIVED");
    expect((await step(afterSales.auth, farId, "received")).status).toBe(404);
    const received = await step(afterSales.auth, nearId, "received");
    expect(received.status).toBe(200);
    expect(received.body.incoming.stage.key).toBe("received");
    expect((await step(afterSales.auth, nearId, "received")).body.code).toBe("ALREADY");
    expect((await step(afterSales.auth, nearId, "ready")).body.incoming.stage.key).toBe("ready");
    expect((await step(afterSales.auth, nearId, "returned")).body.incoming.stage.key).toBe("returned");
    expect((await request(adminApp).get("/api/insurer/incoming").set(afterSales.auth)).body.incoming).toHaveLength(0);
    const done = await request(adminApp).get("/api/insurer/incoming").set(afterSales.auth).query({ show: "returned" });
    expect(done.body.incoming.map((r) => r.id)).toEqual([String(nearId)]);

    // The case shows where the car went; Sales do not see the incoming list.
    const shown = await request(adminApp).get(`/api/insurer/cases/${nearId}`).set(owner.auth);
    expect(shown.body.case.tow_destination).toMatchObject({ name: "Toyota Al Sadd" });
    const sales = await loginFor(dealer, { role: "sales" });
    expect((await request(adminApp).get("/api/insurer/incoming").set(sales.auth)).status).toBe(403);

    // Another dealership cannot touch it.
    const other = await loginFor(await makeAccount());
    expect((await step(other.auth, farId, "received")).status).toBe(404);
  });
});
