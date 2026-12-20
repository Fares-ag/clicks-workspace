/**
 * The insurance portal (14 Dec 2026).
 *
 *  - a full admin makes an insurer, its logins and its covered cars; office
 *    staff below full admin cannot, but can check a plate's cover;
 *  - an insurer's login signs in to /api/insurer and to nothing else; a wrong
 *    password, a switched-off login and a reset password are refused;
 *  - cover rules: unknown plate, ended, taken off, service not in the
 *    contract, every visit used, every tow used;
 *  - the insurer opens a case (a lead); dispatch turns it into a job that is
 *    stamped with the cover, has no inspection fee and tells the technician;
 *  - a job dispatch makes for a covered plate is the insurer's case too,
 *    unless dispatch sets the cover aside;
 *  - a cancelled case does not use up a visit;
 *  - live cases give the technician's position and minutes to arrival, never
 *    who the technician is;
 *  - one insurer never sees another's cars or cases;
 *  - the report and the statement add up; a tow partner's cost is recorded.
 * Every person, plate and company here is made up.
 */
const request = require("supertest");

const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const { adminToken, technicianToken, bearer } = require("../helpers/tokens");
const { seedAdmin, seedSource, seedTechnician } = require("../helpers/seed");
const models = require("../../clicks-shared/models");
const registry = require("../../clicks-shared/services/countryRegistry");

const { Job, Lead, CoveredVehicle, Vendor, VendorPurchase, Technician } = models;

const PASSWORD = "insurer-pass-1";
const LAT = 25.2854;
const LNG = 51.531;
const DISPATCHER_ID = "507f1f77bcf86cd799439022";

let adminApp;
let techApp;
let seq = 0;

const admin = () => bearer(adminToken("Super Admin"));
const dispatcher = () => bearer(adminToken("Job Dispatcher", DISPATCHER_ID));

const day = (offset) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);

async function makeInsurer(body = {}) {
  seq += 1;
  const res = await request(adminApp)
    .post("/api/insurers")
    .set(admin())
    .send({
      name: `Demo Insurance ${seq}`,
      visitLimit: 2,
      towLimit: 1,
      responseTargetMinutes: 60,
      feePerVisit: 85,
      feePerTow: 180,
      feePerCarPerYear: 10,
      contractStart: day(-200),
      contractEnd: day(400),
      hotline: "+974 4000 0100",
      ...body,
    });
  expect(res.status).toBe(201);
  return res.body.insurer;
}

async function makeLogin(insurer, body = {}) {
  seq += 1;
  const email = `claims-${seq}@insurer.test`;
  const res = await request(adminApp)
    .post(`/api/insurers/${insurer.id}/users`)
    .set(admin())
    .send({ name: "Aisha Example", email, password: PASSWORD, role: "owner", ...body });
  expect(res.status).toBe(201);
  return { ...res.body.user, email };
}

async function signIn(email, password = PASSWORD) {
  return request(adminApp).post("/api/insurer/auth/login").send({ email, password });
}

async function portalFor(insurer) {
  const login = await makeLogin(insurer);
  const res = await signIn(login.email);
  expect(res.status).toBe(200);
  return { login, auth: bearer(res.body.accessToken), body: res.body };
}

const car = (plate, extra = {}) => ({
  plate,
  policyNumber: `MP-${plate.replace(/\D/g, "")}`,
  holderName: "Khalid Example",
  holderPhone: "+974 5000 0142",
  make: "Toyota",
  model: "Land Cruiser",
  year: 2023,
  coverStart: day(-30),
  coverEnd: day(335),
  ...extra,
});

async function addCars(auth, rows) {
  const res = await request(adminApp).post("/api/insurer/cars/import").set(auth).send({ rows });
  expect(res.status).toBe(200);
  return res.body;
}

const cover = (auth, q, jobType) =>
  request(adminApp).get("/api/insurer/cover").set(auth).query({ q, ...(jobType ? { jobType } : {}) });

async function openCase(auth, plate, body = {}) {
  const found = await cover(auth, plate);
  expect(found.body.found).toBe(true);
  return request(adminApp)
    .post("/api/insurer/cases")
    .set(auth)
    .send({
      vehicle_id: found.body.vehicle.id,
      jobType: "Battery Replacement",
      driverName: "Khalid Example",
      driverPhone: "5000 0142",
      claimNumber: "CL-88231",
      place: "Al Waab Street, near gate 3",
      lat: LAT,
      lng: LNG,
      note: "Basement parking, level B2",
      ...body,
    });
}

async function convert(leadId, body = {}, as = dispatcher()) {
  return request(adminApp)
    .post(`/api/leads/${leadId}/convert`)
    .set(as)
    .send({
      location: `${LAT}, ${LNG}`,
      dateTime: new Date().toISOString(),
      jobType: "Battery Replacement",
      price: 0,
      issue: "Battery is flat",
      ...body,
    });
}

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

