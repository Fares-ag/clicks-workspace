/**
 * The office phone system in Sanad (25 Dec 2026): services/phoneLink.js,
 * routes/phoneLink.js (the office computer) and routes/phoneCalls.js (staff).
 * Every person and number here is made up.
 */
const crypto = require("crypto");
const http = require("http");
const request = require("supertest");
const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const { adminToken, bearer } = require("../helpers/tokens");
const { seedAdmin, seedSource, seedCustomer, seedTechnician } = require("../helpers/seed");
const models = require("../../clicks-shared/models");
const registry = require("../../clicks-shared/services/countryRegistry");

const { Admin, AdminAuditLog, Country, Job, Lead, PhoneCall } = models;
const KEY = "test-link-key";
const MIN = 60000;
const DAY = 86400000;
const CALLER = "+97455000142";
let app;
let link;
let source;
let staffNo = 0;

const admin = () => bearer(adminToken("Super Admin"));
async function staff(role) {
  staffNo += 1;
  const row = await Admin.create({ firstName: "Staff", lastName: "Member", role, email: `s${staffNo}@t.local`, phone: `+9746600${1000 + staffNo}`, password: "x".repeat(20), isActive: true });
  return bearer(adminToken(role, String(row._id)));
}
const office = (method, path) => request(app)[method](`/api/phone-link${path}`).set("X-Phone-Link-Key", KEY);
const get = (path, auth = admin()) => request(app).get(`/api/phone-calls${path}`).set(auth);
/** Qatar's wall clock, the way the phone system writes it. */
const wall = (date) => new Date(date.getTime() + 180 * MIN).toISOString().slice(0, 19);
let callNo = 0;
function record(minutesAgo, extra = {}) {
  callNo += 1;
  const at = new Date(Date.now() - minutesAgo * MIN);
  return {
    id: `1760509220.${callNo}`, start: wall(at), answer: wall(at), end: wall(new Date(at.getTime() + MIN)), duration: 60, talkTime: 55,
    from: { number: "55000142", name: null }, to: "70090118", answeredBy: "1001", status: "answered", direction: "inbound", trunk: "GSM",
    recording: { available: true, url: "/x", reason: null }, ...extra,
  };
}
const missed = (minutesAgo, extra = {}) => record(minutesAgo, { status: "no-answer", answer: null, answeredBy: null, talkTime: 0, recording: { available: false, url: null, reason: "not-recorded" }, ...extra });
const send = async (...calls) => {
  const res = await office("post", "/calls").send({ utcOffset: "+03:00", calls });
  expect(res.status).toBe(200);
  return res.body.saved;
};
const lead = (extra = {}) => Lead.create({ countryCode: "QA", clientName: "Khalid Example", clientMobileNumber: CALLER, inquiry: "Battery", source: source._id, ...extra });
const job = (extra = {}) => Job.create({ countryCode: "QA", clientName: "Khalid Example", clientMobileNumber: CALLER, issue: "Battery", location: "The Pearl", dateTime: new Date(), jobType: "Battery Replacement", source: source._id, search_phone: "55000142", ...extra });

beforeAll(async () => {
  await connectTestDb();
  app = require("../../clicks-admin-api/src/createApp").createAdminApp();
  link = require("../../clicks-admin-api/src/services/phoneLink");
});
afterAll(disconnectTestDb);
beforeEach(async () => {
  await clearCollections();
  registry.clearCountryCache();
  await registry.seedQatarCountry();
  await seedAdmin();
  source = await seedSource("Phone");
  link.resetForTests();
  process.env.PHONE_LINK_KEY_SHA256 = crypto.createHash("sha256").update(KEY).digest("hex");
  delete process.env.PHONE_RECORDINGS_INSURER;
});
afterEach(() => delete process.env.PHONE_LINK_KEY_SHA256);

