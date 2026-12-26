/**
 * The insurer's monthly report (22 Dec 2026).
 *
 *  - the figures on seeded cases: waiting-time groups, on time against the
 *    contract's promise, typical and nine-in-ten arrival, rating, problems
 *    and "fixed on the spot", areas, busiest hours, late cases with and
 *    without a reason, the month before; cancelled cases counted apart;
 *    another insurer's cases and another country's are left out;
 *  - the list of months, newest first, the current one "so far";
 *  - rights: a viewer reads the report but cannot change who gets it or the logo;
 *  - settings: team logins or work emails, at most ten, a bad email refused;
 *  - the logo: PNG taken; SVG, a picture claiming the wrong type and a big one refused;
 *  - the month's cases as Excel, without the technician;
 *  - Sanad's office gives the reason a case ran late (admin and dispatcher only);
 *  - the monthly email: on the 1st from 09:00 Qatar time, once, only for
 *    accounts that switched it on, nothing when mail is not set up.
 * Every person, plate and company here is made up.
 */
const request = require("supertest");
const mongoose = require("../../clicks-shared/mongoose");
const XLSX = require("../../clicks-admin-api/node_modules/xlsx");

const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const { adminToken, bearer } = require("../helpers/tokens");
const { seedAdmin, seedSource, seedTechnician } = require("../helpers/seed");
const models = require("../../clicks-shared/models");
const registry = require("../../clicks-shared/services/countryRegistry");
const mailer = require("../../clicks-shared/services/mailer");
const monthly = require("../../clicks-shared/services/insurerMonthlyReport");
const { runOutboxEventNow, OUTBOX_TYPES } = require("../../clicks-shared/services/outboxWorker");

const { Job, Insurer, InsurerUser, InsurerAuditLog, OutboxEvent } = models;

const PASSWORD = "insurer-pass-1";
const DISPATCHER_ID = "507f1f77bcf86cd799439022";
const COORDINATOR_ID = "507f1f77bcf86cd799439033";
const TECH_NAME = { firstName: "Zebulon", lastName: "Quickwrench" };

let adminApp;
let seq = 0;

const admin = () => bearer(adminToken("Super Admin"));
const dispatcher = () => bearer(adminToken("Job Dispatcher", DISPATCHER_ID));
const coordinator = () => bearer(adminToken("Coordinator", COORDINATOR_ID));
const day = (offset) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);