/** Moves a job on as its technician would, with the times given in minutes after the request. */
async function progress(jobId, { technician, accepted, enRoute, arrived, completed, status }) {
  const job = await Job.findById(jobId);
  const base = new Date(job.insurer?.requested_at || job.createdAt).getTime();
  const at = (m) => new Date(base + m * 60000);
  const set = { job_status: status };
  if (technician) Object.assign(set, { assignedTechnician: technician._id, assigned_at: at(1) });
  if (accepted != null) set.accepted_at = at(accepted);
  if (enRoute != null) set.en_route_at = at(enRoute);
  if (arrived != null) set.arrived_at = at(arrived);
  if (completed != null) set.completed_at = at(completed);
  await Job.updateOne({ _id: jobId }, { $set: set });
}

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

describe("Admin side: insurers, logins, covered cars", () => {
  test("a full admin makes an insurer with the usual services; a dispatcher cannot", async () => {
    const insurer = await makeInsurer();
    expect(insurer.coveredServices).toEqual(expect.arrayContaining(["Towing", "Battery Replacement", "Flat Tire"]));
    expect(insurer.visitLimit).toBe(2);

    const refused = await request(adminApp).post("/api/insurers").set(dispatcher()).send({ name: "Another Insurer" });
    expect(refused.status).toBe(403);

    const twice = await request(adminApp).post("/api/insurers").set(admin()).send({ name: insurer.name.toUpperCase() });
    expect(twice.status).toBe(409);

    const list = await request(adminApp).get("/api/insurers").set(admin());
    expect(list.body.insurers).toHaveLength(1);
    expect(list.body.insurers[0]).toMatchObject({ cars_on_cover: 0, open_cases: 0, logins: 0 });
  });

  test("terms are changed and checked", async () => {
    const insurer = await makeInsurer();
    const ok = await request(adminApp)
      .patch(`/api/insurers/${insurer.id}`)
      .set(admin())
      .send({ visitLimit: 4, towLimit: "", coveredServices: ["Towing", "Flat Tire"], feePerVisit: 90 });
    expect(ok.status).toBe(200);
    expect(ok.body.insurer).toMatchObject({ visitLimit: 4, towLimit: null, feePerVisit: 90 });
    expect(ok.body.insurer.coveredServices).toEqual(["Towing", "Flat Tire"]);

    const badService = await request(adminApp)
      .patch(`/api/insurers/${insurer.id}`)
      .set(admin())
      .send({ coveredServices: ["Free Lunch"] });
    expect(badService.status).toBe(400);

    const badDates = await request(adminApp)
      .patch(`/api/insurers/${insurer.id}`)
      .set(admin())
      .send({ contractStart: "2027-01-01", contractEnd: "2026-01-01" });
    expect(badDates.status).toBe(400);
  });

  test("logins: made, weak password refused, one email once, our staff upload a list", async () => {
    const insurer = await makeInsurer();
    const weak = await request(adminApp)
      .post(`/api/insurers/${insurer.id}/users`)
      .set(admin())
      .send({ name: "Short", email: "short@insurer.test", password: "short" });
    expect(weak.status).toBe(400);

    const login = await makeLogin(insurer);
    const again = await request(adminApp)
      .post(`/api/insurers/${insurer.id}/users`)
      .set(admin())
      .send({ name: "Twin", email: login.email, password: PASSWORD });
    expect(again.status).toBe(409);

    const upload = await request(adminApp)
      .post(`/api/insurers/${insurer.id}/cars/import`)
      .set(admin())
      .send({ rows: [car("31 4827"), car("7 20561"), { plate: "", coverStart: day(0), coverEnd: day(10) }] });
    expect(upload.body).toMatchObject({ added: 2, updated: 0 });
    expect(upload.body.rejected).toHaveLength(1);

    const detail = await request(adminApp).get(`/api/insurers/${insurer.id}`).set(admin());
    expect(detail.body.users).toHaveLength(1);
    expect(detail.body.cars.on_cover).toBe(2);
    // No password ever comes back.
    expect(JSON.stringify(detail.body)).not.toMatch(/password/i);
  });
});