describe("who may connect", () => {
  test("only the office computer's key opens the link, and nothing works when it is off", async () => {
    expect((await office("post", "/hello")).body).toEqual({ ok: true, country: "QA" });
    expect((await request(app).post("/api/phone-link/hello")).status).toBe(401);
    expect((await request(app).post("/api/phone-link/hello").set("X-Phone-Link-Key", "wrong")).status).toBe(401);
    // A signed-in admin is not the office computer.
    expect((await request(app).post("/api/phone-link/calls").set(admin()).send({ calls: [] })).status).toBe(401);
    delete process.env.PHONE_LINK_KEY_SHA256;
    expect((await office("post", "/hello")).status).toBe(404);
    expect((await get("/live")).body).toEqual({ enabled: false });
    expect((await get("/missed")).body).toEqual({ enabled: false, calls: [] });
  });

  test("the key cannot read calls, and staff pages need a sign-in", async () => {
    expect((await request(app).get("/api/phone-calls/live").set("X-Phone-Link-Key", KEY)).status).toBe(401);
    expect((await get("/live", await staff("Job Dispatcher"))).status).toBe(200);
    expect((await get("/live", await staff("Mobile Support Specialist"))).status).toBe(403);
  });

  test("another country's office sees nothing", async () => {
    const qatar = await Country.findOne({ code: "QA" }).lean();
    await Country.create({ ...qatar, _id: undefined, code: "EG", name: "Egypt", callingCode: "+20", nationalLength: { min: 10, max: 10 } });
    registry.clearCountryCache();
    await send(missed(5));
    const egypt = { ...admin(), "X-Country": "EG" };
    expect((await get("/live", egypt)).body).toEqual({ enabled: false });
    expect((await get("/missed", egypt)).body.calls).toEqual([]);
    expect((await get("/missed")).body.calls).toHaveLength(1);
  });
});

describe("the caller card", () => {
  const ring = (number, extra = {}) => ({ id: "9.2", callId: "9.1", state: "ringing", from: { number, name: null }, to: { number: "1001" }, since: "x", ...extra });

  test("a known customer: their open job, car and technician", async () => {
    const tech = await seedTechnician({ firstName: "Rashid" });
    await seedCustomer({ phone_number: CALLER, first_name: "Khalid", last_name: "Example" });
    const open = await job({ job_status: "en_route", assignedTechnician: tech._id, vehicleMake: "Toyota", vehicleModel: "Land Cruiser", vehicleYear: 2022, licensePlate: "100 134" });
    await job({ job_status: "completed" });
    await office("post", "/live").send({ calls: [ring("55000142"), ring("55000142", { id: "9.3", state: "talking" })] });
    const { body } = await get("/live");
    expect(body).toMatchObject({ enabled: true, online: true, call: { id: "9.1", ringing: true } });
    expect(body.call.caller).toMatchObject({
      phone: CALLER, known: true, name: "Khalid Example", pastJobs: 1, car: "2022 Toyota Land Cruiser · 100 134",
      openJob: { id: String(open._id), type: "Battery Replacement", technician: "Rashid", place: "The Pearl" },
    });
  });

  test("someone new, a hidden number, and the end of the call", async () => {
    await office("post", "/live").send({ calls: [ring("+97455000163")] });
    expect((await get("/live")).body.call.caller).toMatchObject({ phone: "+97455000163", known: false, name: "" });
    await office("post", "/live").send({ calls: [ring("anonymous")] });
    expect((await get("/live")).body.call.caller).toMatchObject({ phone: "", known: false });
    await office("post", "/live").send({ calls: [] });
    expect((await get("/live")).body.call).toBeNull();
  });

  test("staff phoning out or each other never opens a card", async () => {
    await office("post", "/live").send({ calls: [ring("1001", { to: { number: "55000142" } }), ring("1002", { callId: "9.8", to: { number: "1001" } })] });
    expect((await get("/live")).body.call).toBeNull();
  });

  test("a same-ending number from abroad is not taken for the customer", async () => {
    await job({ job_status: "en_route" });
    await office("post", "/live").send({ calls: [ring("+44770055000142")] });
    expect((await get("/live")).body.call.caller).toMatchObject({ known: false, openJob: null });
  });
});

describe("call records", () => {
  test("times, numbers and directions are read right; sending twice keeps one row", async () => {
    const at = new Date(Math.floor((Date.now() - 30 * MIN) / 1000) * 1000);
    const one = record(30, { start: wall(at) });
    const out = record(20, { direction: "outbound", from: { number: "1002" }, to: "955000142", answeredBy: null });
    expect(await send(one, out, record(10, { direction: "internal" }), { id: "bad id!", start: "x" }, null)).toBe(2);
    expect(await send(one)).toBe(1);
    const rows = await PhoneCall.find({}).sort({ started_at: 1 }).lean();
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ phone: CALLER, direction: "inbound", extension: "1001", line: "GSM", has_recording: true, talk_seconds: 55 });
    expect(rows[0].started_at.toISOString()).toBe(at.toISOString());
    expect(rows[1]).toMatchObject({ phone: CALLER, direction: "outbound", extension: "1002" });
  });
});

