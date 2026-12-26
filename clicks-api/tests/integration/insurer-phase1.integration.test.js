/**
 * The insurance and dealer portal's Phase 1 features (22 Dec 2026):
 *
 *  I1 One tow to the right place: an insurer's garages (brand workshops,
 *     approved garages, a salvage yard) and its tow rules, read in order by
 *     car age, brand, plan and job type; the garage picked when the case
 *     opens; dispatch's own choice; no guess without a place; the insurer or
 *     the office moving the car with a reason, never once it is received.
 *  I2 Who is covered for what: plans for insurers (Silver, Gold) named in
 *     the upload, checked for the whole cover period; a waiting period at
 *     the account or the plan; the upload history with its rejected rows.
 *  I7 The driver's 0 to 10 score, for Sanad only: a low one rings the office
 *     bell, no insurer sees any, and each quarter has totals to hand over.
 *  D1 From breakdown to a paid repair: the driver picks the branch on the
 *     tracking link; the service team hears the car is coming when the
 *     technician reaches it; the repair order on the towed car; the monthly
 *     Won back report, by centre and scoped to After-sales' own centre.
 *
 * Every person, plate, VIN, company and place here is made up.
 */
const request = require("supertest");

const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const { adminToken, technicianToken, bearer } = require("../helpers/tokens");
const { seedAdmin, seedSource, seedTechnician } = require("../helpers/seed");
const models = require("../../clicks-shared/models");
const registry = require("../../clicks-shared/services/countryRegistry");
const alerts = require("../../clicks-shared/services/insurerAlerts");
const towRules = require("../../clicks-shared/services/towRules");

const { Job, CoveredVehicle, CoverPlan, CoverUpload, DealerBranch, Insurer, InsurerUser, InsurerAlert, InsurerAuditLog, InsurerTrackLink } = models;

const PASSWORD = "phase1-pass-12";
const DISPATCHER_ID = "507f1f77bcf86cd799439022";
// The breakdown: Al Waab, Doha.
const LAT = 25.2854;
const LNG = 51.531;
const VIN_A = "JTMHV05J604123456";

let adminApp;
let techApp;
let seq = 0;

const admin = () => bearer(adminToken("Super Admin"));
const dispatcher = () => bearer(adminToken("Job Dispatcher", DISPATCHER_ID));
const day = (offset) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
const ago = (minutes) => new Date(Date.now() - minutes * 60000);
const thisYear = new Date().getUTCFullYear();

