/**
 * Hire cars and the return of repaired cars for a dealership (23 Dec 2026):
 * clicks-shared/services/dealerCars.js and controllers/dealerCarsController.js.
 * Every person, plate and company here is made up.
 */
const request = require("supertest");
const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const { adminToken, bearer } = require("../helpers/tokens");
const { seedAdmin, seedSource, seedTechnician } = require("../helpers/seed");
const models = require("../../clicks-shared/models");
const registry = require("../../clicks-shared/services/countryRegistry");

const { Job, Lead, CoveredVehicle, DealerBranch, DealerCarMove, HireCar, InsurerUser, InsurerAuditLog } = models;
const PASSWORD = "dealer-pass-12";
const HOUR = 3600000;
let app;
let seq = 0;
const admin = () => bearer(adminToken("Super Admin"));
const inHours = (h) => new Date(Date.now() + h * HOUR).toISOString();

async function account(kind = "dealer", extra = {}) {
  seq += 1;
  const res = await request(app).post("/api/insurers").set(admin()).send({
    name: `Demo Motors ${seq}`, ...(kind === "dealer" ? { kind } : {}), coveredServices: ["Towing", "Battery Replacement"], visitLimit: 4, feePerCarMove: 120, ...extra,
  });
  expect(res.status).toBe(201);
  return res.body.insurer;
}
async function login(acc, role = "owner", branch) {
  seq += 1;
  const email = `l${seq}@dealer.test`;
  const made = await request(app).post(`/api/insurers/${acc.id}/users`).set(admin()).send({ name: `Mona ${role}`, email, password: PASSWORD, role });
  expect(made.status).toBe(201);
  if (branch) await InsurerUser.updateOne({ _id: made.body.user.id }, { $set: { branch_id: branch._id } });
  const res = await request(app).post("/api/insurer/auth/login").send({ email, password: PASSWORD });
  expect(res.status).toBe(200);
  return bearer(res.body.accessToken);
}
const centre = (acc, name = "Example Road") =>
  DealerBranch.create({ insurer_id: acc.id, type: "service_centre", name, address: "Street 5", location: { lat: 25.2, lng: 51.4 } });

async function towed(acc, branch, { hoursAgo = 50, received = true, ...tow } = {}) {
  seq += 1;
  const source = await seedSource("Phone");
  const plate = `100 ${String(seq).padStart(3, "0")}`;
  const car = await CoveredVehicle.create({
    insurer_id: acc.id, plate, plateKey: plate.replace(" ", ""), holderName: "Khalid Example", holderPhone: "+97450000142",
    vehicleMake: "Toyota", vehicleModel: "Camry", vehicleYear: 2024, coverStart: new Date(Date.now() - 30 * 24 * HOUR), coverEnd: new Date(Date.now() + 300 * 24 * HOUR),
  });
  const job = await Job.create({
    clientName: "Khalid Example", clientMobileNumber: "+97450000142", issue: "Will not start", location: "25.28, 51.53",
    locationCoordinates: { type: "Point", coordinates: [51.53, 25.28] }, dateTime: new Date(), jobType: "Towing", vehicleMake: "Toyota", vehicleModel: "Camry", vehicleYear: 2024,
    licensePlate: plate, price: 0, source: source._id, job_status: "completed", completed_at: new Date(Date.now() - hoursAgo * HOUR), payment_status: "unpaid",
    insurer: {
      insurer_id: acc.id, insurerName: acc.name, caseNumber: `SAN-${String(seq).padStart(5, "0")}`, covered_vehicle_id: car._id, plate, covered: true, requested_at: new Date(Date.now() - (hoursAgo + 1) * HOUR),
      towDestination: { branch_id: branch._id, name: branch.name, address: branch.address, ...(received ? { received_at: new Date(Date.now() - hoursAgo * HOUR) } : {}), ...tow },
    },
  });
  return { job, car, plate };
}
const page = async (auth) => {
  const res = await request(app).get("/api/insurer/hire-cars").set(auth);
  expect(res.status).toBe(200);
  return res.body;
};
const post = (auth, path, body = {}) => request(app).post(`/api/insurer${path}`).set(auth).send(body);
const bookReturn = (auth, job, extra = {}) => post(auth, "/returns", { case_id: job._id, to: "West Bay, tower 12", at: inHours(5), ...extra });
const bookHire = (auth, job, extra = {}) => post(auth, "/hire-cars", { case_id: job._id, supplier: "own", plate: "200 111", car: "Hatchback", at: inHours(1), by: "own", ...extra });
async function convert(leadId, body = {}) {
  return request(app).post(`/api/leads/${leadId}/convert`).set(admin()).send({ price: 0, ...body });
}