describe("Signing in to the portal", () => {
  test("right password signs in; wrong password, unknown email and other portals are refused", async () => {
    const insurer = await makeInsurer();
    const login = await makeLogin(insurer);

    const ok = await signIn(login.email);
    expect(ok.status).toBe(200);
    expect(ok.body.insurer).toMatchObject({ name: insurer.name, responseTargetMinutes: 60, cars_on_cover: 0 });
    expect(ok.body.user.email).toBe(login.email);

    expect((await signIn(login.email, "wrong-password-1")).status).toBe(401);
    expect((await signIn("nobody@insurer.test")).status).toBe(401);

    const auth = bearer(ok.body.accessToken);
    expect((await request(adminApp).get("/api/insurer/me").set(auth)).status).toBe(200);
    // An insurer's token opens nothing on the admin or business side.
    for (const path of ["/api/insurers", "/api/jobs", "/api/business/me", "/api/finance/jobs", "/api/hr/employees"]) {
      const res = await request(adminApp).get(path).set(auth);
      expect([401, 403]).toContain(res.status);
    }
    // And an admin's token does not open the insurer portal.
    expect((await request(adminApp).get("/api/insurer/me").set(admin())).status).toBe(403);
    expect((await request(adminApp).get("/api/insurer/me")).status).toBe(401);
  });

  test("a reset password, a switched-off login and a switched-off insurer end the sign-in", async () => {
    const insurer = await makeInsurer();
    const { login, auth } = await portalFor(insurer);

    await request(adminApp)
      .post(`/api/insurers/${insurer.id}/users/${login.id}/reset-password`)
      .set(admin())
      .send({ password: "a-new-password-2" });
    expect((await request(adminApp).get("/api/insurer/me").set(auth)).status).toBe(401);
    expect((await signIn(login.email)).status).toBe(401);
    const fresh = await signIn(login.email, "a-new-password-2");
    expect(fresh.status).toBe(200);

    await request(adminApp).patch(`/api/insurers/${insurer.id}/users/${login.id}`).set(admin()).send({ isActive: false });
    expect((await request(adminApp).get("/api/insurer/me").set(bearer(fresh.body.accessToken))).status).toBe(401);
    expect((await signIn(login.email, "a-new-password-2")).status).toBe(401);

    const second = await portalFor(insurer);
    await request(adminApp).patch(`/api/insurers/${insurer.id}`).set(admin()).send({ isActive: false });
    expect((await request(adminApp).get("/api/insurer/me").set(second.auth)).status).toBe(403);
    expect((await signIn(second.login.email)).status).toBe(403);
  });
});

describe("Cover rules", () => {
  test("found by plate however it is written, by policy number and by phone", async () => {
    const insurer = await makeInsurer();
    const { auth } = await portalFor(insurer);
    await addCars(auth, [car("31 4827")]);

    for (const q of ["31 4827", "314827", "31-4827", "٣١٤٨٢٧", "MP-314827", "+97450000142"]) {
      const res = await cover(auth, q, "Battery Replacement");
      expect(res.body).toMatchObject({ found: true, covered: true, reason: "" });
      expect(res.body.usage).toMatchObject({ visits: 0, visitLimit: 2, visitsLeft: 2, towsLeft: 1 });
    }
    const unknown = await cover(auth, "99 0000");
    expect(unknown.body).toMatchObject({ found: false, covered: false });
  });

  test("ended, not started, taken off cover, and a service outside the contract", async () => {
    const insurer = await makeInsurer({ coveredServices: ["Towing", "Battery Replacement"] });
    const { auth } = await portalFor(insurer);
    await addCars(auth, [
      car("11 1111", { coverStart: day(-400), coverEnd: day(-5) }),
      car("22 2222", { coverStart: day(5), coverEnd: day(300) }),
      car("33 3333"),
      car("44 4444"),
    ]);
    expect((await cover(auth, "11 1111")).body).toMatchObject({ found: true, covered: false, reason: "expired" });
    expect((await cover(auth, "22 2222")).body).toMatchObject({ found: true, covered: false, reason: "not_started" });

    const cars = await request(adminApp).get("/api/insurer/cars").set(auth).query({ q: "33 3333" });
    await request(adminApp).post(`/api/insurer/cars/${cars.body.cars[0].id}/cancel`).set(auth);
    expect((await cover(auth, "33 3333")).body).toMatchObject({ found: true, covered: false, reason: "cancelled" });
    await request(adminApp).post(`/api/insurer/cars/${cars.body.cars[0].id}/restore`).set(auth);
    expect((await cover(auth, "33 3333")).body.covered).toBe(true);

    const notInContract = await cover(auth, "44 4444", "Flat Tire");
    expect(notInContract.body).toMatchObject({ covered: false, reason: "service_not_covered" });
    expect(notInContract.body.reason_text).toMatch(/not part of the cover/);
  });

  test("uploading a plate again renews it; a bad row is refused with its reason", async () => {
    const insurer = await makeInsurer();
    const { auth } = await portalFor(insurer);
    await addCars(auth, [car("31 4827", { coverStart: day(-400), coverEnd: day(-5) })]);
    expect((await cover(auth, "31 4827")).body.covered).toBe(false);

    const renewal = await addCars(auth, [
      car("314827", { coverStart: day(-4), coverEnd: day(360) }),
      car("55 5555", { coverStart: "31/12/2026", coverEnd: "01/01/2026" }),
      car("66 6666", { coverStart: "not a date" , coverEnd: undefined }),
    ]);
    expect(renewal).toMatchObject({ added: 1, updated: 1 });
    expect(renewal.rejected).toEqual([{ row: 2, plate: "55 5555", reason: "Cover ends before it starts" }]);
    expect((await cover(auth, "31 4827")).body.covered).toBe(true);
    expect(await CoveredVehicle.countDocuments({ plateKey: "314827" })).toBe(1);
    // A row with no dates takes the contract's dates.
    expect((await cover(auth, "66 6666")).body.covered).toBe(true);
  });
});