async function makeAccount(kind = "insurer", body = {}) {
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

async function loginFor(account, { role = "owner", branch_id = null, name = "Aisha Example" } = {}) {
  seq += 1;
  const email = `staff-${seq}@phase1.test`;
  const made = await request(adminApp)
    .post(`/api/insurers/${account.id}/users`)
    .set(admin())
    .send({ name, email, password: PASSWORD, role: "owner" });
  expect(made.status).toBe(201);
  await InsurerUser.updateOne({ email }, { $set: { role, branch_id } });
  const res = await request(adminApp).post("/api/insurer/auth/login").send({ email, password: PASSWORD });
  expect(res.status).toBe(200);
  return { auth: bearer(res.body.accessToken), id: made.body.user.id, name };
}

const car = (plate, extra = {}) => ({
  plate,
  policyNumber: `MP-${plate.replace(/\D/g, "")}`,
  holderName: "Khalid Example",
  holderPhone: "+974 5000 0142",
  make: "Toyota",
  model: "Land Cruiser",
  year: thisYear - 1,
  coverStart: day(-30),
  coverEnd: day(335),
  ...extra,
});

const importCars = (auth, rows, extra = {}) => request(adminApp).post("/api/insurer/cars/import").set(auth).send({ rows, ...extra });
const coverOf = (auth, q, jobType) => request(adminApp).get("/api/insurer/cover").set(auth).query({ q, ...(jobType ? { jobType } : {}) });

async function dispatchJob(body = {}, as = dispatcher()) {
  const source = await seedSource("Phone");
  const res = await request(adminApp)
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
  expect(res.status).toBe(201);
  const id = res.body.job?._id || res.body._id || res.body.job_id || res.body.job?.job_id;
  return Job.findById(id).lean();
}

const addGarage = (auth, body) => request(adminApp).post("/api/insurer/garages").set(auth).send(body);
const saveRules = (auth, rules) => request(adminApp).put("/api/insurer/tow-rules").set(auth).send({ rules });

/** An insurer with three kinds of garage around Doha and a Gold plan. */
async function insurerWithGarages() {
  const insurer = await makeAccount("insurer");
  const owner = await loginFor(insurer);
  const gold = await CoverPlan.create({
    insurer_id: insurer.id,
    countryCode: "QA",
    name: "Gold",
    months: 12,
    coveredServices: ["Towing", "Accident", "Battery Replacement", "Flat Tire"],
    visitLimit: 2,
    towLimit: 2,
  });
  const g = async (body) => (await addGarage(owner.auth, body)).body.garage;
  // Near the breakdown: a Toyota brand workshop and a Lexus-only one; approved garages near and far; a salvage yard.
  const agencyToyota = await g({ kind: "agency", name: "Toyota agency, Al Sadd", brands: ["Toyota"], lat: 25.28, lng: 51.5, address: "Al Sadd" });
  const agencyLexus = await g({ kind: "agency", name: "Lexus agency", brands: ["Lexus"], lat: 25.29, lng: 51.535 });
  const approvedNear = await g({ kind: "approved", name: "Al Rayyan garage", lat: 25.27, lng: 51.49 });
  const approvedFar = await g({ kind: "approved", name: "Industrial Area garage", lat: 25.18, lng: 51.4 });
  const salvage = await g({ kind: "salvage", name: "Mesaieed salvage yard", lat: 24.99, lng: 51.55 });
  return { insurer, owner, gold, agencyToyota, agencyLexus, approvedNear, approvedFar, salvage };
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

// ---------------------------------------------------------------------------
// I1 One tow to the right place
// ---------------------------------------------------------------------------

describe("I1 Garages and tow rules", () => {
  test("the owner keeps garages and rules; the claims team reads them; a dealership has none; bad rules are refused", async () => {
    const { insurer, owner, gold, agencyToyota } = await insurerWithGarages();
    const staff = await loginFor(insurer, { role: "staff" });

    expect((await addGarage(staff.auth, { kind: "approved", name: "X" })).status).toBe(403);
    expect((await addGarage(owner.auth, { kind: "workshop", name: "X" })).status).toBe(400);
    expect((await addGarage(owner.auth, { kind: "approved", name: "" })).status).toBe(400);
    expect((await addGarage(owner.auth, { kind: "approved", name: "Half a pin", lat: 25.2 })).status).toBe(400);

    const list = await request(adminApp).get("/api/insurer/garages").set(staff.auth);
    expect(list.status).toBe(200);
    expect(list.body.garages).toHaveLength(5);
    expect(list.body.garages[0]).toMatchObject({ kind: "agency", kind_text: "Brand workshop", towed_30_days: 0 });
    expect(list.body.plans).toEqual([{ id: String(gold._id), name: "Gold", isActive: true }]);
    expect(list.body.kinds.map((k) => k.key)).toEqual(["agency", "approved", "salvage"]);
    expect(list.body.can_manage).toBe(false);
    expect((await request(adminApp).get("/api/insurer/garages").set(owner.auth)).body.can_manage).toBe(true);

    const rules = [
      { name: "Young Toyotas to the agency", maxCarAge: 3, brands: ["Toyota"], sendTo: "agency" },
      { name: "Write-offs to salvage", jobTypes: ["Accident"], sendTo: "salvage" },
    ];
    expect((await saveRules(staff.auth, rules)).status).toBe(403);
    expect((await saveRules(owner.auth, [{ name: "", sendTo: "agency" }])).status).toBe(400);
    expect((await saveRules(owner.auth, [{ name: "Nowhere", sendTo: "yard" }])).status).toBe(400);
    expect((await saveRules(owner.auth, [{ name: "Bad age", minCarAge: 5, maxCarAge: 2, sendTo: "agency" }])).status).toBe(400);
    expect((await saveRules(owner.auth, [{ name: "Bad type", jobTypes: ["Flying"], sendTo: "agency" }])).status).toBe(400);
    const other = await CoverPlan.create({ insurer_id: new (require("mongoose").Types.ObjectId)(), countryCode: "QA", name: "Not mine", months: 12 });
    expect((await saveRules(owner.auth, [{ name: "Bad plan", plan_ids: [String(other._id)], sendTo: "agency" }])).status).toBe(400);
    expect((await saveRules(owner.auth, Array.from({ length: 31 }, (_, i) => ({ name: `R${i}`, sendTo: "approved" })))).status).toBe(400);

    const saved = await saveRules(owner.auth, rules);
    expect(saved.status).toBe(200);
    expect(saved.body.rules.map((r) => [r.name, r.sendTo_text])).toEqual([
      ["Young Toyotas to the agency", "Brand workshop"],
      ["Write-offs to salvage", "Salvage yard"],
    ]);

    // A garage switched off is no longer offered; the change is in the history.
    const off = await request(adminApp).patch(`/api/insurer/garages/${agencyToyota.id}`).set(owner.auth).send({ isActive: false });
    expect(off.body.garage.isActive).toBe(false);
    const history = await InsurerAuditLog.find({ insurer_id: insurer.id, group: "garages" }).lean();
    expect(history.map((h) => h.action).sort()).toEqual(["garages.added", "garages.added", "garages.added", "garages.added", "garages.added", "garages.changed", "garages.rules_saved"]);

    // A dealership keeps branches, not garages.
    const dealer = await makeAccount("dealer");
    const head = await loginFor(dealer);
    expect((await request(adminApp).get("/api/insurer/garages").set(head.auth)).status).toBe(404);
    expect((await addGarage(head.auth, { kind: "approved", name: "X" })).status).toBe(404);
  });

  test("the rules pick the garage when the case opens: age, brand, plan and job type; the nearest approved when none fits", async () => {
    const { insurer, owner, gold, agencyToyota, approvedNear, salvage } = await insurerWithGarages();
    await saveRules(owner.auth, [
      { name: "Gold Toyotas under 3 to the agency", maxCarAge: 3, brands: ["Toyota"], plan_ids: [String(gold._id)], sendTo: "agency" },
      { name: "Accidents to salvage", jobTypes: ["Accident"], sendTo: "salvage" },
    ]);
    const added = await importCars(owner.auth, [
      car("31 4827", { plan: "Gold" }),
      car("55 1001", { plan: "Gold", year: thisYear - 8 }), // too old for the agency rule
      car("55 1002", { plan: "Gold", make: "Nissan" }), // not a Toyota
      car("55 1003"), // on no plan
      car("55 1004", { plan: "Gold", year: "" }), // year unknown: an age rule cannot fit
    ]);
    expect(added.status).toBe(200);
    expect(added.body.added).toBe(5);

    // The office's cover check says where the car would go, and lists every garage, nearest first.
    const check = await request(adminApp)
      .get("/api/insurers/cover-check")
      .set(dispatcher())
      .query({ plate: "31 4827", jobType: "Towing", lat: LAT, lng: LNG });
    expect(check.status).toBe(200);
    expect(check.body.tow_applies).toBe(true);
    expect(check.body.tow_destination).toMatchObject({ id: agencyToyota.id, chosen_by: "rule", rule: { name: "Gold Toyotas under 3 to the agency" } });
    // Nearest first; the Lexus workshop does not take a Toyota, so it is not offered.
    expect(check.body.tow_choices.map((c) => c.name)).toEqual([
      "Toyota agency, Al Sadd",
      "Al Rayyan garage",
      "Industrial Area garage",
      "Mesaieed salvage yard",
    ]);
    expect(check.body.plan).toMatchObject({ name: "Gold" });

    const young = await dispatchJob({ licensePlate: "31 4827", jobType: "Towing" });
    expect(young.insurer.towDestination).toMatchObject({ name: "Toyota agency, Al Sadd", kind: "agency", chosen_by: "rule", rule: { name: "Gold Toyotas under 3 to the agency" } });
    expect(String(young.insurer.towDestination.branch_id)).toBe(agencyToyota.id);
    expect(young.insurer.towDestination.distance_km).toBeGreaterThan(0);

    const old = await dispatchJob({ licensePlate: "55 1001", jobType: "Towing" });
    expect(old.insurer.towDestination).toMatchObject({ name: "Al Rayyan garage", kind: "approved", chosen_by: "nearest" });
    const nissan = await dispatchJob({ licensePlate: "55 1002", jobType: "Towing" });
    expect(nissan.insurer.towDestination.name).toBe("Al Rayyan garage");
    const noPlan = await dispatchJob({ licensePlate: "55 1003", jobType: "Towing" });
    expect(noPlan.insurer.towDestination.name).toBe("Al Rayyan garage");
    const noYear = await dispatchJob({ licensePlate: "55 1004", jobType: "Towing" });
    expect(noYear.insurer.towDestination.name).toBe("Al Rayyan garage");

    // An accident goes to the salvage yard, young Toyota or not: the accident rule is below the agency rule, so the agency wins for it...
    const crashYoung = await dispatchJob({ licensePlate: "31 4827", jobType: "Accident" });
    expect(crashYoung.insurer.towDestination.name).toBe("Toyota agency, Al Sadd");
    // ...and the old car's accident reaches the salvage rule.
    const crashOld = await dispatchJob({ licensePlate: "55 1001", jobType: "Accident" });
    expect(crashOld.insurer.towDestination).toMatchObject({ name: "Mesaieed salvage yard", kind: "salvage", rule: { name: "Accidents to salvage" } });
    expect(String(crashOld.insurer.towDestination.branch_id)).toBe(salvage.id);

    // A battery call has no destination; the case page and the garage list show the tows.
    const battery = await dispatchJob({ licensePlate: "55 1003", jobType: "Battery Replacement" });
    expect(battery.insurer.towDestination).toBeUndefined();
    const page = await request(adminApp).get(`/api/insurer/cases/${young._id}`).set(owner.auth);
    expect(page.body.case.destination).toMatchObject({ name: "Toyota agency, Al Sadd", kind_text: "Brand workshop", chosen_by: "rule", rule: { name: "Gold Toyotas under 3 to the agency" }, changes: [] });
    expect(page.body.case.tow_destination).toMatchObject({ name: "Toyota agency, Al Sadd" });
    const garages = await request(adminApp).get("/api/insurer/garages").set(owner.auth);
    expect(garages.body.garages.find((g) => g.id === approvedNear.id).towed_30_days).toBe(4);
    expect(garages.body.garages.find((g) => g.id === agencyToyota.id).towed_30_days).toBe(2);
    expect(await Job.countDocuments({ "insurer.insurer_id": insurer.id })).toBe(8);
  });

  test("a rule that fits but has no garage for the brand falls back; an inactive garage is skipped; without a place nothing is guessed", async () => {
    const { insurer, owner, agencyToyota, agencyLexus, approvedNear, approvedFar } = await insurerWithGarages();
    await saveRules(owner.auth, [{ name: "Every car to the agency", sendTo: "agency" }]);
    await importCars(owner.auth, [car("31 4827"), car("66 2001", { make: "Kia" })]);

    // No agency serves Kia: the nearest approved garage.
    const kia = await dispatchJob({ licensePlate: "66 2001", jobType: "Towing" });
    expect(kia.insurer.towDestination).toMatchObject({ name: "Al Rayyan garage", chosen_by: "nearest" });

    // The Toyota agency is closed: the Lexus one does not serve Toyota, so the approved garage again.
    await request(adminApp).patch(`/api/insurer/garages/${agencyToyota.id}`).set(owner.auth).send({ isActive: false });
    const toyota = await dispatchJob({ licensePlate: "31 4827", jobType: "Towing" });
    expect(toyota.insurer.towDestination.name).toBe("Al Rayyan garage");

    // Without a place for the car and two approved garages, no guess: dispatch chooses.
    // (The office's own job form always resolves a place, so the rule is read directly here.)
    await request(adminApp).patch(`/api/insurer/garages/${agencyLexus.id}`).set(owner.auth).send({ isActive: false });
    const insurerDoc = await Insurer.findById(insurer.id).lean();
    const vehicle = { vehicleMake: "Toyota", vehicleYear: thisYear - 1 };
    expect(await towRules.pickDestination({ insurer: insurerDoc, vehicle, planId: null, jobType: "Towing", point: null })).toBeNull();
    // With one approved garage left, it is the choice even without a place.
    await request(adminApp).patch(`/api/insurer/garages/${approvedFar.id}`).set(owner.auth).send({ isActive: false });
    const single = await towRules.pickDestination({ insurer: insurerDoc, vehicle, planId: null, jobType: "Towing", point: null });
    expect(String(single.garage.id)).toBe(approvedNear.id);
    expect(single.chosen_by).toBe("nearest");
  });

  test("a case the insurer opens on the portal gets its garage when the office sends the technician", async () => {
    const { insurer, owner, salvage } = await insurerWithGarages();
    await saveRules(owner.auth, [{ name: "Accidents to salvage", jobTypes: ["Accident"], sendTo: "salvage" }]);
    await importCars(owner.auth, [car("31 4827", { plan: "Gold" })]); // Gold covers accidents
    const found = await coverOf(owner.auth, "31 4827", "Accident");
    expect(found.body.covered).toBe(true);
    const opened = await request(adminApp)
      .post("/api/insurer/cases")
      .set(owner.auth)
      .send({ vehicle_id: found.body.vehicle.id, jobType: "Accident", lat: LAT, lng: LNG, what_happened: "Hit from behind" });
    expect(opened.status).toBe(201);
    const converted = await request(adminApp)
      .post(`/api/leads/${opened.body.case.id}/convert`)
      .set(dispatcher())
      .send({ location: `${LAT}, ${LNG}`, dateTime: new Date().toISOString(), jobType: "Accident", price: 0, issue: "Hit from behind" });
    expect(converted.status).toBe(201);
    const job = await Job.findById(converted.body.job._id).lean();
    expect(String(job.insurer.insurer_id)).toBe(insurer.id);
    expect(job.insurer.towDestination).toMatchObject({ name: "Mesaieed salvage yard", chosen_by: "rule", rule: { name: "Accidents to salvage" } });
    expect(String(job.insurer.towDestination.branch_id)).toBe(salvage.id);
  });

  test("dispatch's own choice wins; the insurer or the office moves the car with a reason, shown on the case; never once received", async () => {
    const { insurer, owner, approvedFar, approvedNear, salvage } = await insurerWithGarages();
    const staff = await loginFor(insurer, { role: "staff", name: "Noor Claims" });
    const viewer = await loginFor(insurer, { role: "viewer" });
    await importCars(owner.auth, [car("31 4827")]);

    const chosen = await dispatchJob({ licensePlate: "31 4827", jobType: "Towing", insurer: { tow_destination_branch_id: approvedFar.id } });
    expect(chosen.insurer.towDestination).toMatchObject({ name: "Industrial Area garage", chosen_by: "office" });

    const places = await request(adminApp).get(`/api/insurer/cases/${chosen._id}/destinations`).set(viewer.auth);
    expect(places.status).toBe(200);
    expect(places.body.current.name).toBe("Industrial Area garage");
    expect(places.body.places).toHaveLength(5);

    const move = (auth, body) => request(adminApp).post(`/api/insurer/cases/${chosen._id}/destination`).set(auth).send(body);
    expect((await move(viewer.auth, { branch_id: approvedNear.id, reason: "Closer" })).status).toBe(403);
    expect((await move(staff.auth, { branch_id: approvedNear.id })).status).toBe(400); // a reason is needed
    expect((await move(staff.auth, { branch_id: approvedFar.id, reason: "Same" })).status).toBe(409);
    expect((await move(staff.auth, { branch_id: "507f1f77bcf86cd799439011", reason: "Nowhere" })).status).toBe(400);
    const moved = await move(staff.auth, { branch_id: approvedNear.id, reason: "The owner asked for Al Rayyan" });
    expect(moved.status).toBe(200);
    expect(moved.body.destination).toMatchObject({
      name: "Al Rayyan garage",
      chosen_by: "insurer",
      rule: null,
      changes: [{ from: "Industrial Area garage", to: "Al Rayyan garage", reason: "The owner asked for Al Rayyan", by: "insurer" }],
    });

    // Sanad's office moves it again; the insurer sees both changes.
    const office = await request(adminApp)
      .post(`/api/insurers/jobs/${chosen._id}/destination`)
      .set(dispatcher())
      .send({ branch_id: salvage.id, reason: "Car is a write-off" });
    expect(office.status).toBe(200);
    expect((await request(adminApp).post(`/api/insurers/jobs/${chosen._id}/destination`).set(dispatcher()).send({ branch_id: approvedNear.id })).status).toBe(400);
    const officePlaces = await request(adminApp).get(`/api/insurers/jobs/${chosen._id}/destinations`).set(dispatcher());
    expect(officePlaces.body.current.name).toBe("Mesaieed salvage yard");
    const page = await request(adminApp).get(`/api/insurer/cases/${chosen._id}`).set(owner.auth);
    expect(page.body.case.destination.changes.map((c) => [c.to, c.by])).toEqual([
      ["Al Rayyan garage", "insurer"],
      ["Mesaieed salvage yard", "office"],
    ]);
    const history = await InsurerAuditLog.find({ insurer_id: insurer.id, action: "cases.destination_changed" }).lean();
    expect(history).toHaveLength(2);
    expect(history.map((h) => h.actor.kind).sort()).toEqual(["insurer_user", "sanad_staff"].sort());

    // Received at the garage: the car does not move again. Cancelled: neither.
    await Job.updateOne({ _id: chosen._id }, { $set: { "insurer.towDestination.received_at": new Date() } });
    expect((await move(staff.auth, { branch_id: approvedNear.id, reason: "Too late" })).status).toBe(409);
    const cancelled = await dispatchJob({ licensePlate: "31 4827", jobType: "Towing" });
    await Job.updateOne({ _id: cancelled._id }, { $set: { job_status: "cancelled" } });
    expect((await request(adminApp).post(`/api/insurer/cases/${cancelled._id}/destination`).set(staff.auth).send({ branch_id: approvedFar.id, reason: "x" })).status).toBe(409);
  });
});

// ---------------------------------------------------------------------------
// I2 Who is covered for what
// ---------------------------------------------------------------------------

describe("I2 Plans, waiting period and upload history", () => {
  test("Sanad sets an insurer's plans; a car named on one is checked against it for its whole cover; an unknown plan is rejected", async () => {
    const insurer = await makeAccount("insurer", { visitLimit: 4, towLimit: 2 });
    const owner = await loginFor(insurer);
    const base = `/api/insurers/${insurer.id}/plans`;
    const silver = await request(adminApp)
      .post(base)
      .set(admin())
      .send({ name: "Silver", months: 12, coveredServices: ["Battery Replacement", "Flat Tire"], visitLimit: 1, towLimit: 0 });
    expect(silver.status).toBe(201);
    expect(silver.body.plan.waitingDays).toBeNull();
    const gold = await request(adminApp)
      .post(base)
      .set(admin())
      .send({ name: "Gold", months: 12, coveredServices: ["Towing", "Battery Replacement", "Flat Tire"], visitLimit: 6, towLimit: 3, waitingDays: 0 });
    expect(gold.status).toBe(201);
    expect((await request(adminApp).get(base).set(admin())).body.plans.map((p) => p.name)).toEqual(["Gold", "Silver"]);
    // The portal reads them too.
    expect((await request(adminApp).get("/api/insurer/plans").set(owner.auth)).body.plans.map((p) => p.name)).toEqual(["Gold", "Silver"]);

    const upload = await importCars(owner.auth, [car("31 4827", { plan: "silver" }), car("31 4828", { plan: "Gold" }), car("31 4829"), car("31 4830", { plan: "Diamond" })], {
      fileName: "cars-monday.xlsx",
    });
    expect(upload.status).toBe(200);
    expect(upload.body).toMatchObject({ added: 3, updated: 0 });
    expect(upload.body.rejected).toEqual([{ row: 4, plate: "31 4830", reason: 'No plan is named "Diamond"' }]);

    // Silver: one visit, no tow. The account's own terms say 4 and 2.
    const silverTow = await coverOf(owner.auth, "31 4827", "Towing");
    expect(silverTow.body).toMatchObject({ covered: false, reason: "service_not_covered", plan: { name: "Silver" }, usage: { visitLimit: 1, towLimit: 0 } });
    expect((await coverOf(owner.auth, "31 4827", "Flat Tire")).body.covered).toBe(true);
    await dispatchJob({ licensePlate: "31 4827", jobType: "Flat Tire" });
    const silverUsed = await coverOf(owner.auth, "31 4827", "Flat Tire");
    expect(silverUsed.body).toMatchObject({ covered: false, reason: "limit_used", usage: { visits: 1, visitsLeft: 0 } });
    // Gold: six visits; the car with no plan keeps the account's four.
    expect((await coverOf(owner.auth, "31 4828", "Towing")).body).toMatchObject({ covered: true, usage: { visitLimit: 6, towLimit: 3 } });
    expect((await coverOf(owner.auth, "31 4829", "Towing")).body).toMatchObject({ covered: true, usage: { visitLimit: 4, towLimit: 2 } });
    expect((await coverOf(owner.auth, "31 4829")).body.plan).toBeUndefined();

    // The car list names the plan and counts its limit; a later upload without a plan column keeps it.
    const list = await request(adminApp).get("/api/insurer/cars").set(owner.auth).query({ q: "31 4827" });
    expect(list.body.cars[0]).toMatchObject({ plan: { name: "Silver" }, visitLimit: 1, status: { key: "used" } });
    await importCars(owner.auth, [car("31 4827")]);
    expect((await request(adminApp).get("/api/insurer/cars").set(owner.auth).query({ q: "31 4827" })).body.cars[0].plan.name).toBe("Silver");

    // The upload history, newest first, with the rejected rows.
    const uploads = await request(adminApp).get("/api/insurer/cars/uploads").set(owner.auth);
    expect(uploads.status).toBe(200);
    expect(uploads.body.uploads).toHaveLength(2);
    expect(uploads.body.uploads[1]).toMatchObject({ via: "portal", by: "Aisha Example", fileName: "cars-monday.xlsx", rows: 4, added: 3, updated: 0, rejected: 1 });
    expect(uploads.body.uploads[1].rejectedRows[0].reason).toMatch(/Diamond/);
    // Sanad's own upload for the insurer is in the history too; a single car typed in is not.
    await request(adminApp).post(`/api/insurers/${insurer.id}/cars/import`).set(admin()).send({ rows: [car("31 4831")] });
    await request(adminApp).post("/api/insurer/cars").set(owner.auth).send(car("31 4832"));
    const again = await request(adminApp).get("/api/insurer/cars/uploads").set(owner.auth);
    expect(again.body.uploads).toHaveLength(3);
    expect(again.body.uploads[0]).toMatchObject({ via: "office", added: 1 });
    expect(await CoverUpload.countDocuments()).toBe(3);
    // A car typed in with a bad plan is refused with the reason.
    expect((await request(adminApp).post("/api/insurer/cars").set(owner.auth).send(car("31 4833", { plan: "Bronze" }))).status).toBe(400);
  });

  test("a waiting period leaves the first days uncovered: the account's, or the plan's own; the insurer is told", async () => {
    const insurer = await makeAccount("insurer", { waitingDays: 7 });
    expect((await request(adminApp).get(`/api/insurers/${insurer.id}`).set(admin())).body.insurer.waitingDays).toBe(7);
    expect((await request(adminApp).patch(`/api/insurers/${insurer.id}`).set(admin()).send({ waitingDays: 400 })).status).toBe(400);
    const owner = await loginFor(insurer);
    await request(adminApp).post(`/api/insurers/${insurer.id}/plans`).set(admin()).send({ name: "Instant", months: 12, coveredServices: ["Towing", "Battery Replacement"], waitingDays: 0 });
    await request(adminApp).post(`/api/insurers/${insurer.id}/plans`).set(admin()).send({ name: "Patient", months: 12, coveredServices: ["Towing", "Battery Replacement"], waitingDays: 14 });

    await importCars(owner.auth, [
      car("31 4827", { coverStart: day(-2) }), // bought two days ago: waiting
      car("31 4828", { coverStart: day(-10) }), // past the account's 7 days
      car("31 4829", { coverStart: day(-2), plan: "Instant" }), // the plan has no wait
      car("31 4830", { coverStart: day(-10), plan: "Patient" }), // the plan's 14 days are not over
    ]);
    const waiting = await coverOf(owner.auth, "31 4827", "Battery Replacement");
    expect(waiting.body).toMatchObject({ found: true, active: true, covered: false, reason: "waiting_period", waiting: { days: 7, passed: false } });
    expect(waiting.body.reason_text).toMatch(/waiting period/);
    expect((await coverOf(owner.auth, "31 4828", "Battery Replacement")).body).toMatchObject({ covered: true, waiting: { days: 7, passed: true } });
    expect((await coverOf(owner.auth, "31 4829", "Battery Replacement")).body.covered).toBe(true);
    expect((await coverOf(owner.auth, "31 4829")).body.waiting).toBeUndefined();
    expect((await coverOf(owner.auth, "31 4830", "Battery Replacement")).body).toMatchObject({ covered: false, reason: "waiting_period", waiting: { days: 14 } });

    // The insurer's own staff cannot open a covered case for it; the office's job stays the insurer's case, not covered, and the insurer hears.
    const refused = await request(adminApp)
      .post("/api/insurer/cases")
      .set(owner.auth)
      .send({ vehicle_id: waiting.body.vehicle.id, jobType: "Battery Replacement", lat: LAT, lng: LNG });
    expect(refused.status).toBe(409);
    expect(refused.body.code).toBe("NOT_COVERED");
    const job = await dispatchJob({ licensePlate: "31 4827" });
    expect(job.insurer).toMatchObject({ covered: false, reason: "waiting_period" });
    const told = await InsurerAlert.findOne({ insurer_id: insurer.id, event: "not_covered" }).lean();
    expect(told.body).toMatch(/waiting period/);
    const page = await request(adminApp).get(`/api/insurer/cases/${job._id}`).set(owner.auth);
    expect(page.body.waiting).toMatchObject({ days: 7, passed: false });
    expect(page.body.plan).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// I7 The driver's score
// ---------------------------------------------------------------------------

describe("I7 The 0 to 10 question", () => {
  async function finishedCase() {
    const insurer = await makeAccount("insurer");
    const owner = await loginFor(insurer);
    const plate = `77 ${String(1000 + seq)}`;
    await importCars(owner.auth, [car(plate)]);
    const job = await dispatchJob({ licensePlate: plate, jobType: "Flat Tire" });
    await Job.updateOne({ _id: job._id }, { $set: { job_status: "completed", completed_at: new Date(), arrived_at: ago(20) } });
    const link = await request(adminApp).post(`/api/insurer/cases/${job._id}/track-link`).set(owner.auth);
    expect(link.status).toBe(201);
    const token = (String(link.body.link).match(/\/t\/([A-Za-z0-9_-]{22})/) || [])[1];
    return { insurer, owner, job, token };
  }
  const rate = (token, body) => request(adminApp).post(`/api/track/${token}/rating`).send(body);

  test("a score from 0 to 10 is kept and turned into stars for the job; a low score tells Sanad's office, never the insurer", async () => {
    const { insurer, owner, job, token } = await finishedCase();
    expect((await request(adminApp).get(`/api/track/${token}`)).body.rating).toEqual({ given: false, scale: "0-10" });
    expect((await rate(token, { score: 11 })).status).toBe(400);
    expect((await rate(token, { score: -1 })).status).toBe(400);
    expect((await rate(token, { score: 2.5 })).status).toBe(400);
    expect((await rate(token, {})).status).toBe(400);

    const low = await rate(token, { score: 3, comment: "Waited an hour in the sun" });
    expect(low.status).toBe(201);
    const link = await InsurerTrackLink.findOne({ job_id: job._id }).lean();
    expect(link.rating).toMatchObject({ score: 3, stars: 2, comment: "Waited an hour in the sun" });
    expect((await Job.findById(job._id).lean()).rating).toBe(2);
    expect((await rate(token, { score: 9 })).status).toBe(409);

    // The office bell, once, with what the driver wrote.
    const bell = await models.Notification.find({ type: "job.unhappy_driver", "data.job_id": String(job._id) }).lean();
    expect(bell).toHaveLength(1);
    expect(bell[0]).toMatchObject({ audience: "admin", countryCode: "QA", title: `Unhappy driver: ${job.insurer.caseNumber}` });
    expect(bell[0].body).toMatch(/^3 out of 10 .* They wrote: "Waited an hour in the sun" Call them today\.$/);

    // The insurer gets nothing: no alert, no setting for one, no score on the case, the list or the reports.
    expect(await InsurerAlert.countDocuments({ insurer_id: insurer.id, event: /unhappy/ })).toBe(0);
    const month = new Date(Date.now() + 3 * 3600000).toISOString().slice(0, 7);
    for (const path of ["alerts/settings", "alerts", "cases", `cases/${job._id}`, "reports", "reports/monthly", `reports/monthly/${month}`]) {
      const res = await request(adminApp).get(`/api/insurer/${path}`).set(owner.auth);
      expect([path, res.status]).toEqual([path, 200]);
      expect(JSON.stringify(res.body)).not.toMatch(/rating|"score"|unhappy|Waited an hour/i);
    }
    // Nor can its login ask for them.
    expect((await request(adminApp).get(`/api/insurers/${insurer.id}/driver-scores`).set(owner.auth)).status).toBeGreaterThanOrEqual(401);
  });

  test("a happy score rings no bell; 0 becomes one star and 10 five; the old 1 to 5 stars still work", async () => {
    const a = await finishedCase();
    expect((await rate(a.token, { score: 9 })).status).toBe(201);
    expect((await InsurerTrackLink.findOne({ job_id: a.job._id }).lean()).rating).toMatchObject({ score: 9, stars: 5 });
    expect(await models.Notification.countDocuments({ type: "job.unhappy_driver", "data.job_id": String(a.job._id) })).toBe(0);
    const b = await finishedCase();
    expect((await rate(b.token, { score: 0 })).status).toBe(201);
    expect((await InsurerTrackLink.findOne({ job_id: b.job._id }).lean()).rating).toMatchObject({ score: 0, stars: 1 });
    expect(await models.Notification.countDocuments({ type: "job.unhappy_driver", "data.job_id": String(b.job._id) })).toBe(1);
    const c = await finishedCase();
    expect((await rate(c.token, { stars: 4 })).status).toBe(201);
    const old = (await InsurerTrackLink.findOne({ job_id: c.job._id }).lean()).rating;
    expect(old.stars).toBe(4);
    expect(old.score).toBeUndefined();
    expect(await models.Notification.countDocuments({ type: "job.unhappy_driver", "data.job_id": String(c.job._id) })).toBe(0);
  });

  describe("the quarter's scores", () => {
    const Q4 = "2025-Q4";
    let n = 0;
    /** A finished job of the account with a tracking link, scored or not. */
    async function scored(insurer, at, score, { comment = "", tags = [], status = "completed" } = {}) {
      n += 1;
      const base = await dispatchJob({ licensePlate: `ZZ ${n}` });
      await Job.updateOne(
        { _id: base._id },
        { $set: { job_status: status, completed_at: new Date(at), insurer: { insurer_id: insurer.id, insurerName: insurer.name, caseNumber: `Q-${n}`, plate: `99 ${n}` } } }
      );
      await InsurerTrackLink.create({
        job_id: base._id,
        insurer_id: insurer.id,
        tokenHash: `hash-${n}`,
        tokenSalt: `salt-${n}`,
        endsAt: new Date(),
        ...(score == null ? {} : { rating: { score, stars: 3, tags, comment, at: new Date(at) } }),
      });
    }
    const read = (insurer, quarter, as = admin()) =>
      request(adminApp).get(`/api/insurers/${insurer.id}/driver-scores`).query(quarter ? { quarter } : {}).set(as);

    test("totals to hand over, and the single answers beside them for Sanad", async () => {
      const insurer = await makeAccount("insurer");
      const other = await makeAccount("insurer");
      // The quarter before: average 6.
      for (let i = 0; i < 10; i += 1) await scored(insurer, "2025-08-10T09:00:00Z", 6);
      for (let i = 0; i < 2; i += 1) {
        await scored(insurer, "2025-10-05T09:00:00Z", 10, { tags: ["quick", "polite"] });
        await scored(insurer, "2025-10-06T09:00:00Z", 9, { tags: ["quick"] });
        await scored(insurer, "2025-11-07T09:00:00Z", 8);
        await scored(insurer, "2025-12-08T09:00:00Z", 2, { comment: "Late and rude" });
        // 31 Dec 23:30 in Doha is still the fourth quarter; 1 Jan 00:30 is not.
        await scored(insurer, "2025-12-31T20:30:00Z", 10);
      }
      await scored(insurer, "2025-12-31T21:30:00Z", 0);
      await scored(insurer, "2025-12-09T09:00:00Z", null); // asked, no answer
      await scored(insurer, "2025-12-09T09:00:00Z", 1, { status: "cancelled" });
      await scored(other, "2025-12-09T09:00:00Z", 1);

      const res = await read(insurer, Q4);
      expect(res.status).toBe(200);
      const { report, answers } = res.body;
      expect(report).toMatchObject({
        quarter: Q4,
        ready: true,
        period: { from: "2025-10-01", to: "2025-12-31" },
        completed: 11,
        asked: 11,
        answered: 10,
        enough: true,
        average: 7.8,
        recommend: 40,
        happy: { count: 6, pct: 60 },
        neutral: { count: 2, pct: 20 },
        unhappy: { count: 2, pct: 20 },
        previous: { quarter: "2025-Q3", answered: 10, average: 6 },
        praised: [{ tag: "quick", count: 4 }, { tag: "polite", count: 2 }],
      });
      // One month alone has too few answers for an average.
      expect(report.months).toEqual([
        { month: "2025-10", answered: 4, average: null },
        { month: "2025-11", answered: 2, average: null },
        { month: "2025-12", answered: 4, average: null },
      ]);
      expect(answers.map((a) => a.score)).toEqual([2, 2, 8, 8, 9, 9, 10, 10, 10, 10]);
      expect(answers[0]).toMatchObject({ unhappy: true, comment: "Late and rude" });
      // What is handed over names no case, plate or comment.
      expect(JSON.stringify(report)).not.toMatch(/Late and rude|Q-\d|"99 |job_id|technician/);
    });

    test("fewer than ten answers give no totals", async () => {
      const insurer = await makeAccount("dealer");
      for (const score of [10, 10, 10, 1, 9, 9, 8, 7, 10]) await scored(insurer, "2025-11-05T09:00:00Z", score);
      const { report, answers } = (await read(insurer, Q4)).body;
      expect(report).toMatchObject({ answered: 9, enough: false, minAnswers: 10, average: null, recommend: null, happy: null, unhappy: null, praised: [] });
      expect(report.insurer.kind).toBe("dealer");
      expect(answers).toHaveLength(9);
    });

    test("this quarter by default, empty for a new account; a bad quarter and a dispatcher are refused", async () => {
      const insurer = await makeAccount("insurer");
      const res = await read(insurer);
      expect(res.status).toBe(200);
      expect(res.body.quarters).toEqual([res.body.quarter]);
      expect(res.body.report).toMatchObject({ ready: false, answered: 0, enough: false });
      expect((await read(insurer, "2025-Q5")).status).toBe(400);
      expect((await read(insurer, Q4, dispatcher())).status).toBe(403);
    });
  });
});

// ---------------------------------------------------------------------------
// D1 From breakdown to a paid repair
// ---------------------------------------------------------------------------

describe("D1 Breakdown to a paid repair", () => {
  async function dealership() {
    const dealer = await makeAccount("dealer");
    const owner = await loginFor(dealer);
    await CoverPlan.create({
      insurer_id: dealer.id,
      countryCode: "QA",
      name: "Toyota 3 years",
      brands: ["Toyota"],
      months: 36,
      coveredServices: ["Towing", "Battery Replacement", "Flat Tire"],
      visitLimit: 5,
      towLimit: 5,
      pricePerCar: 250,
    });
    const add = (body) => request(adminApp).post("/api/insurer/branches").set(owner.auth).send(body);
    const near = (await add({ type: "service_centre", name: "Toyota Al Sadd", lat: 25.28, lng: 51.5, address: "Al Sadd", hours: "Sat to Thu 7 to 7" })).body.branch;
    const far = (await add({ type: "service_centre", name: "Industrial Area centre", lat: 25.18, lng: 51.4 })).body.branch;
    const enrolled = await request(adminApp)
      .post("/api/insurer/enrol")
      .set(owner.auth)
      .send({ vin: VIN_A, make: "Toyota", model: "Land Cruiser", year: thisYear, holderName: "Khalid Example", holderPhone: "+974 5000 0142", invoiceNumber: "INV-1" });
    expect(enrolled.status).toBe(201);
    return { dealer, owner, near, far };
  }

  async function towWithTechnician(extra = {}) {
    seq += 1;
    const technician = await seedTechnician({
      firstName: "Rashid",
      lastName: "Example",
      email: `rashid-${seq}@tech.test`,
      phone: `+97455${String(100000 + seq)}`,
      currentLocation: { type: "Point", coordinates: [LNG + 0.05, LAT] },
      lastLocationAt: new Date(),
    });
    const job = await dispatchJob({ vinNumber: VIN_A, jobType: "Towing", issue: "Gearbox noise", ...extra });
    await Job.updateOne({ _id: job._id }, { $set: { assignedTechnician: technician._id, job_status: "en_route", accepted_at: ago(5), en_route_at: ago(1) } });
    return { job: await Job.findById(job._id).lean(), technician };
  }

  const tokenOf = async (owner, job) => {
    const link = await request(adminApp).post(`/api/insurer/cases/${job._id}/track-link`).set(owner.auth);
    expect(link.status).toBe(201);
    return (String(link.body.link).match(/\/t\/([A-Za-z0-9_-]{22})/) || [])[1];
  };

  test("the driver picks the service centre on the tracking link, until the technician reaches the car", async () => {
    const { dealer, owner, near, far } = await dealership();
    const { job } = await towWithTechnician();
    expect(String(job.insurer.towDestination.branch_id)).toBe(near.id);
    const token = await tokenOf(owner, job);

    const page = await request(adminApp).get(`/api/track/${token}`);
    expect(page.status).toBe(200);
    expect(page.body.branch).toMatchObject({ current: { id: near.id, name: "Toyota Al Sadd" }, can_choose: true });
    expect(page.body.branch.places.map((p) => p.name)).toEqual(["Toyota Al Sadd", "Industrial Area centre"]);
    expect(page.body.branch.places[0]).toMatchObject({ hours: "Sat to Thu 7 to 7" });
    expect(JSON.stringify(page.body)).not.toMatch(/Rashid/);

    const choose = (body) => request(adminApp).post(`/api/track/${token}/branch`).send(body);
    expect((await choose({ branch_id: "507f1f77bcf86cd799439011" })).status).toBe(400);
    expect((await choose({ branch_id: near.id })).body.destination.id).toBe(near.id); // the same: nothing changes
    const chosen = await choose({ branch_id: far.id });
    expect(chosen.status).toBe(200);
    expect(chosen.body.destination).toEqual({ id: far.id, name: "Industrial Area centre" });
    const after = await Job.findById(job._id).lean();
    expect(after.insurer.towDestination).toMatchObject({ name: "Industrial Area centre", chosen_by: "driver" });
    expect(after.insurer.towDestination.changes).toHaveLength(1);
    expect(after.insurer.towDestination.changes[0]).toMatchObject({ from_name: "Toyota Al Sadd", to_name: "Industrial Area centre", reason: "Chosen by the driver", by: "driver" });
    // The incoming list moved it to the other centre; After-sales at Al Sadd no longer see it.
    const alSadd = await loginFor(dealer, { role: "staff", branch_id: near.id });
    expect((await request(adminApp).get("/api/insurer/incoming").set(alSadd.auth)).body.incoming).toHaveLength(0);
    const all = await request(adminApp).get("/api/insurer/incoming").set(owner.auth);
    expect(all.body.incoming[0]).toMatchObject({ centre: { name: "Industrial Area centre" }, chosen_by: "driver" });

    // Once the technician is with the car it is too late to choose.
    await Job.updateOne({ _id: job._id }, { $set: { job_status: "arrived", arrived_at: new Date() } });
    expect((await request(adminApp).get(`/api/track/${token}`)).body.branch).toMatchObject({ can_choose: false, places: [] });
    const late = await choose({ branch_id: near.id });
    expect(late.status).toBe(409);
    expect(late.body.code).toBe("TOO_LATE");

    // An insurer's case has no branch to choose.
    const insurer = await makeAccount("insurer");
    const insOwner = await loginFor(insurer);
    await importCars(insOwner.auth, [car("31 4827")]);
    const insJob = await dispatchJob({ licensePlate: "31 4827", jobType: "Towing" });
    const insToken = await tokenOf(insOwner, insJob);
    expect((await request(adminApp).get(`/api/track/${insToken}`)).body.branch).toBeUndefined();
    expect((await request(adminApp).post(`/api/track/${insToken}/branch`).send({ branch_id: near.id })).status).toBe(409);
  });

  test("the service team hears the car is coming when the technician reaches it, once, with the technician's words", async () => {
    const { dealer, owner } = await dealership();
    const { job, technician } = await towWithTechnician();
    const as = bearer(technicianToken(technician._id));
    const arrive = await request(techApp).post(`/api/jobs/${job._id}/arrive`).set(as).send({ latitude: LAT, longitude: LNG });
    expect(arrive.status).toBe(200);

    const [coming] = await InsurerAlert.find({ insurer_id: dealer.id, event: "car_coming" }).lean();
    expect(coming).toBeTruthy();
    expect(coming.title).toBe(`Car coming in: ${job.insurer.caseNumber}`);
    expect(coming.body).toMatch(/is being towed to Toyota Al Sadd\. Technician's note: Gearbox noise/);
    expect(coming.link).toBe("/incoming");
    expect(coming.deliveries.map((d) => d.channel)).toEqual(["email"]);
    // Once only; the tow is marked advised.
    await alerts.notifyInsurerCase(await Job.findById(job._id), "arrived");
    expect(await InsurerAlert.countDocuments({ insurer_id: dealer.id, event: "car_coming" })).toBe(1);
    const row = (await request(adminApp).get("/api/insurer/incoming").set(owner.auth)).body.incoming[0];
    expect(row.advised_at).toBeTruthy();
    // The dealership's settings list it; it is on by email by default.
    const settings = await request(adminApp).get("/api/insurer/alerts/settings").set(owner.auth);
    expect(settings.body.events.find((e) => e.event === "car_coming")).toBeTruthy();
    expect(settings.body.prefs.car_coming).toEqual({ portal: true, email: true, text: false });
  });

  test("the repair order on a received car, corrected while fresh; After-sales only at their own centre", async () => {
    const { dealer, owner, near, far } = await dealership();
    const { job } = await towWithTechnician();
    const alSadd = await loginFor(dealer, { role: "staff", branch_id: near.id, name: "Yousef Advisor" });
    const industrial = await loginFor(dealer, { role: "staff", branch_id: far.id });
    const ro = (auth, body) => request(adminApp).post(`/api/insurer/incoming/${job._id}/repair-order`).set(auth).send(body);

    expect((await ro(alSadd.auth, { number: "RO-1", value: 2400 })).status).toBe(409); // not received yet
    await Job.updateOne({ _id: job._id }, { $set: { job_status: "completed", completed_at: new Date() } });
    expect((await request(adminApp).post(`/api/insurer/incoming/${job._id}/received`).set(alSadd.auth)).status).toBe(200);
    expect((await ro(industrial.auth, { number: "RO-1", value: 2400 })).status).toBe(404); // another centre's car
    expect((await ro(alSadd.auth, { number: "", value: 2400 })).status).toBe(400);
    expect((await ro(alSadd.auth, { number: "RO-1", value: -5 })).status).toBe(400);
    expect((await ro(alSadd.auth, { number: "RO-1", value: 100, kind: "free" })).status).toBe(400);

    const opened = await ro(alSadd.auth, { number: "RO-1", value: 2400, kind: "paid", lapsed: true });
    expect(opened.status).toBe(200);
    expect(opened.body.incoming.repair_order).toMatchObject({ number: "RO-1", value: 2400, kind: "paid", kind_text: "Paid by the owner", lapsed: true, by: "Yousef Advisor" });
    const corrected = await ro(alSadd.auth, { number: "RO-1", value: 2650, kind: "warranty", lapsed: false });
    expect(corrected.body.incoming.repair_order).toMatchObject({ value: 2650, kind: "warranty", lapsed: false });
    expect(corrected.body.incoming.repair_order.opened_at).toBe(opened.body.incoming.repair_order.opened_at);
    const history = await InsurerAuditLog.find({ insurer_id: dealer.id, action: /repair_order/ }).sort({ createdAt: 1 }).lean();
    expect(history.map((h) => h.action)).toEqual(["incoming.repair_order", "incoming.repair_order_changed"]);

    // Returned to the owner more than 30 days ago: no more changes.
    await Job.updateOne({ _id: job._id }, { $set: { "insurer.towDestination.returned_at": new Date(Date.now() - 31 * 86400000) } });
    expect((await ro(owner.auth, { number: "RO-1", value: 1 })).status).toBe(409);
    // An insurer has no incoming cars.
    const insurer = await makeAccount("insurer");
    const insOwner = await loginFor(insurer);
    expect((await request(adminApp).post(`/api/insurer/incoming/${job._id}/repair-order`).set(insOwner.auth).send({ number: "x" })).status).toBe(404);
  });

  test("the Won back report: the month's tows, repair orders and their value, by centre; scoped to After-sales' centre", async () => {
    const { dealer, owner, near, far } = await dealership();
    const a = await towWithTechnician();
    const b = await towWithTechnician({ insurer: { tow_destination_branch_id: far.id } });
    const c = await towWithTechnician();
    const cancelled = await towWithTechnician();
    await Job.updateOne({ _id: cancelled.job._id }, { $set: { job_status: "cancelled" } });
    for (const t of [a, b]) {
      await Job.updateOne({ _id: t.job._id }, { $set: { job_status: "completed", completed_at: new Date() } });
      expect((await request(adminApp).post(`/api/insurer/incoming/${t.job._id}/received`).set(owner.auth)).status).toBe(200);
    }
    expect((await request(adminApp).post(`/api/insurer/incoming/${a.job._id}/repair-order`).set(owner.auth).send({ number: "RO-A", value: 2400, kind: "paid", lapsed: true })).status).toBe(200);
    expect((await request(adminApp).post(`/api/insurer/incoming/${b.job._id}/repair-order`).set(owner.auth).send({ number: "RO-B", value: 600, kind: "warranty" })).status).toBe(200);

    const month = new Date(Date.now() + 3 * 3600000).toISOString().slice(0, 7);
    const report = await request(adminApp).get("/api/insurer/reports/won-back").set(owner.auth).query({ month });
    expect(report.status).toBe(200);
    expect(report.body.month).toBe(month);
    expect(report.body.total).toMatchObject({ tows: 3, received: 2, orders: 2, value: 3000, paid: 2400, warranty: 600, goodwill: 0, lapsed: 1, order_rate: 66.7, average_order: 1500 });
    expect(report.body.centres.map((r) => [r.name, r.tows, r.orders, r.value])).toEqual([
      ["Toyota Al Sadd", 2, 1, 2400],
      ["Industrial Area centre", 1, 1, 600],
    ]);
    // Last month is empty; a bad month is refused; After-sales see their own centre; viewers may read; insurers have none.
    const last = new Date(Date.now() - 32 * 86400000).toISOString().slice(0, 7);
    expect((await request(adminApp).get("/api/insurer/reports/won-back").set(owner.auth).query({ month: last })).body.total.tows).toBe(0);
    expect((await request(adminApp).get("/api/insurer/reports/won-back").set(owner.auth).query({ month: "2026-13" })).status).toBe(400);
    const alSadd = await loginFor(dealer, { role: "staff", branch_id: near.id });
    const mine = await request(adminApp).get("/api/insurer/reports/won-back").set(alSadd.auth).query({ month });
    expect(mine.body.total).toMatchObject({ tows: 2, orders: 1, value: 2400 });
    expect(mine.body.centres).toHaveLength(1);
    const viewer = await loginFor(dealer, { role: "viewer" });
    expect((await request(adminApp).get("/api/insurer/reports/won-back").set(viewer.auth)).status).toBe(200);
    const insurer = await makeAccount("insurer");
    const insOwner = await loginFor(insurer);
    expect((await request(adminApp).get("/api/insurer/reports/won-back").set(insOwner.auth)).status).toBe(404);
    expect(c.job.insurer.towDestination.name).toBe("Toyota Al Sadd");
  });
});
