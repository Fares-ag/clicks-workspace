/**
 * The QR sticker on a covered car (23 Dec 2026): clicks-shared/services/
 * carStickers.js, controllers/carStickersController.js and routes/help.js.
 * Every person, plate and company here is made up.
 */
const request = require("supertest");
const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const { adminToken, bearer } = require("../helpers/tokens");
const { seedAdmin } = require("../helpers/seed");
const models = require("../../clicks-shared/models");
const registry = require("../../clicks-shared/services/countryRegistry");

const { Job, Lead, CoveredVehicle, HelpRequest, Insurer, InsurerAuditLog, CoverPlan, DealerBranch, InsurerUser } = models;
const PASSWORD = "dealer-pass-12";
const DAY = 86400000;
let app;
let seq = 0;
const admin = () => bearer(adminToken("Super Admin"));

async function account(kind = "dealer", extra = {}) {
  seq += 1;
  const res = await request(app).post("/api/insurers").set(admin()).send({
    name: `Demo Motors ${seq}`, ...(kind === "dealer" ? { kind } : {}), coveredServices: ["Towing", "Battery Replacement", "Flat Tire"], visitLimit: 4, hotline: "+974 4000 0199", ...extra,
  });
  expect(res.status).toBe(201);
  return res.body.insurer;
}
async function login(acc, role = "owner", branch) {
  seq += 1;
  const email = `s${seq}@dealer.test`;
  const made = await request(app).post(`/api/insurers/${acc.id}/users`).set(admin()).send({ name: "Mona", email, password: PASSWORD, role });
  if (branch) await InsurerUser.updateOne({ _id: made.body.user.id }, { $set: { branch_id: branch._id } });
  const res = await request(app).post("/api/insurer/auth/login").send({ email, password: PASSWORD });
  expect(res.status).toBe(200);
  return bearer(res.body.accessToken);
}
async function car(acc, extra = {}) {
  seq += 1;
  const plate = `100 ${String(seq).padStart(3, "0")}`;
  return CoveredVehicle.create({
    insurer_id: acc.id, plate, plateKey: plate.replace(" ", ""), holderName: "Khalid Example", holderPhone: "+974 5000 0142",
    vehicleMake: "Toyota", vehicleModel: "Camry", vehicleYear: 2024, coverStart: new Date(Date.now() - 30 * DAY), coverEnd: new Date(Date.now() + 300 * DAY), ...extra,
  });
}
const make = (auth, body) => request(app).post("/api/insurer/cars/stickers").set(auth).send(body);
const codeOf = (sticker) => sticker.url.split("/h/")[1];
async function sticker(acc, vehicle, auth) {
  const res = await make(auth || (await login(acc)), { ids: [String(vehicle._id)] });
  expect(res.status).toBe(200);
  return codeOf(res.body.stickers[0]);
}
const look = (code) => request(app).get(`/api/help/${code}`);
const ask = (code, extra = {}) =>
  request(app).post(`/api/help/${code}`).send({ problem: "battery", phone: "5000 0142", lat: 25.28, lng: 51.53, ...extra });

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