beforeAll(async () => {
  await connectTestDb();
  process.env.INTERNAL_API_SECRET = process.env.INTERNAL_API_SECRET || "test-internal-secret";
  app = require("../../clicks-admin-api/src/createApp").createAdminApp();
});
afterAll(disconnectTestDb);
beforeEach(async () => {
  await clearCollections();
  registry.clearCountryCache();
  await registry.seedQatarCountry();
  await seedAdmin();
});

describe("who may use it", () => {
  test("an insurer gets 404; Sales and Viewer 403; After-sales sees only its own centre", async () => {
    const insurer = await account("insurer");
    expect((await request(app).get("/api/insurer/hire-cars").set(await login(insurer))).status).toBe(404);
    const acc = await account();
    for (const role of ["sales", "viewer"]) expect((await request(app).get("/api/insurer/hire-cars").set(await login(acc, role))).status).toBe(403);
    const [a, b] = [await centre(acc, "North"), await centre(acc, "South")];
    const north = await towed(acc, a);
    const south = await towed(acc, b);
    const staff = await login(acc, "staff", a);
    expect((await page(staff)).in_workshop.map((r) => r.id)).toEqual([String(north.job._id)]);
    expect((await bookHire(staff, south.job)).status).toBe(404);
    expect((await bookReturn(staff, south.job)).status).toBe(404);
    const boss = await login(acc);
    const hire = await bookHire(boss, south.job);
    expect(hire.status).toBe(201);
    expect((await post(staff, `/hire-cars/${hire.body.hire.id}/out`)).status).toBe(404);
    expect((await page(staff)).hires).toHaveLength(0);
  });

  test("another dealership's cars are never found", async () => {
    const [one, two] = [await account(), await account()];
    const { job } = await towed(one, await centre(one));
    const other = await login(two);
    expect((await bookReturn(other, job)).status).toBe(404);
    expect((await bookHire(other, job)).status).toBe(404);
    expect((await page(other)).in_workshop).toHaveLength(0);
  });
});