const pad = (n) => String(n).padStart(2, "0");
/** This month and the two before it, as Qatar counts months. */
function monthKeys() {
  const q = new Date(Date.now() + 3 * 3600000);
  const key = (by) => {
    const d = new Date(Date.UTC(q.getUTCFullYear(), q.getUTCMonth() + by, 1));
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`;
  };
  return { current: key(0), last: key(-1), before: key(-2) };
}
/** A moment in Qatar time (UTC+3). */
function qatar(month, dayOfMonth, hour, minute = 0) {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, dayOfMonth, hour - 3, minute));
}
const minutesAfter = (date, m) => new Date(date.getTime() + m * 60000);

async function makeInsurer(body = {}) {
  seq += 1;
  const res = await request(adminApp)
    .post("/api/insurers")
    .set(admin())
    .send({
      name: `Monthly Insurance ${seq}`,
      responseTargetMinutes: 45,
      contractStart: day(-200),
      contractEnd: day(400),
      ...body,
    });
  expect(res.status).toBe(201);
  return res.body.insurer;
}

async function portalFor(insurer, { role = "owner", name = "Aisha Example" } = {}) {
  seq += 1;
  const email = `monthly-${seq}@insurer.test`;
  const made = await request(adminApp)
    .post(`/api/insurers/${insurer.id}/users`)
    .set(admin())
    .send({ name, email, password: PASSWORD, role });
  expect(made.status).toBe(201);
  const user = await InsurerUser.findOne({ email }).lean();
  const res = await request(adminApp).post("/api/insurer/auth/login").send({ email, password: PASSWORD });
  expect(res.status).toBe(200);
  return { user, email, auth: bearer(res.body.accessToken) };
}

let source;
let technician;
let caseSeq = 0;

/** One case, written as the job flow leaves it. */
async function seedCase(insurer, { at, arrival = null, status = "completed", jobType = "Battery Replacement", rating, area, lateReason, country = "QA" }) {
  caseSeq += 1;
  const doc = {
    countryCode: country,
    clientName: "Khalid Example",
    clientMobileNumber: "+97450000142",
    issue: "Car will not start",
    location: "25.2854, 51.531",
    dateTime: at,
    jobType,
    source: source._id,
    price: 150,
    assignedTechnician: technician._id,
    job_status: status,
    licensePlate: `31${String(caseSeq).padStart(4, "0")}`,
    createdAt: at,
    updatedAt: at,
    insurer: {
      insurer_id: new mongoose.Types.ObjectId(insurer.id),
      insurerName: insurer.name,
      caseNumber: `SAN-${String(caseSeq).padStart(5, "0")}`,
      covered: true,
      requested_at: at,
      ...(lateReason != null ? { late_reason: lateReason } : {}),
    },
  };
  if (arrival != null) doc.arrived_at = minutesAfter(at, arrival);
  if (status === "completed") doc.completed_at = minutesAfter(at, (arrival || 0) + 30);
  if (status === "cancelled") doc.cancelled_at = minutesAfter(at, 5);
  if (rating) doc.rating = rating;
  if (area) doc.started_location = { latitude: 25.28, longitude: 51.53, area, at: doc.arrived_at || at };
  const { insertedId } = await Job.collection.insertOne(doc);
  return insertedId;
}

/** Last month: six cases kept, one cancelled; the month before: two and one cancelled. */
async function seedMonths(insurer) {
  const { last, before } = monthKeys();
  const ids = {};
  ids.battery = await seedCase(insurer, { at: qatar(last, 3, 8, 10), arrival: 10, rating: 5, area: "Doha" });
  ids.tyre = await seedCase(insurer, { at: qatar(last, 5, 8, 40), arrival: 20, rating: 4, area: "Doha", jobType: "Flat Tire" });
  ids.tow = await seedCase(insurer, { at: qatar(last, 9, 17, 5), arrival: 35, area: "Al Rayyan", jobType: "Towing" });
  ids.lateWithReason = await seedCase(insurer, {
    at: qatar(last, 12, 17, 20),
    arrival: 50,
    area: "Al Khor",
    lateReason: "Road closed near the car",
  });
  ids.lateNoReason = await seedCase(insurer, { at: qatar(last, 20, 17, 45), arrival: 70, jobType: "Fuel Delivery" });
  ids.cancelled = await seedCase(insurer, { at: qatar(last, 21, 10, 0), status: "cancelled", jobType: "Lock Out" });
  ids.open = await seedCase(insurer, { at: qatar(last, 28, 12, 0), status: "en_route", jobType: "Flat Tire" });
  await seedCase(insurer, { at: qatar(before, 10, 9, 0), arrival: 15 });
  await seedCase(insurer, { at: qatar(before, 11, 9, 0), arrival: 25 });
  await seedCase(insurer, { at: qatar(before, 12, 9, 0), status: "cancelled" });
  return ids;
}

beforeAll(async () => {
  await connectTestDb();
  process.env.INTERNAL_API_SECRET = process.env.INTERNAL_API_SECRET || "test-internal-secret";
  adminApp = require("../../clicks-admin-api/src/createApp").createAdminApp();
});

afterAll(async () => {
  mailer.__setTransport(null);
  await disconnectTestDb();
});

beforeEach(async () => {
  await clearCollections();
  registry.clearCountryCache();
  await registry.seedQatarCountry();
  await seedAdmin();
  await seedAdmin({ _id: DISPATCHER_ID, role: "Job Dispatcher" });
  await seedAdmin({ _id: COORDINATOR_ID, role: "Coordinator" });
  mailer.__setTransport(null);
  delete process.env.INSURANCE_PORTAL_URL;
  source = await seedSource("Insurer");
  technician = await seedTechnician(TECH_NAME);
});

describe("The figures of a month", () => {
  test("waiting-time groups, on time, typical arrival, problems, areas, hours and late cases", async () => {
    const insurer = await makeInsurer();
    const other = await makeInsurer();
    await seedMonths(insurer);
    const { last, before } = monthKeys();
    // Another insurer's case and this insurer's case in another country are not in its report.
    await seedCase(other, { at: qatar(last, 4, 9, 0), arrival: 5 });
    await seedCase(insurer, { at: qatar(last, 4, 9, 0), arrival: 5, country: "EG" });

    const { auth } = await portalFor(insurer, { role: "viewer", name: "Viewer Example" });
    const res = await request(adminApp).get(`/api/insurer/reports/monthly/${last}`).set(auth);
    expect(res.status).toBe(200);
    const r = res.body;
    expect(r).toMatchObject({
      month: last,
      ready: true,
      promiseMinutes: 45,
      cases: 6,
      cancelled: 1,
      previousCases: 2,
      onTime: { count: 3, total: 5, pct: 60 },
      arrival: { median: 35, p90: 70 },
    });
    // Two of these jobs were rated: a driver's rating is Sanad's own.
    expect(JSON.stringify(r)).not.toMatch(/rating/i);
    expect(r.insurer).toMatchObject({ name: insurer.name, logo: "" });
    expect(r.period.from).toBe(`${last}-01`);
    expect(r.arrival.buckets.map((b) => [b.label, b.count])).toEqual([
      ["Under 15 min", 1],
      ["15 to 30", 1],
      ["30 to 45", 1],
      ["45 to 60", 1],
      ["Over 60", 1],
    ]);
    expect(r.problems).toEqual([
      { service: "Battery Replacement", label: "Battery", cases: 2, fixedOnSpot: 2 },
      { service: "Flat Tire", label: "Flat tyre", cases: 2, fixedOnSpot: 1 },
      { service: "Fuel Delivery", label: "Out of fuel", cases: 1, fixedOnSpot: 1 },
      { service: "Towing", label: "Towed to a garage", cases: 1, fixedOnSpot: null },
    ]);
    expect(r.areas).toEqual([
      { area: "Doha", cases: 2 },
      { area: "Al Khor", cases: 1 },
      { area: "Al Rayyan", cases: 1 },
      { area: "Not recorded", cases: 2 },
    ]);
    expect(r.busiestHours).toEqual([
      { hour: 17, cases: 3 },
      { hour: 8, cases: 2 },
      { hour: 12, cases: 1 },
    ]);
    expect(r.lateCases).toEqual([
      expect.objectContaining({ area: "Al Khor", arrivedAfterMin: 50, reason: "Road closed near the car" }),
      expect.objectContaining({ area: "Not recorded", arrivedAfterMin: 70, reason: "No reason recorded" }),
    ]);
    // Nothing about the technician, prices or costs anywhere in the answer.
    const text = JSON.stringify(r);
    expect(text).not.toMatch(/Zebulon|Quickwrench|price|cost/i);

    const earlier = await request(adminApp).get(`/api/insurer/reports/monthly/${before}`).set(auth);
    expect(earlier.body).toMatchObject({ cases: 2, cancelled: 1, onTime: { count: 2, total: 2, pct: 100 }, arrival: { median: 20 } });
  });

  test("a month is written as 2026-11", async () => {
    const insurer = await makeInsurer();
    const { auth } = await portalFor(insurer);
    for (const bad of ["2026-13", "2026-1", "november"]) {
      const res = await request(adminApp).get(`/api/insurer/reports/monthly/${bad}`).set(auth);
      expect(res.status).toBe(400);
      expect(res.body.code).toBe("BAD_MONTH");
    }
  });

  test("the list of months: newest first, this month so far, from the contract's start", async () => {
    const insurer = await makeInsurer({ contractStart: day(-70) });
    await seedMonths(insurer);
    const { current, last, before } = monthKeys();
    const { auth } = await portalFor(insurer, { role: "viewer" });
    const res = await request(adminApp).get("/api/insurer/reports/monthly").set(auth);
    expect(res.status).toBe(200);
    const months = res.body.months;
    expect(months[0]).toMatchObject({ month: current, ready: false, cases: 0 });
    expect(months[1]).toMatchObject({ month: last, ready: true, cases: 6, onTimePct: 60, medianArrivalMin: 35 });
    expect(JSON.stringify(months)).not.toMatch(/rating/i);
    expect(months[2]).toMatchObject({ month: before, ready: true, cases: 2, onTimePct: 100 });
    expect(months.length).toBeLessThanOrEqual(24);
    // The list starts at the first case or the contract's start, whichever came first.
    expect(months[months.length - 1].month).toBe([day(-70).slice(0, 7), before].sort()[0]);
    expect(res.body).toMatchObject({
      promiseMinutes: 45,
      logo: "",
      can_change: false,
      settings: { enabled: false, recipients: [], language: "en" },
    });
  });
});

describe("Who may change the monthly report", () => {
  test("a viewer reads it but cannot change the settings or the logo", async () => {
    const insurer = await makeInsurer();
    const viewer = await portalFor(insurer, { role: "viewer" });
    const read = await request(adminApp).get("/api/insurer/reports/monthly").set(viewer.auth);
    expect(read.status).toBe(200);
    const save = await request(adminApp)
      .put("/api/insurer/reports/settings")
      .set(viewer.auth)
      .send({ enabled: true, language: "en", recipients: [{ email: "boss@insurer.test" }] });
    expect(save.status).toBe(403);
    const logo = await request(adminApp).put("/api/insurer/reports/logo").set(viewer.auth).send({ dataUrl: "data:image/png;base64,AAAA" });
    expect(logo.status).toBe(403);
    expect((await request(adminApp).delete("/api/insurer/reports/logo").set(viewer.auth)).status).toBe(403);
  });

  test("the owner chooses team logins and work emails; bad ones are refused; the change is in the history", async () => {
    const insurer = await makeInsurer();
    const other = await makeInsurer();
    const owner = await portalFor(insurer);
    const claims = await portalFor(insurer, { role: "staff", name: "Claims Example" });
    const outsider = await portalFor(other, { role: "staff", name: "Outsider Example" });

    const ok = await request(adminApp)
      .put("/api/insurer/reports/settings")
      .set(owner.auth)
      .send({
        enabled: true,
        language: "both",
        recipients: [{ user_id: String(claims.user._id) }, { email: "Finance@Insurer.test", name: "Finance" }, { email: "finance@insurer.test" }],
      });
    expect(ok.status).toBe(200);
    expect(ok.body.settings).toMatchObject({
      enabled: true,
      language: "both",
      recipients: [
        { user_id: String(claims.user._id), email: claims.email, name: "Claims Example" },
        { user_id: null, email: "finance@insurer.test", name: "Finance" },
      ],
    });

    const bad = (body) => request(adminApp).put("/api/insurer/reports/settings").set(owner.auth).send(body);
    expect((await bad({ enabled: true, language: "en", recipients: [{ email: "not an email" }] })).body.code).toBe("BAD_EMAIL");
    expect((await bad({ enabled: true, language: "en", recipients: [{ user_id: String(outsider.user._id) }] })).body.code).toBe("NOT_YOUR_LOGIN");
    expect((await bad({ enabled: true, language: "fr", recipients: [{ email: "a@insurer.test" }] })).body.code).toBe("BAD_LANGUAGE");
    const eleven = Array.from({ length: 11 }, (_, i) => ({ email: `p${i}@insurer.test` }));
    expect((await bad({ enabled: true, language: "en", recipients: eleven })).body.code).toBe("TOO_MANY");
    expect((await bad({ enabled: true, language: "en", recipients: [] })).body.code).toBe("NO_RECIPIENT");

    const stored = await Insurer.findById(insurer.id).lean();
    expect(stored.reportSettings.recipients).toHaveLength(2);
    const history = await InsurerAuditLog.find({ insurer_id: insurer.id, action: "account.report_settings" }).lean();
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({ group: "account", summary: "Changed the monthly report settings: sent by email each month" });
  });

  test("the logo: a PNG is taken; SVG, a picture claiming the wrong type and a big one are not", async () => {
    const insurer = await makeInsurer();
    const owner = await portalFor(insurer);
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(200, 1)]);
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    const put = (dataUrl) => request(adminApp).put("/api/insurer/reports/logo").set(owner.auth).send({ dataUrl });

    // A PNG sent as "image/jpeg" is stored as what its bytes are.
    const ok = await put(`data:image/jpeg;base64,${png.toString("base64")}`);
    expect(ok.status).toBe(200);
    expect(ok.body.logo).toBe(`data:image/png;base64,${png.toString("base64")}`);
    expect((await Insurer.findById(insurer.id).lean()).reportLogo).toBe(ok.body.logo);

    const asSvg = await put(`data:image/svg+xml;base64,${svg.toString("base64")}`);
    expect(asSvg.status).toBe(400);
    const fake = await put(`data:image/png;base64,${svg.toString("base64")}`);
    expect(fake.status).toBe(400);
    expect(fake.body.code).toBe("BAD_LOGO");
    const big = Buffer.concat([png.subarray(0, 8), Buffer.alloc(151 * 1024, 2)]);
    const tooBig = await put(`data:image/png;base64,${big.toString("base64")}`);
    expect(tooBig.status).toBe(400);
    expect(tooBig.body.code).toBe("LOGO_TOO_BIG");
    expect((await put("not a picture")).status).toBe(400);

    // The report carries it; removing it empties it.
    const { last } = monthKeys();
    const report = await request(adminApp).get(`/api/insurer/reports/monthly/${last}`).set(owner.auth);
    expect(report.body.insurer.logo).toBe(ok.body.logo);
    const removed = await request(adminApp).delete("/api/insurer/reports/logo").set(owner.auth);
    expect(removed.body.logo).toBe("");
    expect((await Insurer.findById(insurer.id).lean()).reportLogo).toBe("");
    const history = await InsurerAuditLog.find({ insurer_id: insurer.id, action: "account.report_logo" }).sort({ createdAt: 1 }).lean();
    expect(history.map((h) => h.summary)).toEqual([
      "Uploaded a logo for the monthly report",
      "Removed the logo from the monthly report",
    ]);
  });
});

describe("The month's cases as Excel", () => {
  test("one row per case, the late reason, and nothing about the technician", async () => {
    const insurer = await makeInsurer();
    await seedMonths(insurer);
    const { last } = monthKeys();
    const { auth } = await portalFor(insurer, { role: "viewer" });
    const res = await request(adminApp)
      .get(`/api/insurer/reports/monthly/${last}/cases.xlsx`)
      .set(auth)
      .buffer(true)
      .parse((r, cb) => {
        const chunks = [];
        r.on("data", (c) => chunks.push(c));
        r.on("end", () => cb(null, Buffer.concat(chunks)));
      });
    expect(res.status).toBe(200);
    expect(res.headers["content-disposition"]).toMatch(new RegExp(`cases-monthly-insurance-\\d+-${last}\\.xlsx`));
    const book = XLSX.read(res.body, { type: "buffer" });
    const rows = XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]], { header: 1 });
    expect(rows[0]).toEqual(expect.arrayContaining(["Case", "Area", "Minutes to arrive", "On time (within 45 min)", "Reason it ran late"]));
    expect(rows).toHaveLength(1 + 7);
    const all = JSON.stringify(rows);
    expect(all).not.toMatch(/Zebulon|Quickwrench|Technician|Price|Cost/i);
    const late = rows.find((row) => row.includes("Road closed near the car"));
    expect(late).toBeTruthy();
    expect(rows.find((row) => row.includes("No reason recorded"))).toBeTruthy();
    const logged = await InsurerAuditLog.findOne({ insurer_id: insurer.id, action: "export.monthly_cases" }).lean();
    expect(logged).toMatchObject({ group: "downloads", details: { month: last, rows: 7 } });
  });
});

describe("Sanad's office gives the reason a case ran late", () => {
  test("admins and dispatchers set it on an insurer's case; others cannot; the job page knows the promise", async () => {
    const insurer = await makeInsurer();
    const ids = await seedMonths(insurer);
    const id = String(ids.lateNoReason);

    const set = await request(adminApp).put(`/api/jobs/${id}`).set(dispatcher()).send({ insurer_late_reason: "  Tow partner's   wait " });
    expect(set.status).toBe(200);
    expect((await Job.findById(id).lean()).insurer.late_reason).toBe("Tow partner's wait");

    const tooLong = await request(adminApp).put(`/api/jobs/${id}`).set(admin()).send({ insurer_late_reason: "x".repeat(201) });
    expect(tooLong.status).toBe(400);
    const notAllowed = await request(adminApp).put(`/api/jobs/${id}`).set(coordinator()).send({ insurer_late_reason: "Because" });
    expect(notAllowed.status).toBe(403);

    const page = await request(adminApp).get(`/api/jobs/${id}`).set(dispatcher());
    expect(page.body.job.insurer).toMatchObject({ late_reason: "Tow partner's wait", promise_minutes: 45 });

    const { auth } = await portalFor(insurer, { role: "viewer" });
    const { last } = monthKeys();
    const report = await request(adminApp).get(`/api/insurer/reports/monthly/${last}`).set(auth);
    expect(report.body.lateCases.map((c) => c.reason)).toEqual(["Road closed near the car", "Tow partner's wait"]);

    // A job that is not an insurer's case has no such reason.
    const plain = await Job.collection.insertOne({
      clientName: "Walk-in Caller",
      clientMobileNumber: "+97450000777",
      issue: "Flat",
      location: "25.2854, 51.531",
      dateTime: new Date(),
      jobType: "Flat Tire",
      source: source._id,
      job_status: "pending",
      countryCode: "QA",
      createdAt: new Date(),
    });
    const refused = await request(adminApp).put(`/api/jobs/${plain.insertedId}`).set(admin()).send({ insurer_late_reason: "x" });
    expect(refused.status).toBe(400);
    expect(refused.body.code).toBe("NOT_INSURER_CASE");
  });
});

describe("The monthly email", () => {
  async function switchedOn(insurer, body = {}) {
    const owner = await portalFor(insurer);
    const res = await request(adminApp)
      .put("/api/insurer/reports/settings")
      .set(owner.auth)
      .send({ enabled: true, language: "en", recipients: [{ user_id: String(owner.user._id) }, { email: "head.claims@insurer.test", name: "Head of claims" }], ...body });
    expect(res.status).toBe(200);
    return owner;
  }

  test("on the 1st from 09:00 Qatar time, once, only for accounts that switched it on", async () => {
    const sent = [];
    mailer.__setTransport(async (message) => {
      sent.push(message);
      return { sent: true, id: `m-${sent.length}` };
    });
    process.env.INSURANCE_PORTAL_URL = "https://insurance.example.test/";
    const insurer = await makeInsurer();
    const quiet = await makeInsurer();
    const offAccount = await makeInsurer();
    await seedMonths(insurer);
    const owner = await switchedOn(insurer);
    await portalFor(quiet); // never switched on
    await switchedOn(offAccount);
    await request(adminApp).patch(`/api/insurers/${offAccount.id}`).set(admin()).send({ isActive: false });

    const { current, last } = monthKeys();
    const reportEvents = () => OutboxEvent.find({ type: OUTBOX_TYPES.INSURER_REPORT_EMAIL }).lean();

    // 08:59 on the 1st: not yet.
    expect(await monthly.runMonthlySend({ now: qatar(current, 1, 8, 59) })).toMatchObject({ month: null, emails: 0 });
    expect(await reportEvents()).toHaveLength(0);

    // 09:05: last month's report to both people of the one account that has it on.
    const first = await monthly.runMonthlySend({ now: qatar(current, 1, 9, 5) });
    expect(first).toMatchObject({ month: last, insurers: 1, emails: 2 });
    const events = await reportEvents();
    expect(events.map((e) => e.payload.to).sort()).toEqual(["head.claims@insurer.test", owner.email].sort());
    expect(events.every((e) => e.payload.insurer_id === insurer.id)).toBe(true);
    expect((await Insurer.findById(insurer.id).lean()).reportSettings.lastSentMonth).toBe(last);

    // Run again, on a second server, or the next day: nothing more.
    expect(await monthly.runMonthlySend({ now: qatar(current, 1, 9, 15) })).toMatchObject({ emails: 0 });
    expect(await monthly.runMonthlySend({ now: qatar(current, 2, 11, 0) })).toMatchObject({ emails: 0 });
    expect(await monthly.runMonthlySend({ now: qatar(current, 4, 11, 0) })).toMatchObject({ month: null });
    expect(await reportEvents()).toHaveLength(2);

    for (const e of events) expect(await runOutboxEventNow(e._id)).toBe(true);
    expect(sent).toHaveLength(2);
    const monthName = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(qatar(last, 15, 12));
    for (const m of sent) {
      expect(m.subject).toBe(`Sanad RSA: your roadside report for ${monthName}`);
      expect(m.html).toContain(`https://insurance.example.test/reports/monthly/${last}`);
      expect(m.text).toContain("Cases: 6");
      expect(m.text).toContain("Arrived on time: 60%");
      expect(m.text).toContain("Typical arrival: 35 min");
      // No case, plate, reason or technician in it, and no attachment.
      expect(`${m.text}${m.html}`).not.toMatch(/SAN-\d|Road closed|Zebulon|31000/);
      expect(m.attachments).toBeUndefined();
    }
    expect((await OutboxEvent.findById(events[0]._id).lean()).outcome).toBe("SENT");
  });

  test("Arabic or both languages; a switched-off login is skipped", async () => {
    const sent = [];
    mailer.__setTransport(async (message) => {
      sent.push(message);
      return { sent: true };
    });
    const insurer = await makeInsurer();
    const owner = await portalFor(insurer);
    const gone = await portalFor(insurer, { role: "staff", name: "Gone Example" });
    await request(adminApp)
      .put("/api/insurer/reports/settings")
      .set(owner.auth)
      .send({ enabled: true, language: "both", recipients: [{ user_id: String(owner.user._id) }, { user_id: String(gone.user._id) }] });
    await InsurerUser.updateOne({ _id: gone.user._id }, { $set: { isActive: false } });

    const { current } = monthKeys();
    const run = await monthly.runMonthlySend({ now: qatar(current, 1, 10, 0) });
    expect(run.emails).toBe(1);
    const [event] = await OutboxEvent.find({ type: OUTBOX_TYPES.INSURER_REPORT_EMAIL }).lean();
    expect(event.payload).toMatchObject({ to: owner.email, language: "both" });
    await runOutboxEventNow(event._id);
    expect(sent[0].subject).toMatch(/^Sanad RSA: your roadside report for .+ \| سند: تقرير المساعدة على الطريق لشهر /);
    expect(sent[0].html).toContain('dir="rtl"');
    expect(sent[0].html).toContain("?lang=ar");
  });

  test("with mail not set up, nothing is claimed or queued", async () => {
    const insurer = await makeInsurer();
    await switchedOn(insurer);
    const { current } = monthKeys();
    const run = await monthly.runMonthlySend({ now: qatar(current, 1, 9, 30) });
    expect(run).toMatchObject({ skipped: "NO_SENDER", emails: 0 });
    expect(await OutboxEvent.countDocuments({ type: OUTBOX_TYPES.INSURER_REPORT_EMAIL })).toBe(0);
    expect((await Insurer.findById(insurer.id).lean()).reportSettings.lastSentMonth).toBe("");
  });
});