describe("printing", () => {
  test("a car keeps its code; replacing it ends the old one", async () => {
    const acc = await account();
    const v = await car(acc);
    const auth = await login(acc);
    const first = await sticker(acc, v, auth);
    expect(first).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(await sticker(acc, v, auth)).toBe(first);
    const made = await request(app).post(`/api/insurer/cars/${v._id}/sticker/replace`).set(auth);
    expect(made.status).toBe(200);
    expect(codeOf(made.body.sticker)).not.toBe(first);
    expect((await look(first)).status).toBe(404);
    expect((await look(codeOf(made.body.sticker))).status).toBe(200);
  });

  test("two people printing at once get the same code", async () => {
    const acc = await account();
    const v = await car(acc);
    const auth = await login(acc);
    const all = await Promise.all([1, 2, 3].map(() => sticker(acc, v, auth)));
    expect(new Set(all).size).toBe(1);
  });

  test("only cars on cover, only this account's, only for those who manage cars; Sales get their showroom's", async () => {
    const [acc, other] = [await account(), await account("insurer")];
    const auth = await login(acc);
    const ended = await car(acc, { coverEnd: new Date(Date.now() - 5 * DAY) });
    const off = await car(acc, { status: "cancelled" });
    for (const v of [ended, off, await car(other)]) expect((await make(auth, { ids: [String(v._id)] })).body.code).toBe("OFF_COVER");
    expect((await make(auth, { ids: [] })).status).toBe(400);
    expect((await make(auth, { ids: [{ $ne: 1 }] })).status).toBe(400);
    expect((await make(await login(acc, "viewer"), { without: true })).status).toBe(403);
    const room = await DealerBranch.create({ insurer_id: acc.id, type: "showroom", name: "Example Showroom" });
    const mine = await car(acc, { branch_id: room._id });
    const elsewhere = await car(acc);
    const sales = await login(acc, "sales", room);
    expect((await make(sales, { ids: [String(mine._id)] })).status).toBe(200);
    expect((await make(sales, { ids: [String(elsewhere._id)] })).status).toBe(409);
    // An insurer prints them too.
    expect((await make(await login(other), { without: true })).body.stickers).toHaveLength(1);
  });

  test("all cars without one, with the plan's name; the car list never carries the code", async () => {
    const acc = await account();
    const plan = await CoverPlan.create({ insurer_id: acc.id, name: "Gold", coveredServices: ["Towing"], months: 36 });
    await car(acc, { plan_id: plan._id });
    await car(acc, { plate: "", plateKey: "~JT3HN86R0X1234567", vinNumber: "JT3HN86R0X1234567" });
    const auth = await login(acc);
    const res = await make(auth, { without: true });
    expect(res.body.stickers.map((s) => s.plan)).toEqual(["Gold", ""]);
    expect(res.body.stickers[1]).toMatchObject({ plate: "", vin_tail: "234567" });
    expect(res.body).toMatchObject({ left: 0, phone: "+974 4000 0199" });
    expect((await make(auth, { without: true })).body.code).toBe("NONE_LEFT");
    const list = await request(app).get("/api/insurer/cars").set(auth);
    expect(JSON.stringify(list.body)).not.toContain(codeOf(res.body.stickers[0]));
    expect(JSON.stringify(await CoveredVehicle.find().lean())).not.toContain("sticker");
  });
});