describe("missed calls", () => {
  const phones = async () => (await get("/missed")).body.calls.map((c) => c.phone);

  test("one line per caller, only until someone has dealt with them", async () => {
    await send(missed(60), missed(50), missed(40, { from: { number: "55000171" } }), missed(30, { from: { number: "" } }), missed(26 * 60, { from: { number: "55000199" } }));
    const { calls } = (await get("/missed")).body;
    expect(calls.map((c) => [c.phone, c.times])).toEqual([["+97455000171", 1], [CALLER, 2]]);
    // Phoned back and answered.
    await send(record(20, { direction: "outbound", from: { number: "1001" }, to: "55000142" }));
    expect(await phones()).toEqual(["+97455000171"]);
    // A new missed call after that brings them back.
    await send(missed(10));
    expect(await phones()).toEqual([CALLER, "+97455000171"]);
    await lead();
    expect(await phones()).toEqual(["+97455000171"]);
  });

  test("a call back nobody answered does not settle it; Clear does", async () => {
    await send(missed(60), record(50, { direction: "outbound", from: { number: "1001" }, to: "55000142", status: "no-answer" }));
    expect(await phones()).toEqual([CALLER]);
    const dispatcher = await staff("Job Dispatcher");
    const res = await request(app).post("/api/phone-calls/missed/clear").set(dispatcher).send({ phone: CALLER });
    expect(res.body).toEqual({ cleared: 1 });
    expect(await phones()).toEqual([]);
    // Reading the records again must not bring it back.
    await send(missed(60, { id: (await PhoneCall.findOne({ direction: "inbound" }).lean()).pbx_id }));
    expect(await phones()).toEqual([]);
    expect((await request(app).post("/api/phone-calls/missed/clear").set(dispatcher).send({ phone: { $ne: "" } })).status).toBe(400);
  });
});

describe("the calls of a lead and its job", () => {
  test("the same calls show on both; other days and other people do not", async () => {
    const l = await lead();
    const j = await job({ lead_id: l._id, job_status: "completed", completed_at: new Date() });
    await Lead.updateOne({ _id: l._id }, { $set: { job_id: j._id, status: "converted" } });
    await send(record(10), record(5 * 24 * 60), record(8, { from: { number: "55000199" } }), missed(12));
    const onLead = (await get(`/lead/${l._id}`)).body;
    expect(onLead.canListen).toBe(true);
    expect(onLead.calls.map((c) => [c.answered, c.hasRecording])).toEqual([[false, false], [true, true]]);
    expect((await get(`/job/${j._id}`)).body.calls.map((c) => c.id)).toEqual(onLead.calls.map((c) => c.id));
  });

  test("a finished job does not collect next week's calls", async () => {
    const j = await job({ job_status: "completed" });
    await Job.collection.updateOne({ _id: j._id }, { $set: { createdAt: new Date(Date.now() - 10 * DAY), completed_at: new Date(Date.now() - 10 * DAY) } });
    await send(record(10), record(10 * 24 * 60 + 30));
    expect((await get(`/job/${j._id}`)).body.calls).toHaveLength(1);
  });

  test("a lead started from the card keeps that call, even with another number typed", async () => {
    await office("post", "/live").send({ calls: [{ id: "7.2", callId: "7.1", state: "talking", from: { number: "55000142" }, to: { number: "1001" } }] });
    const made = await request(app).post("/api/leads").set(admin()).send({ clientName: "Relative", clientMobileNumber: "+97455000177", inquiry: "Tyre", source: String(source._id), phone_call_id: "7.1" });
    expect(made.status).toBe(201);
    const id = made.body.lead.lead_id;
    expect((await get(`/lead/${id}`)).body.calls).toEqual([]);
    await send(record(1, { id: "7.1" }));
    expect((await get(`/lead/${id}`)).body.calls.map((c) => c.id)).toEqual(["QA-7.1"]);
    // A made-up call id changes nothing and does not stop the lead.
    const odd = await request(app).post("/api/leads").set(admin()).send({ clientName: "Odd", clientMobileNumber: "+97455000178", inquiry: "Tyre", source: String(source._id), phone_call_id: "no.such" });
    expect(odd.status).toBe(201);
    expect(await PhoneCall.countDocuments({})).toBe(1);
  });
});