describe("a hire car", () => {
  test("is due after 48 hours, unless ready, not needed or given; Head office changes the hours", async () => {
    const acc = await account();
    const c = await centre(acc);
    const late = await towed(acc, c, { hoursAgo: 50 });
    const early = await towed(acc, c, { hoursAgo: 40 });
    await towed(acc, c, { hoursAgo: 90, ready_at: new Date() });
    await towed(acc, c, { hoursAgo: 90, received: false });
    const auth = await login(acc);
    let p = await page(auth);
    expect(p.due.map((d) => d.id)).toEqual([String(late.job._id)]);
    expect(p.settings).toEqual({ hire_after_hours: 48, can_change: true });
    const staff = await login(acc, "staff");
    expect((await request(app).put("/api/insurer/hire-cars/settings").set(staff).send({ hire_after_hours: 24 })).status).toBe(403);
    expect((await request(app).put("/api/insurer/hire-cars/settings").set(auth).send({ hire_after_hours: 0 })).status).toBe(400);
    expect((await request(app).put("/api/insurer/hire-cars/settings").set(auth).send({ hire_after_hours: 24 })).status).toBe(200);
    expect((await page(auth)).summary.due).toBe(2);
    expect((await post(auth, "/hire-cars/not-needed", { case_id: late.job._id })).status).toBe(200);
    expect((await page(auth)).due.map((d) => d.id)).toEqual([String(early.job._id)]);
    expect((await post(auth, "/hire-cars/not-needed", { case_id: late.job._id, undo: true })).status).toBe(200);
    expect((await page(auth)).summary.due).toBe(2);
    p = await page(staff);
    expect(p.settings.can_change).toBe(false);
    expect(p.move_rate).toBeNull();
    expect((await page(auth)).move_rate).toBe(120);
  });

  test("own staff: booked, out, back, with km; then the owner may have another", async () => {
    const acc = await account();
    const { job } = await towed(acc, await centre(acc));
    const auth = await login(acc);
    const made = await bookHire(auth, job);
    expect(made.status).toBe(201);
    expect(await Lead.countDocuments()).toBe(0);
    const id = made.body.hire.id;
    expect((await bookHire(auth, job, { plate: "200 222" })).status).toBe(409);
    expect((await post(auth, `/hire-cars/${id}/back`)).status).toBe(409);
    expect((await post(auth, `/hire-cars/${id}/out`, { km: "12000", fuel: "Full" })).body.hire.status).toBe("out");
    expect((await post(auth, `/hire-cars/${id}/out`)).status).toBe(409);
    expect((await post(auth, `/hire-cars/${id}/cancel`)).status).toBe(409);
    let p = await page(auth);
    expect(p.summary).toMatchObject({ hire_out: 1, due: 0, longest_days: 0 });
    expect((await post(auth, `/hire-cars/${id}/back`, { km: 11000 })).status).toBe(400);
    expect((await post(auth, `/hire-cars/${id}/back`, { km: 12140, fuel: "Half" })).body.hire.status).toBe("back");
    p = await page(auth);
    expect(p.summary).toMatchObject({ hire_out: 0, due: 0 });
    expect((await bookHire(auth, job)).status).toBe(201);
  });

  test("one hire plate cannot be with two owners; double presses make one", async () => {
    const acc = await account();
    const c = await centre(acc);
    const [a, b] = [await towed(acc, c), await towed(acc, c)];
    const auth = await login(acc);
    const both = await Promise.all([bookHire(auth, a.job), bookHire(auth, a.job)]);
    expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
    const clash = await bookHire(auth, b.job, { plate: "200-111" });
    expect([clash.status, clash.body.code]).toEqual([409, "PLATE_OUT"]);
    // The refused one left nothing behind.
    expect((await bookHire(auth, b.job, { plate: "200 333" })).status).toBe(201);
    expect(await HireCar.countDocuments()).toBe(2);
  });

  test("bad details are refused in words", async () => {
    const acc = await account();
    const { job } = await towed(acc, await centre(acc));
    const auth = await login(acc);
    for (const bad of [{ plate: "" }, { supplier: "rental" }, { at: "" }, { at: inHours(-5) }, { at: inHours(24 * 90) }, { by: "sanad", deliver_to: "" }, { contact_phone: "12" }]) {
      expect((await bookHire(auth, job, bad)).status).toBe(400);
    }
    expect(await HireCar.countDocuments()).toBe(0);
    expect((await Job.findById(job._id)).insurer.towDestination.hire_id).toBeNull();
  });

  test("a Sanad driver takes it out: marked by itself; a cancelled one can be driven by the dealership", async () => {
    const acc = await account();
    const c = await centre(acc);
    const { job } = await towed(acc, c);
    const auth = await login(acc);
    const made = await bookHire(auth, job, { by: "sanad", supplier: "rental", supplier_name: "Sample Rent", pick_up: "Airport Road office", deliver_to: "Lusail" });
    expect(made.status).toBe(201);
    const id = made.body.hire.id;
    expect((await post(auth, `/hire-cars/${id}/out`)).body.code).toBe("SANAD_DRIVES");
    const lead = await Lead.findOne().lean();
    expect(lead).toMatchObject({ location: "Airport Road office", licensePlate: "200 111", serviceType: "Towing", proposedPrice: 0 });
    expect(lead.customer_note).toContain("do not charge the owner");
    const tech = await seedTechnician();
    const job2 = await convert(lead._id, { location: "25.25, 51.5", assignedTechnician: String(tech._id) });
    expect(job2.status).toBe(201);
    expect((await page(auth)).hires[0].driver_state).toBe("Driver found");
    await Job.updateOne({ _id: job2.body.job._id }, { $set: { job_status: "completed", completed_at: new Date() } });
    const p = await page(auth);
    expect(p.hires[0].status).toBe("out");
    expect(p.summary.hire_out).toBe(1);

    const other = await towed(acc, c);
    const second = await bookHire(auth, other.job, { by: "sanad", plate: "200 444", deliver_to: "Lusail" });
    const lead2 = await Lead.findOne({ licensePlate: "200 444" });
    expect(lead2.location).toBe("25.2, 51.4");
    await Lead.updateOne({ _id: lead2._id }, { $set: { status: "lost", lost_reason: "No driver" } });
    expect((await page(auth)).hires.find((h) => h.id === second.body.hire.id).delivered_by).toBe("own");
    expect((await post(auth, `/hire-cars/${second.body.hire.id}/out`)).status).toBe(200);
  });
});