describe("scanning", () => {
  test("shows the car, never its owner, the dates or the visits", async () => {
    const acc = await account();
    const v = await car(acc);
    const res = await look(await sticker(acc, v));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ account: { name: acc.name }, cover: "on", busy: false, phone: "+974 4000 0199", country: "QA", car: { plate: v.plate, name: "Toyota Camry" } });
    const text = JSON.stringify(res.body);
    for (const secret of ["Khalid", "0142", "coverEnd", "visits", String(v._id)]) expect(text).not.toContain(secret);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.headers["access-control-allow-credentials"]).toBeUndefined();
  });

  test("a wrong or odd code is a 404, with the desk's phone", async () => {
    for (const code of ["x", "a".repeat(22), "%24ne", "a".repeat(500)]) {
      const res = await look(code);
      expect(res.status).toBe(404);
      expect(res.body).toHaveProperty("phone");
    }
    expect((await ask("a".repeat(22))).status).toBe(404);
  });

  test("a request is the account's case, for dispatch to ring first; the phone that sent it follows it", async () => {
    const acc = await account();
    const v = await car(acc);
    const code = await sticker(acc, v);
    const res = await ask(code, { place: "Near the marina" });
    expect(res.status).toBe(201);
    const lead = await Lead.findOne().lean();
    expect(lead).toMatchObject({ clientName: "Khalid Example", clientMobileNumber: "+97450000142", serviceType: "Battery Replacement", location: "25.28, 51.53", location_label: "Near the marina", status: "new" });
    expect(lead.internalNotes).toContain("ring the phone before");
    expect(lead.internalNotes).toContain("owner's own");
    expect(lead.insurer).toMatchObject({ covered: true, caseNumber: "SAN-00001" });
    expect(await Job.countDocuments()).toBe(0);
    expect((await look(code)).body.busy).toBe(true);

    const mine = () => request(app).get(`/api/help/request/${res.body.request}`);
    expect((await mine()).body).toEqual({ state: "received", track: null });
    const made = await request(app).post(`/api/leads/${lead._id}/convert`).set(admin()).send({ price: 0 });
    expect(made.status).toBe(201);
    const after = await mine();
    expect(after.body.track).toMatch(/^\/t\/[A-Za-z0-9_-]{22}$/);
    expect((await request(app).get(`/api/track/${after.body.track.slice(3)}`)).status).toBe(200);
    await Job.updateOne({}, { $set: { job_status: "completed", completed_at: new Date() } });
    expect((await mine()).body.state).toBe("done");
    expect((await look(code)).body.busy).toBe(false);
    expect((await request(app).get(`/api/help/request/${"b".repeat(22)}`)).status).toBe(404);
    // The secret itself is not kept, and the account sees where the case came from.
    expect(JSON.stringify(await HelpRequest.find().lean())).not.toContain(res.body.request);
    expect((await InsurerAuditLog.find({ action: "case.opened" }).lean())[0].summary).toContain("QR sticker");
  });

  test("another phone: dispatch is told; the owner's name is never put on it", async () => {
    const acc = await account();
    const v = await car(acc);
    await ask(await sticker(acc, v), { phone: "+974 6600 0009" });
    const lead = await Lead.findOne().lean();
    expect(lead.clientName).toBe(`Driver of ${v.plate}`);
    expect(lead.internalNotes).toContain("not the owner's");
  });

  test("one open request per car, however often it is pressed", async () => {
    const acc = await account();
    const code = await sticker(acc, await car(acc));
    const all = await Promise.all([ask(code), ask(code), ask(code)]);
    expect(all.filter((r) => r.status === 201)).toHaveLength(1);
    expect(all.filter((r) => r.status === 409)).toHaveLength(2);
    expect((await ask(code)).body.code).toBe("ALREADY_OPEN");
    expect(await Lead.countDocuments()).toBe(1);
  });

  test("at most five a day from one sticker", async () => {
    const acc = await account();
    const code = await sticker(acc, await car(acc));
    for (let i = 0; i < 5; i += 1) {
      expect((await ask(code)).status).toBe(201);
      await Lead.updateMany({}, { $set: { status: "lost" } });
    }
    expect((await ask(code)).body.code).toBe("TOO_MANY_TODAY");
  });

  test("a car out of cover: an ordinary request with a price, not the account's case", async () => {
    const acc = await account();
    const v = await car(acc);
    const code = await sticker(acc, v);
    await CoveredVehicle.updateOne({ _id: v._id }, { $set: { coverEnd: new Date(Date.now() - 5 * DAY) } });
    const seen = await look(code);
    expect(seen.body.cover).toBe("off");
    expect(seen.body.phone).not.toBe("+974 4000 0199");
    const res = await ask(code);
    expect(res.status).toBe(201);
    const lead = await Lead.findOne().lean();
    expect(lead.insurer?.insurer_id || null).toBeNull();
    expect(lead.internalNotes).toContain("Not on cover today");
    expect((await ask(code)).body.code).toBe("ALREADY_OPEN");
    const made = await request(app).post(`/api/leads/${lead._id}/convert`).set(admin()).send({ price: 150 });
    expect(made.status).toBe(201);
    expect((await request(app).get(`/api/help/request/${res.body.request}`)).body).toEqual({ state: "received", track: null });
    const closed = await car(acc);
    const code2 = await sticker(acc, closed);
    await Insurer.updateOne({ _id: acc.id }, { $set: { isActive: false } });
    expect((await look(code2)).body.cover).toBe("off");
  });

  test("every visit used: the driver is warned, the case is marked not covered", async () => {
    const acc = await account("dealer", { visitLimit: 0 });
    const code = await sticker(acc, await car(acc));
    expect((await look(code)).body.cover).toBe("check");
    expect((await ask(code)).status).toBe(201);
    expect((await Lead.findOne().lean()).insurer).toMatchObject({ covered: false, reason: "limit_used" });
  });

  test("something else: dispatch picks the job type", async () => {
    const acc = await account();
    const code = await sticker(acc, await car(acc));
    expect((await ask(code, { problem: "other" })).status).toBe(400);
    expect((await ask(code, { problem: "other", details: "Smoke from the bonnet" })).status).toBe(201);
    expect(await Lead.findOne().lean()).toMatchObject({ serviceType: "", inquiry: "Something else: Smoke from the bonnet" });
  });

  test("what is missing or not allowed is refused, and leaves nothing", async () => {
    const acc = await account();
    const code = await sticker(acc, await car(acc));
    for (const bad of [{ problem: "constructor" }, { problem: { $ne: 1 } }, { phone: "12" }, { phone: { $gt: "" } }, { lat: null, lng: null }, { lat: 0, lng: 0, place: "x" }, { lat: 200, lng: 5 }]) {
      expect((await ask(code, bad)).status).toBe(400);
    }
    expect(await Lead.countDocuments()).toBe(0);
    expect((await ask(code, { lat: null, lng: null, place: "Behind the mall" })).status).toBe(201);
  });

  test("too many requests from one address are stopped", async () => {
    process.env.HELP_RATE_LIMIT_IN_TESTS = "on";
    try {
      const answers = [];
      for (let i = 0; i < 12; i += 1) answers.push((await ask("a".repeat(22))).status);
      expect(answers.slice(0, 10).every((s) => s === 404)).toBe(true);
      expect(answers.slice(10)).toEqual([429, 429]);
    } finally {
      delete process.env.HELP_RATE_LIMIT_IN_TESTS;
    }
  });
});