describe("listening", () => {
  const AUDIO = Buffer.concat([Buffer.from("RIFF"), crypto.randomBytes(300000)]);
  let server;
  let port;
  beforeAll((done) => { server = app.listen(0, "127.0.0.1", () => { port = server.address().port; done(); }); });
  afterAll((done) => { server.close(() => done()); });

  const listen = (path, auth = admin()) =>
    request(server).get(`/api/phone-calls${path}/recording`).set(auth).buffer(true).parse((res, cb) => {
      const parts = []; res.on("data", (d) => parts.push(d)); res.on("end", () => cb(null, Buffer.concat(parts)));
    });
  const next = (wait = 5) => request(server).get(`/api/phone-link/next?wait=${wait}`).set("X-Phone-Link-Key", KEY);
  const upload = (id, body) => new Promise((resolve, reject) => {
    const req = http.request({ port, method: "POST", path: `/api/phone-link/recordings/${id}`, headers: { "X-Phone-Link-Key": KEY, "Content-Type": "audio/wav", "Content-Length": body.length } }, (res) => { res.resume(); resolve(res.statusCode); });
    req.on("error", reject);
    req.end(body);
  });
  async function leadWithCall(extra, call) {
    const l = await lead(extra);
    await send(record(5, call));
    const { calls } = (await get(`/lead/${l._id}`)).body;
    return { l, path: `/lead/${l._id}/${calls[0].id}`, call: calls[0] };
  }

  test("the audio passes through byte for byte and the listen is written down", async () => {
    const { l, path } = await leadWithCall();
    const waiting = next();
    const heard = listen(path);
    const [asked] = await Promise.all([waiting.then(async (r) => { expect(r.body.play.call).toMatch(/^1760509220\./); expect(await upload(r.body.play.id, AUDIO)).toBe(200); return r; }), heard]);
    const res = await heard;
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toBe("audio/wav");
    expect(Buffer.compare(res.body, AUDIO)).toBe(0);
    expect(await upload(asked.body.play.id, AUDIO)).toBe(410);
    const log = await AdminAuditLog.findOne({ action: "call.listen" }).lean();
    expect(log).toMatchObject({ entity_type: "lead", admin_role: "Super Admin" });
    expect(String(log.entity_id)).toBe(String(l._id));
  });

  test("dispatchers see the call but may not listen", async () => {
    const { l, path } = await leadWithCall();
    const dispatcher = await staff("Job Dispatcher");
    const seen = (await get(`/lead/${l._id}`, dispatcher)).body;
    expect(seen.canListen).toBe(false);
    expect(seen.calls).toHaveLength(1);
    expect((await listen(path, dispatcher)).status).toBe(403);
    expect(await AdminAuditLog.countDocuments({ action: "call.listen" })).toBe(0);
  });

  test("an insurer's case is not opened, on the lead or its job", async () => {
    const insurer = { insurer_id: "507f1f77bcf86cd799439099", insurerName: "Demo Insurance" };
    const { path, call } = await leadWithCall({ insurer });
    expect(call).toMatchObject({ hasRecording: false, note: expect.stringContaining("Insurer") });
    expect((await listen(path)).status).toBe(403);
  });

  test("a call that is not this lead's cannot be reached through it", async () => {
    const { l } = await leadWithCall();
    await send(record(5, { id: "88.1", from: { number: "55000199" } }));
    expect((await listen(`/lead/${l._id}/QA-88.1`)).status).toBe(404);
  });

  test("the office computer is off, or the recording is gone", async () => {
    const { l, path } = await leadWithCall();
    link.resetForTests();
    const off = await listen(path);
    expect(off.status).toBe(503);
    expect(JSON.parse(off.body).message).toMatch(/office computer/);

    const waiting = next();
    const heard = listen(path);
    const [, res] = await Promise.all([waiting.then((r) => office("post", `/recordings/${r.body.play.id}/none`).send({ reason: "deleted" })), heard]);
    expect(res.status).toBe(404);
    expect(JSON.parse(res.body).message).toMatch(/deleted/);
    expect((await get(`/lead/${l._id}`)).body.calls[0]).toMatchObject({ hasRecording: false, note: expect.stringMatching(/deleted/) });
  });

  test("with nothing to play the office is answered after its wait", async () => {
    const at = Date.now();
    expect((await next(1)).body).toEqual({ play: null });
    expect(Date.now() - at).toBeGreaterThan(900);
  });
});