describe("the repaired car goes home", () => {
  test("booked, given to a driver, delivered: returned to its owner, never a case, and charged once", async () => {
    const acc = await account();
    const { job, car, plate } = await towed(acc, await centre(acc), { ready_at: new Date() });
    const auth = await login(acc);
    const made = await bookReturn(auth, job, { note: "Gate 4" });
    expect(made.status).toBe(201);
    expect(made.body.return).toMatchObject({ state: "booked", can_cancel: true, to: "West Bay, tower 12" });
    expect((await bookReturn(auth, job)).status).toBe(409);
    // The staff's own "Returned" waits for the driver.
    const early = await post(auth, `/incoming/${job._id}/returned`);
    expect([early.status, early.body.code]).toEqual([409, "RETURN_BOOKED"]);

    const lead = await Lead.findOne().lean();
    expect(lead.insurer?.insurer_id || null).toBeNull();
    expect(lead.dealerMove.caseNumber).toBe(job.insurer.caseNumber);
    const seen = await request(app).get(`/api/leads/${lead._id}`).set(admin());
    expect(seen.body.lead.dealerMove).toMatchObject({ kind: "return", insurerName: acc.name });

    // Converted with everything that could make it a covered visit: it stays a move.
    const converted = await convert(lead._id, { insurer: { insurer_id: acc.id, covered_vehicle_id: String(car._id) }, licensePlate: plate });
    expect(converted.status).toBe(201);
    const moved = await Job.findById(converted.body.job._id).lean();
    expect(moved.insurer?.insurer_id || null).toBeNull();
    expect(String(moved.dealerMove.insurer_id)).toBe(acc.id);
    expect(moved.price).toBe(0);
    expect(moved.customer_note).toContain("Gate 4");

    const cars = await request(app).get("/api/insurer/cars").set(auth);
    expect(cars.body.cars[0].visits).toBe(1); // the tow only
    const list = await request(app).get("/api/insurer/cases").set(auth);
    expect(list.body.cases).toHaveLength(1);

    await Job.updateOne({ _id: moved._id }, { $set: { job_status: "en_route" } });
    expect((await page(auth)).returns[0]).toMatchObject({ state: "on_the_way", can_cancel: false });
    const stop = await post(auth, `/returns/${made.body.return.id}/cancel`);
    expect([stop.status, stop.body.code]).toEqual([409, "WITH_DRIVER"]);

    const done = new Date();
    await Job.updateOne({ _id: moved._id }, { $set: { job_status: "completed", completed_at: done } });
    const incoming = await request(app).get("/api/insurer/incoming?show=returned").set(auth);
    expect(incoming.body.incoming[0].stage.key).toBe("returned");
    expect((await page(auth)).returns[0].state).toBe("delivered");
    expect((await Job.findById(job._id)).insurer.towDestination.returned_at.getTime()).toBe(done.getTime());

    const s = await request(app).get("/api/insurer/statement").set(auth);
    expect(s.body.lines.find((l) => l.key === "moves")).toMatchObject({ number: 1, rate: 120, amount: 120 });
    expect(s.body.moves).toHaveLength(1);
    expect(s.body.total).toBe(s.body.lines.reduce((t, l) => t + l.amount, 0));
    const xlsx = await request(app).get("/api/insurer/statement/export").set(auth);
    expect(xlsx.status).toBe(200);
  });

  test("cancelled by the dealership: dispatch cannot send it; it can be booked again", async () => {
    const acc = await account();
    const { job } = await towed(acc, await centre(acc));
    const auth = await login(acc);
    const made = await bookReturn(auth, job);
    expect((await post(auth, `/returns/${made.body.return.id}/cancel`)).status).toBe(200);
    const lead = await Lead.findOne().lean();
    expect(lead.status).toBe("lost");
    const tried = await convert(lead._id);
    expect([tried.status, tried.body.code]).toEqual([409, "MOVE_CANCELLED"]);
    expect((await bookReturn(auth, job)).status).toBe(201);
    expect((await post(auth, `/returns/${made.body.return.id}/cancel`)).status).toBe(409);
  });

  test("set aside by dispatch, then taken up after all", async () => {
    const acc = await account();
    const { job } = await towed(acc, await centre(acc));
    const auth = await login(acc);
    await bookReturn(auth, job);
    const lead = await Lead.findOne();
    await Lead.updateOne({ _id: lead._id }, { $set: { status: "lost", lost_reason: "No driver" } });
    let p = await page(auth);
    expect(p.returns[0].state).toBe("cancelled");
    expect(p.in_workshop[0].has_return).toBe(false);
    expect((await convert(lead._id)).status).toBe(201);
    p = await page(auth);
    expect(p.returns[0].state).toBe("booked");
    expect(p.in_workshop[0].has_return).toBe(true);
    expect((await bookReturn(auth, job)).status).toBe(409);
  });

  test("not received, already returned, or no place: refused; two presses make one lead", async () => {
    const acc = await account();
    const c = await centre(acc);
    const auth = await login(acc);
    expect((await bookReturn(auth, (await towed(acc, c, { received: false })).job)).body.code).toBe("NOT_RECEIVED");
    expect((await bookReturn(auth, (await towed(acc, c, { returned_at: new Date() })).job)).body.code).toBe("RETURNED");
    const { job } = await towed(acc, c);
    expect((await bookReturn(auth, job, { to: "" })).status).toBe(400);
    const both = await Promise.all([bookReturn(auth, job), bookReturn(auth, job)]);
    expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await Lead.countDocuments()).toBe(1);
    expect(await DealerCarMove.countDocuments()).toBe(1);
  });

  test("the hire car still out when the owner has their car is pointed out; every step is in the history", async () => {
    const acc = await account();
    const { job } = await towed(acc, await centre(acc), { ready_at: new Date() });
    const auth = await login(acc);
    const hire = (await bookHire(auth, job)).body.hire;
    await post(auth, `/hire-cars/${hire.id}/out`);
    const booked = await bookReturn(auth, job, { collect_hire: true });
    expect(booked.body.return.collect_hire).toBe(true);
    const lead = await Lead.findOne().lean();
    expect(lead.customer_note).toContain("Bring the hire car back");
    const done = await convert(lead._id);
    await Job.updateOne({ _id: done.body.job._id }, { $set: { job_status: "completed", completed_at: new Date() } });
    const p = await page(auth);
    expect(p.hires[0]).toMatchObject({ status: "out", overdue: true });
    expect((await post(auth, `/hire-cars/${hire.id}/back`)).status).toBe(200);
    const actions = (await InsurerAuditLog.find().lean()).map((a) => a.action);
    expect(actions).toEqual(expect.arrayContaining(["incoming.hire_booked", "incoming.hire_out", "incoming.return_booked", "incoming.hire_back"]));
  });
});

test("an insurer's statement has no line for moved cars", async () => {
  const insurer = await account("insurer");
  const s = await request(app).get("/api/insurer/statement").set(await login(insurer));
  expect(s.body.lines.some((l) => l.key === "moves")).toBe(false);
});