describe("A case from the portal to a completed job", () => {
  test("opened, converted by dispatch, tracked live, completed", async () => {
    const insurer = await makeInsurer();
    const { auth, login } = await portalFor(insurer);
    await addCars(auth, [car("31 4827")]);

    const opened = await openCase(auth, "31 4827");
    expect(opened.status).toBe(201);
    expect(opened.body.case).toMatchObject({
      kind: "lead",
      caseNumber: "SAN-00001",
      status: "received",
      service: "Battery Replacement",
      plate: "31 4827",
      claimNumber: "CL-88231",
      covered: true,
    });
    expect(opened.body.case.driver.phone).toBe("+97450000142");
    const leadId = opened.body.case.id;

    // One car, one open case.
    const twice = await openCase(auth, "31 4827");
    expect(twice.status).toBe(409);
    expect(twice.body.code).toBe("ALREADY_OPEN");

    let live = await request(adminApp).get("/api/insurer/cases/live").set(auth);
    expect(live.body.summary).toMatchObject({ open: 1, waiting: 1, on_the_way: 0 });

    // Dispatch sees whose case it is.
    const leads = await request(adminApp).get("/api/leads").set(dispatcher());
    const inList = (leads.body.leads || leads.body.data || []).find((l) => l._id === leadId);
    expect(inList.insurer).toMatchObject({ insurerName: insurer.name, caseNumber: "SAN-00001", claimNumber: "CL-88231" });

    const technician = await seedTechnician();
    const made = await convert(leadId, { assignedTechnician: String(technician._id) });
    expect(made.status).toBe(201);
    const job = await Job.findById(made.body.job._id || made.body.job.job_id).lean();
    expect(job.insurer).toMatchObject({ insurerName: insurer.name, caseNumber: "SAN-00001", covered: true, claimNumber: "CL-88231" });
    expect(String(job.insurer.opened_by)).toBe(login.id);
    // Arrival is measured from when the insurer asked, not from the convert.
    expect(new Date(job.insurer.requested_at).getTime()).toBe(new Date((await Lead.findById(leadId)).createdAt).getTime());
    expect(job.customer_note).toMatch(new RegExp(`^${insurer.name} covers this visit\\. Charge the customer only for parts\\.`));
    expect(job.customer_note).toMatch(/Basement parking/);
    expect(job.inspection_fee?.status === "due").toBe(false);

    // The case page follows the lead to its job.
    const followed = await request(adminApp).get(`/api/insurer/cases/${leadId}`).set(auth);
    expect(followed.body.case).toMatchObject({ kind: "job", id: String(job._id), status: "assigned", caseNumber: "SAN-00001" });
    expect(followed.body.case.opened_by_name).toBe("Aisha Example");
    expect(followed.body.usage).toMatchObject({ visits: 1, visitsLeft: 1 });

    // On the way: position and minutes to arrival, and nothing about who.
    await progress(job._id, { status: "en_route", accepted: 2, enRoute: 3 });
    await Technician.updateOne(
      { _id: technician._id },
      { $set: { currentLocation: { type: "Point", coordinates: [LNG + 0.05, LAT] }, lastLocationAt: new Date() } }
    );
    live = await request(adminApp).get("/api/insurer/cases/live").set(auth);
    expect(live.body.summary).toMatchObject({ open: 1, waiting: 0, on_the_way: 1 });
    const tracked = live.body.cases[0];
    expect(tracked.status).toBe("on_the_way");
    expect(tracked.technician.lat).toBeCloseTo(LAT, 4);
    expect(tracked.eta_minutes).toBeGreaterThanOrEqual(5);
    expect(tracked.eta_minutes).toBeLessThanOrEqual(12);
    expect(live.body.summary.nearest_eta_minutes).toBe(tracked.eta_minutes);
    const raw = JSON.stringify(live.body);
    expect(raw).not.toMatch(/Technician"|firstName|Test Technician|password|price|tech-.*@test\.local/);
    expect(raw).not.toContain(technician.phone);

    // A stale position is not shown.
    await Technician.updateOne({ _id: technician._id }, { $set: { lastLocationAt: new Date(Date.now() - 20 * 60000) } });
    live = await request(adminApp).get("/api/insurer/cases/live").set(auth);
    expect(live.body.cases[0].technician).toBeNull();
    expect(live.body.cases[0].eta_minutes).toBeNull();

    // Arrived 24 minutes after the request, then completed through the technician's app.
    await progress(job._id, { status: "in_progress", arrived: 24 });
    await Job.updateOne(
      { _id: job._id },
      { $set: { payment_status: "paid", customerSignatureUrl: "https://test.local/s.png", customerSignedAt: new Date(), started_at: new Date() } }
    );
    const done = await request(techApp)
      .post(`/api/jobs/${job._id}/complete`)
      .set(bearer(technicianToken(technician._id)))
      .send({ job_reference: "BOOK-1001" });
    expect(done.status).toBe(200);

    const closed = await request(adminApp).get(`/api/insurer/cases/${job._id}`).set(auth);
    expect(closed.body.case).toMatchObject({ status: "completed", open: false, arrival_minutes: 24, technician: null });
    live = await request(adminApp).get("/api/insurer/cases/live").set(auth);
    expect(live.body.summary.open).toBe(0);
    expect(live.body.summary.today_arrival_minutes).toBe(24);

    const all = await request(adminApp).get("/api/insurer/cases").set(auth).query({ q: "cl-88231" });
    expect(all.body.cases).toHaveLength(1);
    expect((await request(adminApp).get("/api/insurer/cases").set(auth).query({ status: "open" })).body.cases).toHaveLength(0);
    expect((await request(adminApp).get("/api/insurer/cases").set(auth).query({ status: "completed" })).body.cases).toHaveLength(1);
  });

  test("a place is needed, a phone is needed, and an unknown car cannot be sent", async () => {
    const insurer = await makeInsurer();
    const { auth } = await portalFor(insurer);
    await addCars(auth, [car("31 4827", { holderPhone: "" })]);

    const noPlace = await openCase(auth, "31 4827", { place: "", lat: undefined, lng: undefined });
    expect(noPlace.body.code).toBe("NO_PLACE");
    const noPhone = await openCase(auth, "31 4827", { driverPhone: "" });
    expect(noPhone.body.code).toBe("NO_PHONE");
    const noCar = await request(adminApp)
      .post("/api/insurer/cases")
      .set(auth)
      .send({ vehicle_id: "507f1f77bcf86cd799439099", jobType: "Towing", driverPhone: "50000142", place: "Somewhere" });
    expect(noCar.status).toBe(404);

    // Words alone are enough: dispatch finds the pin with the driver.
    const words = await openCase(auth, "31 4827", { lat: undefined, lng: undefined });
    expect(words.status).toBe(201);
    expect(words.body.case).toMatchObject({ place: "Al Waab Street, near gate 3", point: null });
  });

  test("a visit that is not covered is refused until the insurer says to send it anyway", async () => {
    const insurer = await makeInsurer({ coveredServices: ["Towing"] });
    const { auth } = await portalFor(insurer);
    await addCars(auth, [car("31 4827")]);

    const refused = await openCase(auth, "31 4827", { jobType: "Flat Tire" });
    expect(refused.status).toBe(409);
    expect(refused.body).toMatchObject({ code: "NOT_COVERED" });
    expect(refused.body.cover.reason).toBe("service_not_covered");

    const sent = await openCase(auth, "31 4827", { jobType: "Flat Tire", send_uncovered: true });
    expect(sent.status).toBe(201);
    expect(sent.body.case).toMatchObject({ covered: false, reason: "service_not_covered" });

    const made = await convert(sent.body.case.id, { jobType: "Flat Tire", price: 120 });
    expect(made.status).toBe(201);
    const job = await Job.findOne({ "insurer.insurer_id": insurer.id }).lean();
    // Still the insurer's case, but a paid one: no cover note, and no visit used.
    expect(job.insurer).toMatchObject({ covered: false, reason: "service_not_covered" });
    expect(job.customer_note || "").not.toMatch(/covers this visit/);
    expect((await cover(auth, "31 4827")).body.usage.visits).toBe(0);
  });
});

describe("Jobs dispatch makes for a covered plate", () => {
  test("the cover is applied by plate; dispatch can check it first and can set it aside", async () => {
    const insurer = await makeInsurer();
    const { auth } = await portalFor(insurer);
    await addCars(auth, [car("31 4827"), car("7 20561")]);

    const check = await request(adminApp)
      .get("/api/insurers/cover-check")
      .set(dispatcher())
      .query({ plate: "31-4827", jobType: "Battery Replacement" });
    expect(check.body).toMatchObject({ found: true, covered: true, open_case: null });
    expect(check.body.insurer.name).toBe(insurer.name);
    expect(check.body.note).toMatch(/covers this visit/);
    expect((await request(adminApp).get("/api/insurers/cover-check").set(dispatcher()).query({ plate: "00 0000" })).body.found).toBe(false);

    const covered = await dispatchJob({ licensePlate: "314827", insurer: { claimNumber: "CL-1" } });
    expect(covered.status).toBe(201);
    const job = await Job.findOne({ licensePlate: /314827|31 4827/ }).lean();
    expect(job.insurer).toMatchObject({ insurerName: insurer.name, covered: true, caseNumber: "SAN-00001", claimNumber: "CL-1" });
    expect(job.customer_note).toMatch(/covers this visit/);

    // The insurer sees a case it did not open itself.
    const list = await request(adminApp).get("/api/insurer/cases").set(auth);
    expect(list.body.cases).toHaveLength(1);
    expect(list.body.cases[0]).toMatchObject({ caseNumber: "SAN-00001", status: "received", opened_by: null });

    const aside = await dispatchJob({ licensePlate: "7 20561", insurer_cover: "none" });
    expect(aside.status).toBe(201);
    const paid = await Job.findOne({ licensePlate: /7 ?20561/ }).lean();
    expect(paid.insurer?.insurer_id || null).toBeNull();
    expect(paid.customer_note || "").not.toMatch(/covers this visit/);
    expect((await request(adminApp).get("/api/insurer/cases").set(auth)).body.total).toBe(1);

    const stranger = await dispatchJob({ licensePlate: "99 0000" });
    expect(stranger.status).toBe(201);
    expect((await request(adminApp).get("/api/insurer/cases").set(auth)).body.total).toBe(1);
  });

  test("every visit used, every tow used, and a cancelled case gives its visit back", async () => {
    const insurer = await makeInsurer({ visitLimit: 2, towLimit: 1 });
    const { auth } = await portalFor(insurer);
    await addCars(auth, [car("31 4827")]);

    const tow = await dispatchJob({ licensePlate: "31 4827", jobType: "Towing" });
    expect(tow.status).toBe(201);
    await Job.updateMany({}, { $set: { job_status: "completed", completed_at: new Date() } });

    const secondTow = await cover(auth, "31 4827", "Towing");
    expect(secondTow.body).toMatchObject({ covered: false, reason: "tow_limit_used" });
    expect((await cover(auth, "31 4827", "Flat Tire")).body.covered).toBe(true);

    const second = await dispatchJob({ licensePlate: "31 4827", jobType: "Flat Tire" });
    const secondJob = await Job.findById(second.body.job?._id || second.body._id || second.body.job_id).lean();
    expect(secondJob.insurer.covered).toBe(true);
    const used = await cover(auth, "31 4827", "Flat Tire");
    expect(used.body).toMatchObject({ covered: false, reason: "limit_used" });
    expect(used.body.usage).toMatchObject({ visits: 2, visitsLeft: 0 });

    // The car's list row says so.
    const cars = await request(adminApp).get("/api/insurer/cars").set(auth);
    expect(cars.body.cars[0]).toMatchObject({ visits: 2, tows: 1 });
    expect(cars.body.cars[0].status).toMatchObject({ key: "used" });
    expect(cars.body.summary).toMatchObject({ on_cover: 1, no_visits_left: 1 });

    // A third job is an ordinary paid job, not the insurer's.
    await Job.updateOne({ _id: secondJob._id }, { $set: { job_status: "completed" } });
    const third = await dispatchJob({ licensePlate: "31 4827", jobType: "Flat Tire" });
    expect(third.status).toBe(201);
    const thirdJob = await Job.findOne({}).sort({ createdAt: -1 }).lean();
    expect(thirdJob.insurer?.covered || false).toBe(false);
    expect(thirdJob.customer_note || "").not.toMatch(/covers this visit/);

    // Cancelling the second visit gives it back.
    await Job.updateOne({ _id: secondJob._id }, { $set: { job_status: "cancelled", cancelled_at: new Date() } });
    const after = await cover(auth, "31 4827", "Flat Tire");
    expect(after.body).toMatchObject({ covered: true });
    expect(after.body.usage).toMatchObject({ visits: 1, visitsLeft: 1 });
  });
});

describe("One insurer never sees another's", () => {
  test("cars, cover, cases and case pages are each insurer's own", async () => {
    const first = await makeInsurer();
    const second = await makeInsurer();
    const a = await portalFor(first);
    const b = await portalFor(second);
    await addCars(a.auth, [car("31 4827")]);
    await addCars(b.auth, [car("7 20561")]);

    expect((await cover(b.auth, "31 4827")).body.found).toBe(false);
    expect((await request(adminApp).get("/api/insurer/cars").set(b.auth)).body.cars.map((c) => c.plate)).toEqual(["7 20561"]);

    const opened = await openCase(a.auth, "31 4827");
    const made = await convert(opened.body.case.id);
    const jobId = made.body.job._id || made.body.job.job_id;

    expect((await request(adminApp).get("/api/insurer/cases").set(b.auth)).body.cases).toHaveLength(0);
    expect((await request(adminApp).get("/api/insurer/cases/live").set(b.auth)).body.cases).toHaveLength(0);
    expect((await request(adminApp).get(`/api/insurer/cases/${jobId}`).set(b.auth)).status).toBe(404);
    expect((await request(adminApp).get(`/api/insurer/cases/${opened.body.case.id}`).set(b.auth)).status).toBe(404);
    expect((await request(adminApp).get(`/api/insurer/cases/${jobId}`).set(a.auth)).status).toBe(200);

    // B cannot open a case on A's car, nor take A's car off cover.
    const aCar = (await request(adminApp).get("/api/insurer/cars").set(a.auth)).body.cars[0];
    const stolen = await request(adminApp)
      .post("/api/insurer/cases")
      .set(b.auth)
      .send({ vehicle_id: aCar.id, jobType: "Towing", driverPhone: "50000142", place: "Somewhere" });
    expect(stolen.status).toBe(404);
    expect((await request(adminApp).post(`/api/insurer/cars/${aCar.id}/cancel`).set(b.auth)).status).toBe(404);

    // Each has its own case numbers.
    await addCars(b.auth, [car("8 80808")]);
    const bCase = await openCase(b.auth, "8 80808");
    expect(bCase.body.case.caseNumber).toBe("SAN-00001");
  });
});

describe("Report and statement", () => {
  async function completedCase(auth, plate, { jobType = "Battery Replacement", arrived, accepted = 2, rating } = {}) {
    const opened = await openCase(auth, plate, { jobType });
    expect(opened.status).toBe(201);
    const made = await convert(opened.body.case.id, { jobType });
    expect(made.status).toBe(201);
    const jobId = made.body.job._id || made.body.job.job_id;
    await progress(jobId, { status: "completed", accepted, enRoute: accepted + 1, arrived, completed: arrived + 20 });
    if (rating) await Job.updateOne({ _id: jobId }, { $set: { rating } });
    return jobId;
  }

  test("arrival times, the target, the slowest case, and what the month costs", async () => {
    const insurer = await makeInsurer({ visitLimit: 4, towLimit: 2, feePerVisit: 85, feePerTow: 180, feePerCarPerYear: 10 });
    const { auth } = await portalFor(insurer);
    await addCars(auth, [
      car("10 0001"),
      car("10 0002"),
      car("10 0003"),
      car("10 0004"),
      car("10 0005"),
      // Three of the six cars started cover this month.
      car("10 0006", { coverStart: day(0) }),
    ]);
    await CoveredVehicle.updateMany({ plateKey: { $in: ["100001", "100002"] } }, { $set: { coverStart: new Date() } });

    await completedCase(auth, "10 0001", { arrived: 20, rating: 5 });
    await completedCase(auth, "10 0002", { arrived: 30, rating: 4 });
    await completedCase(auth, "10 0003", { arrived: 40 });
    const slow = await completedCase(auth, "10 0004", { jobType: "Towing", arrived: 82 });
    // One cancelled, one still open.
    const cancelled = await openCase(auth, "10 0005");
    const cancelledJob = await convert(cancelled.body.case.id);
    await Job.updateOne({ _id: cancelledJob.body.job._id || cancelledJob.body.job.job_id }, { $set: { job_status: "cancelled", cancelled_at: new Date() } });
    await openCase(auth, "10 0006");

    const report = await request(adminApp).get("/api/insurer/reports").set(auth);
    expect(report.status).toBe(200);
    expect(report.body).toMatchObject({
      target_minutes: 60,
      cases: 4,
      cancelled: 1,
      arrived: 4,
      arrival_minutes: 35,
      arrival_p90_minutes: 82,
      within_target: 3,
      within_target_percent: 75,
      accept_minutes: 2,
      rating: 4.5,
      ratings: 2,
    });
    expect(report.body.slowest).toMatchObject({ id: String(slow), arrival_minutes: 82 });
    expect(report.body.days).toHaveLength(1);
    expect(report.body.days[0]).toMatchObject({ cases: 4, arrival_minutes: 35 });
    expect(report.body.services).toEqual([
      { service: "Battery Replacement", cases: 3, arrival_minutes: 30 },
      { service: "Towing", cases: 1, arrival_minutes: 82 },
    ]);
    // Days before any case: an empty report, not an error.
    const empty = await request(adminApp).get("/api/insurer/reports").set(auth).query({ from: "2026-01-01", to: "2026-01-31" });
    expect(empty.body).toMatchObject({ cases: 0, arrival_minutes: null, within_target_percent: null });
    expect((await request(adminApp).get("/api/insurer/reports").set(auth).query({ from: "31/12/2026" })).status).toBe(400);

    const statement = await request(adminApp).get("/api/insurer/statement").set(auth);
    expect(statement.status).toBe(200);
    expect(statement.body.lines).toEqual([
      { key: "visits", item: "Covered visits", number: 3, rate: 85, amount: 255 },
      { key: "tows", item: "Covered tows", number: 1, rate: 180, amount: 180 },
      { key: "cars", item: "Cars starting cover this month", number: 3, rate: 10, amount: 30 },
    ]);
    expect(statement.body).toMatchObject({ total: 465, covered_cases: 4, not_covered: 0, cancelled: 1, open: true, currency: "QAR" });
    expect(statement.body.cases).toHaveLength(4);
    expect(statement.body.cases.find((c) => c.id === String(slow))).toMatchObject({ service: "Towing", amount: 180, arrival_minutes: 82 });
    // Nothing of what the customer paid or of our costs.
    expect(JSON.stringify(statement.body)).not.toMatch(/price|cost|technician/i);

    for (const path of ["/api/insurer/reports/export", "/api/insurer/statement/export", "/api/insurer/cars/export", "/api/insurer/cars/template"]) {
      const file = await request(adminApp).get(path).set(auth).buffer(true).parse((res, cb) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => cb(null, Buffer.concat(chunks)));
      });
      expect(file.status).toBe(200);
      expect(file.headers["content-disposition"]).toMatch(/\.xlsx"/);
      // An Excel file is a zip: it starts with "PK".
      expect(file.body.slice(0, 2).toString()).toBe("PK");
    }
  });

  test("a tow partner's driver completes a tow: what the partner is owed is recorded once", async () => {
    const insurer = await makeInsurer();
    const { auth } = await portalFor(insurer);
    await addCars(auth, [car("31 4827")]);
    const vendor = await Vendor.create({ name: "Example Towing", category: "other", isActive: true });
    const driver = await seedTechnician();

    const early = await request(adminApp)
      .put(`/api/insurers/tow-partners/drivers/${driver._id}`)
      .set(admin())
      .send({ vendor_id: String(vendor._id) });
    expect(early.status).toBe(400);

    const marked = await request(adminApp)
      .patch(`/api/insurers/tow-partners/vendors/${vendor._id}`)
      .set(admin())
      .send({ isTowPartner: true, towRate: 140 });
    expect(marked.body.vendor).toMatchObject({ isTowPartner: true, towRate: 140 });
    const linked = await request(adminApp)
      .put(`/api/insurers/tow-partners/drivers/${driver._id}`)
      .set(admin())
      .send({ vendor_id: String(vendor._id) });
    expect(linked.status).toBe(200);
    const partners = await request(adminApp).get("/api/insurers/tow-partners").set(admin());
    expect(partners.body.drivers).toHaveLength(1);

    const opened = await openCase(auth, "31 4827", { jobType: "Towing" });
    const made = await convert(opened.body.case.id, { jobType: "Towing", assignedTechnician: String(driver._id) });
    const jobId = made.body.job._id || made.body.job.job_id;
    await progress(jobId, { status: "in_progress", accepted: 2, enRoute: 3, arrived: 40 });
    await Job.updateOne(
      { _id: jobId },
      { $set: { payment_status: "paid", customerSignatureUrl: "https://test.local/s.png", customerSignedAt: new Date(), started_at: new Date() } }
    );
    const done = await request(techApp)
      .post(`/api/jobs/${jobId}/complete`)
      .set(bearer(technicianToken(driver._id)))
      .send({ job_reference: "TOW-BOOK-1" });
    expect(done.status).toBe(200);

    const owed = await VendorPurchase.find({ job_id: jobId }).lean();
    expect(owed).toHaveLength(1);
    expect(owed[0]).toMatchObject({ total_cost: 140, receipt_ref: `TOW-${jobId}` });
    // Asked again (a retry), it is not recorded twice.
    await require("../../clicks-shared/services/insurerCover").recordTowPartnerCost(await Job.findById(jobId).lean());
    expect(await VendorPurchase.countDocuments({ job_id: jobId })).toBe(1);

    // The insurer's statement prices the tow at its own rate, and shows nothing of the partner's.
    const statement = await request(adminApp).get("/api/insurer/statement").set(auth);
    expect(statement.body.lines[1]).toMatchObject({ key: "tows", number: 1, amount: 180 });
    expect(JSON.stringify(statement.body)).not.toMatch(/140|Example Towing/);
  });
});

describe("Inspection fee", () => {
  const envBefore = { ...process.env };
  afterEach(() => {
    for (const key of Object.keys(process.env)) if (!(key in envBefore)) delete process.env[key];
    Object.assign(process.env, envBefore);
  });

  test("a covered SOS job carries no fee; the same job without cover does", async () => {
    // The fee exists only where card payment for jobs is switched on.
    require("../helpers/skipcash").configureSkipcashEnv();
    process.env.SOS_INSPECTION_FEE_QAR = "100";
    const fee = require("../../clicks-shared/services/inspectionFee");
    const ids = { sosRequestId: "507f1f77bcf86cd799439031", customerId: "507f1f77bcf86cd799439032" };

    const plain = await fee.decideForNewJob(ids);
    expect(plain.fee).toMatchObject({ status: "due", amount: 100 });

    const covered = await fee.decideForNewJob({ ...ids, insurerName: "Demo Insurance" });
    expect(covered).toMatchObject({ hold: false, onSite: false });
    expect(covered.fee).toMatchObject({
      status: "waived",
      amount: 0,
      collect_on_site: false,
      waived_reason: "Covered by Demo Insurance",
    });
  });
});
