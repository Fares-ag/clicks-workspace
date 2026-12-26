/**
 * The driver's tracking link (22 Dec 2026).
 *
 *  - the every-minute scan makes one link and queues one "on the way" text
 *    for an insurer that texts its drivers; none when it does not, when the
 *    server's INSURER_TRACK_TEXTS is off, or for an old case;
 *  - the "arrived" text goes once, with the same link;
 *  - the public page hides the technician and every price;
 *  - the van shows only while on the way and when its position is at most
 *    5 minutes old;
 *  - an unknown, cancelled or ended link all get the same 404;
 *  - the rating: once, only when done, within 7 days, copied to the job only
 *    when the job has no rating;
 *  - the staff's "get a link" makes a new link and ends the old one;
 *  - the public routes have a rate limit and no credentials in CORS.
 * Every person, plate and company here is made up.
 */
const request = require("supertest");

const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const { adminToken, bearer } = require("../helpers/tokens");
const { seedAdmin, seedSource, seedTechnician, seedCustomer } = require("../helpers/seed");
const models = require("../../clicks-shared/models");
const registry = require("../../clicks-shared/services/countryRegistry");
const alerts = require("../../clicks-shared/services/insurerAlerts");
const track = require("../../clicks-shared/services/insurerTrackLinks");
const { runOutboxEventNow, OUTBOX_TYPES } = require("../../clicks-shared/services/outboxWorker");

const { Job, InsurerUser, InsurerTrackLink, InsurerAuditLog, OutboxEvent } = models;

const PASSWORD = "insurer-pass-1";
const LAT = 25.2854;
const LNG = 51.531;
const DISPATCHER_ID = "507f1f77bcf86cd799439022";
const DRIVER_PHONE = "+97450000777";
const ENDED = { message: "This link has ended." };

let adminApp;
let seq = 0;

const admin = () => bearer(adminToken("Super Admin"));
const dispatcher = () => bearer(adminToken("Job Dispatcher", DISPATCHER_ID));
const day = (offset) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
const ago = (minutes) => new Date(Date.now() - minutes * 60000);

async function makeInsurer({ texts = true, ...body } = {}) {
  seq += 1;
  const res = await request(adminApp)
    .post("/api/insurers")
    .set(admin())
    .send({
      name: `Track Insurance ${seq}`,
      hotline: "+974 4000 0100",
      responseTargetMinutes: 60,
      contractStart: day(-200),
      contractEnd: day(400),
      ...body,
    });
  expect(res.status).toBe(201);
  if (texts) {
    const on = await request(adminApp).patch(`/api/insurers/${res.body.insurer.id}`).set(admin()).send({ trackTextsEnabled: true });
    expect(on.status).toBe(200);
    expect(on.body.insurer.trackTextsEnabled).toBe(true);
  }
  return res.body.insurer;
}

async function portalFor(insurer, { role = "owner", name = "Aisha Example" } = {}) {
  seq += 1;
  const email = `track-${seq}@insurer.test`;
  const made = await request(adminApp)
    .post(`/api/insurers/${insurer.id}/users`)
    .set(admin())
    .send({ name, email, password: PASSWORD, role });
  expect(made.status).toBe(201);
  const user = await InsurerUser.findOne({ email });
  const res = await request(adminApp).post("/api/insurer/auth/login").send({ email, password: PASSWORD });
  expect(res.status).toBe(200);
  return { user, auth: bearer(res.body.accessToken) };
}

const car = (plate) => ({
  plate,
  policyNumber: `MP-${plate.replace(/\D/g, "")}`,
  holderName: "Khalid Example",
  holderPhone: "+974 5000 0142",
  make: "Toyota",
  model: "Land Cruiser",
  year: 2023,
  coverStart: day(-30),
  coverEnd: day(335),
});

/** An insurer, its owner, a covered car and an office-made case for it, with a technician. */
async function caseOnTheWay({ plate = "31 4827", insurer: given, texts = true, position = 0 } = {}) {
  const insurer = given || (await makeInsurer({ texts }));
  const portal = await portalFor(insurer);
  const added = await request(adminApp).post("/api/insurer/cars/import").set(portal.auth).send({ rows: [car(plate)] });
  expect(added.status).toBe(200);
  const source = await seedSource("Phone");
  const made = await request(adminApp)
    .post("/api/jobs")
    .set(dispatcher())
    .send({
      clientName: "Khalid Example",
      clientMobileNumber: DRIVER_PHONE,
      issue: "Flat tyre",
      location: `${LAT}, ${LNG}`,
      dateTime: new Date().toISOString(),
      jobType: "Flat Tire",
      price: 150,
      licensePlate: plate,
      source: String(source._id),
    });
  expect(made.status).toBe(201);
  const job = await Job.findOne({ "insurer.insurer_id": insurer.id }).sort({ createdAt: -1 });
  expect(job.insurer.covered).toBe(true);
  seq += 1;
  const technician = await seedTechnician({
    firstName: "Rashid",
    lastName: "Technicianson",
    email: `rashid-${seq}@tech.test`,
    phone: `+97455${String(100000 + seq)}`,
    currentLocation: { type: "Point", coordinates: [LNG + 0.05, LAT] },
    lastLocationAt: ago(position),
  });
  await Job.updateOne(
    { _id: job._id },
    {
      $set: {
        assignedTechnician: technician._id,
        job_status: "en_route",
        assigned_at: ago(6),
        accepted_at: ago(5),
        en_route_at: ago(1),
      },
    }
  );
  return { insurer, portal, job: await Job.findById(job._id), technician };
}

const textsOf = () => OutboxEvent.find({ type: OUTBOX_TYPES.INSURER_TRACK_SMS }).sort({ created_at: 1 }).lean();
const tokenIn = (message) => (String(message).match(/\/t\/([A-Za-z0-9_-]{22})/) || [])[1];

/** The case's link through the portal's own button (texts off or on). */
async function staffLink(portal, job) {
  const res = await request(adminApp).post(`/api/insurer/cases/${job._id}/track-link`).set(portal.auth);
  expect(res.status).toBe(201);
  return { url: res.body.link, token: tokenIn(res.body.link) };
}

const page = (token) => request(adminApp).get(`/api/track/${token}`);

/** Every key anywhere in a JSON value. */
function keysOf(value, out = []) {
  if (Array.isArray(value)) value.forEach((v) => keysOf(v, out));
  else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      out.push(k);
      keysOf(v, out);
    }
  }
  return out;
}

beforeAll(async () => {
  await connectTestDb();
  adminApp = require("../../clicks-admin-api/src/createApp").createAdminApp();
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
  alerts.useSmsSender(null);
  delete process.env.INSURANCE_PORTAL_URL;
  delete process.env.TRACK_LINK_BASE;
  delete process.env.INSURER_TRACK_TEXTS;
});

describe("The texts", () => {
  test("one link and one 'on the way' text for an insurer that texts its drivers", async () => {
    process.env.INSURANCE_PORTAL_URL = "https://portal.example.test/";
    const { insurer, job } = await caseOnTheWay();

    expect(await track.scanTrackTexts()).toEqual({ setOff: 1, arrived: 0 });
    expect(await track.scanTrackTexts()).toEqual({ setOff: 0, arrived: 0 });

    const links = await InsurerTrackLink.find({}).lean();
    expect(links).toHaveLength(1);
    expect(String(links[0].job_id)).toBe(String(job._id));
    expect(links[0].setOffTextAt).toBeTruthy();
    expect(links[0].lang).toBe("en");
    // Only the hash is kept, never the token.
    expect(links[0].tokenHash).toMatch(/^[0-9a-f]{64}$/);

    const texts = await textsOf();
    expect(texts).toHaveLength(1);
    expect(texts[0].payload.to).toBe(DRIVER_PHONE);
    expect(texts[0].payload.message).toMatch(
      new RegExp(
        `^${insurer.name}: help is on the way for your car 31 4827\\. See where the van is and when it arrives: https://portal\\.example\\.test/t/[A-Za-z0-9_-]{22}$`
      )
    );
    const token = tokenIn(texts[0].payload.message);
    expect(token).toHaveLength(22);
    expect(track.hashOf(token)).toBe(links[0].tokenHash);
    expect(JSON.stringify(links[0])).not.toContain(token);

    // Sent by the tech API's sender; the link is then taken out of the outbox.
    const sent = [];
    alerts.useSmsSender(async (to, message) => sent.push({ to, message }));
    expect(await runOutboxEventNow(texts[0]._id)).toBe(true);
    expect(sent).toEqual([{ to: DRIVER_PHONE, message: texts[0].payload.message }]);
    const after = await OutboxEvent.findById(texts[0]._id).lean();
    expect(after.outcome).toBe("SENT");
    expect(after.payload.message).not.toContain(token);
  });

  test("none when the insurer does not text, when the server switch is off, or for an old case", async () => {
    await caseOnTheWay({ texts: false });
    expect(await track.scanTrackTexts()).toEqual({ setOff: 0, arrived: 0 });
    expect(await InsurerTrackLink.countDocuments()).toBe(0);

    await clearCollections();
    await registry.seedQatarCountry();
    await seedAdmin();
    await seedAdmin({ _id: DISPATCHER_ID, role: "Job Dispatcher" });
    const { job } = await caseOnTheWay();
    process.env.INSURER_TRACK_TEXTS = "off";
    expect(await track.scanTrackTexts()).toEqual({ setOff: 0, arrived: 0 });
    delete process.env.INSURER_TRACK_TEXTS;

    // Set off four hours ago and not touched since: switching texts on never texts it.
    await Job.collection.updateOne({ _id: job._id }, { $set: { en_route_at: ago(240), updatedAt: ago(240) } });
    expect(await track.scanTrackTexts()).toEqual({ setOff: 0, arrived: 0 });
    expect(await textsOf()).toHaveLength(0);

    // A driver with no phone gets nothing.
    await Job.collection.updateOne({ _id: job._id }, { $set: { en_route_at: ago(1), updatedAt: new Date(), clientMobileNumber: "" } });
    expect(await track.scanTrackTexts()).toEqual({ setOff: 0, arrived: 0 });

    // A text queued before the switch went off is not sent once it is off.
    await Job.collection.updateOne({ _id: job._id }, { $set: { clientMobileNumber: DRIVER_PHONE } });
    expect(await track.scanTrackTexts()).toEqual({ setOff: 1, arrived: 0 });
    const [queued] = await textsOf();
    const sent = [];
    alerts.useSmsSender(async (to, message) => sent.push({ to, message }));
    process.env.INSURER_TRACK_TEXTS = "off";
    expect(await runOutboxEventNow(queued._id)).toBe(true);
    expect(sent).toHaveLength(0);
    expect((await OutboxEvent.findById(queued._id).lean()).outcome).toBe("TEXTS_OFF");
  });

  test("the 'arrived' text goes once, with the same link; Arabic for an Arabic app", async () => {
    const { job, insurer } = await caseOnTheWay();
    const customer = await seedCustomer({ app_language: "ar" });
    await Job.updateOne({ _id: job._id }, { $set: { customer_id: customer._id } });
    expect(await track.scanTrackTexts()).toEqual({ setOff: 1, arrived: 0 });

    await Job.updateOne({ _id: job._id }, { $set: { job_status: "arrived", arrived_at: new Date() } });
    expect(await track.scanTrackTexts()).toEqual({ setOff: 0, arrived: 1 });
    expect(await track.scanTrackTexts()).toEqual({ setOff: 0, arrived: 0 });
    await Job.updateOne({ _id: job._id }, { $set: { job_status: "in_progress", started_at: new Date() } });
    expect(await track.scanTrackTexts()).toEqual({ setOff: 0, arrived: 0 });

    const [setOff, arrived] = await textsOf();
    expect(setOff.payload.kind).toBe("set_off");
    expect(arrived.payload.kind).toBe("arrived");
    expect(setOff.payload.message).toBe(
      `${insurer.name}: المساعدة في الطريق إلى سيارتك ٣١ ٤٨٢٧. تابع السيارة وموعد الوصول: https://insurance.clicks.qa/t/${tokenIn(setOff.payload.message)}?lang=ar`
    );
    expect(arrived.payload.message).toMatch(new RegExp(`^${insurer.name}: وصل الفني إلى سيارتك\\.`));
    expect(tokenIn(arrived.payload.message)).toBe(tokenIn(setOff.payload.message));
    expect((await InsurerTrackLink.findOne({ job_id: job._id }).lean()).lang).toBe("ar");
  });

  test("a case that arrived before the scan saw it on the way gets only the 'arrived' text", async () => {
    const { job } = await caseOnTheWay();
    await Job.updateOne({ _id: job._id }, { $set: { job_status: "arrived", arrived_at: new Date() } });
    expect(await track.scanTrackTexts()).toEqual({ setOff: 0, arrived: 1 });
    const [only] = await textsOf();
    expect(only.payload.message).toMatch(/the technician has arrived at your car\. After the job, tell us how it went: /);
  });
});

describe("The page", () => {
  test("hides the technician, the driver and every price", async () => {
    const { portal, job, technician } = await caseOnTheWay();
    const { token } = await staffLink(portal, job);
    const res = await page(token);
    expect(res.status).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.body.state).toBe("on_the_way");
    expect(res.body.insurer).toEqual({ name: expect.stringMatching(/^Track Insurance/), logo: null, hotline: "+974 4000 0100" });
    expect(res.body.service).toEqual({ key: "Flat Tire", label: "Flat Tire" });
    expect(res.body.plate).toBe("31 4827");
    expect(res.body.steps.map((s) => s.key)).toEqual(["received", "assigned", "on_the_way", "arrived", "done"]);
    expect(res.body.steps.find((s) => s.key === "arrived").at).toBeNull();
    expect(res.body.car).toEqual({ lat: LAT, lng: LNG });
    expect(res.body.eta).toEqual({ minutes: expect.any(Number), at: expect.any(String) });
    expect(res.body.rating).toEqual({ given: false, scale: "0-10" });

    const text = JSON.stringify(res.body);
    expect(text).not.toMatch(/Rashid|Technicianson/);
    expect(text).not.toContain(technician.phone);
    expect(text).not.toContain(technician.email);
    expect(text).not.toContain(DRIVER_PHONE);
    expect(text).not.toContain("Khalid");
    expect(text).not.toContain("150");
    const keys = keysOf(res.body).map((k) => k.toLowerCase());
    expect(keys.filter((k) => /price|cost|amount|fee|paid|payment|technician|phone|name_?ar/.test(k))).toEqual([]);
    expect(Object.keys(res.body).sort()).toEqual(
      ["car", "eta", "insurer", "lang", "now", "plate", "rating", "service", "state", "steps", "van"].sort()
    );
    expect(Object.keys(res.body.van).sort()).toEqual(["at", "lat", "lng"]);
  });

  test("the van shows only while on the way and when its position is at most 5 minutes old", async () => {
    const { portal, job, technician } = await caseOnTheWay({ position: 0 });
    const { token } = await staffLink(portal, job);
    expect((await page(token)).body.van).toMatchObject({ lat: LAT, lng: LNG + 0.05 });

    await models.Technician.updateOne({ _id: technician._id }, { $set: { lastLocationAt: ago(4) } });
    expect((await page(token)).body.van).not.toBeNull();
    await models.Technician.updateOne({ _id: technician._id }, { $set: { lastLocationAt: ago(6) } });
    const stale = await page(token);
    expect(stale.body.van).toBeNull();
    expect(stale.body.eta).toBeNull();

    // Still on the way before set-off: no van.
    await models.Technician.updateOne({ _id: technician._id }, { $set: { lastLocationAt: new Date() } });
    await Job.updateOne({ _id: job._id }, { $set: { job_status: "accepted" } });
    const waiting = await page(token);
    expect(waiting.body.state).toBe("received");
    expect(waiting.body.van).toBeNull();

    // Arrived: the van stops at once.
    await Job.updateOne({ _id: job._id }, { $set: { job_status: "arrived", arrived_at: new Date() } });
    const there = await page(token);
    expect(there.body.state).toBe("arrived");
    expect(there.body.van).toBeNull();
    expect(there.body.eta).toBeNull();
    expect(there.body.steps.find((s) => s.key === "arrived").at).toBeTruthy();
  });

  test("an unknown, cancelled or ended link all get the same 404", async () => {
    const { portal, job } = await caseOnTheWay();
    const { token } = await staffLink(portal, job);
    expect((await page(token)).status).toBe(200);

    for (const wrong of ["AAAAAAAAAAAAAAAAAAAAAA", "short", "x".repeat(200)]) {
      const res = await page(wrong);
      expect(res.status).toBe(404);
      expect(res.body).toEqual(ENDED);
    }

    // Done 8 days ago: ended.
    await Job.updateOne({ _id: job._id }, { $set: { job_status: "completed", completed_at: new Date(Date.now() - 8 * 86400000) } });
    const old = await page(token);
    expect(old.status).toBe(404);
    expect(old.body).toEqual(ENDED);

    // Done 6 days ago: still open, "done".
    await Job.updateOne({ _id: job._id }, { $set: { completed_at: new Date(Date.now() - 6 * 86400000) } });
    expect((await page(token)).body.state).toBe("done");

    // Cancelled: ended at once.
    await Job.updateOne({ _id: job._id }, { $set: { job_status: "cancelled", cancelled_at: new Date() } });
    const cancelled = await page(token);
    expect(cancelled.status).toBe(404);
    expect(cancelled.body).toEqual(ENDED);
    expect((await request(adminApp).post(`/api/track/${token}/rating`).send({ stars: 5 })).body).toEqual(ENDED);
  });
});

describe("The rating", () => {
  test("once, only when done, copied to the job when it has no rating", async () => {
    const { portal, job } = await caseOnTheWay();
    const { token } = await staffLink(portal, job);
    const rate = (body) => request(adminApp).post(`/api/track/${token}/rating`).send(body);

    const early = await rate({ stars: 5 });
    expect(early.status).toBe(409);
    expect(early.body.code).toBe("NOT_DONE");

    await Job.updateOne({ _id: job._id }, { $set: { job_status: "completed", completed_at: new Date(), arrived_at: ago(10) } });
    expect((await rate({ stars: 6 })).status).toBe(400);
    expect((await rate({ stars: 0 })).status).toBe(400);
    expect((await rate({ stars: 4, tags: ["quick", "rude"] })).status).toBe(400);
    expect((await rate({ stars: 4, comment: "x".repeat(501) })).status).toBe(400);

    const ok = await rate({ stars: 4, tags: ["quick", "polite", "quick"], comment: "  Fast and kind  " });
    expect(ok.status).toBe(201);
    expect(ok.body).toMatchObject({ rating: { given: true }, copied_to_job: true });
    const link = await InsurerTrackLink.findOne({ job_id: job._id }).lean();
    expect(link.rating).toMatchObject({ stars: 4, tags: ["quick", "polite"], comment: "Fast and kind" });
    const rated = await Job.findById(job._id).lean();
    expect(rated.rating).toBe(4);
    expect(rated.rating_description).toBe("Fast and kind");
    // rated_at set: the customer app's own 24-hour edit window starts from here.
    expect(rated.rated_at).toBeTruthy();

    const again = await rate({ stars: 1 });
    expect(again.status).toBe(409);
    expect(again.body.code).toBe("ALREADY_RATED");
    expect((await page(token)).body.rating).toEqual({ given: true, scale: "0-10" });
    expect((await Job.findById(job._id).lean()).rating).toBe(4);
  });

  test("a job the driver already rated in the app keeps its rating", async () => {
    const { portal, job } = await caseOnTheWay();
    const { token } = await staffLink(portal, job);
    const appRatedAt = ago(30);
    await Job.updateOne(
      { _id: job._id },
      { $set: { job_status: "completed", completed_at: ago(40), rating: 2, rating_description: "From the app", rated_at: appRatedAt } }
    );
    const res = await request(adminApp).post(`/api/track/${token}/rating`).send({ stars: 5, tags: ["careful"] });
    expect(res.status).toBe(201);
    expect(res.body.copied_to_job).toBe(false);
    const kept = await Job.findById(job._id).lean();
    expect(kept).toMatchObject({ rating: 2, rating_description: "From the app" });
    expect(new Date(kept.rated_at).getTime()).toBe(appRatedAt.getTime());
    expect((await InsurerTrackLink.findOne({ job_id: job._id }).lean()).rating.stars).toBe(5);
  });

  test("not after 7 days", async () => {
    const { portal, job } = await caseOnTheWay();
    const { token } = await staffLink(portal, job);
    await Job.updateOne({ _id: job._id }, { $set: { job_status: "completed", completed_at: new Date(Date.now() - 7 * 86400000 - 60000) } });
    const res = await request(adminApp).post(`/api/track/${token}/rating`).send({ stars: 5 });
    expect(res.status).toBe(404);
    expect(res.body).toEqual(ENDED);
  });
});

describe("The portal", () => {
  test("'get a link' makes a new link, ends the old one, and is in the history; the case says when it was texted", async () => {
    const { portal, job, insurer } = await caseOnTheWay();
    const before = await request(adminApp).get(`/api/insurer/cases/${job._id}`).set(portal.auth);
    expect(before.status).toBe(200);
    expect(before.body.case.trackLink).toMatchObject({ sentAt: null });

    expect(await track.scanTrackTexts()).toEqual({ setOff: 1, arrived: 0 });
    const texted = tokenIn((await textsOf())[0].payload.message);
    expect((await page(texted)).status).toBe(200);
    const detail = await request(adminApp).get(`/api/insurer/cases/${job._id}`).set(portal.auth);
    expect(detail.body.case.trackLink.sentAt).toBeTruthy();
    expect(JSON.stringify(detail.body)).not.toContain(texted);

    const first = await staffLink(portal, job);
    expect(first.url).toBe(`https://insurance.clicks.qa/t/${first.token}`);
    expect(first.token).not.toBe(texted);
    expect((await page(texted)).status).toBe(404);
    expect((await page(first.token)).status).toBe(200);

    const second = await staffLink(portal, job);
    expect((await page(first.token)).status).toBe(404);
    expect((await page(second.token)).status).toBe(200);
    expect(await InsurerTrackLink.countDocuments()).toBe(1);

    // The text queued before the new link is not sent with the old one.
    const sent = [];
    alerts.useSmsSender(async (to, message) => sent.push({ to, message }));
    const [old] = await textsOf();
    expect(await runOutboxEventNow(old._id)).toBe(true);
    expect(sent).toHaveLength(0);
    expect((await OutboxEvent.findById(old._id).lean()).outcome).toBe("LINK_CHANGED");

    const history = await InsurerAuditLog.find({ insurer_id: insurer.id, action: "cases.track_link" }).lean();
    expect(history).toHaveLength(2);
    expect(history[0].summary).toBe(`Got a new tracking link for case ${job.insurer.caseNumber} to send the driver`);

    // A viewer may not; another insurer's login cannot find the case.
    const viewer = await portalFor(insurer, { role: "viewer", name: "Mona Example" });
    expect((await request(adminApp).post(`/api/insurer/cases/${job._id}/track-link`).set(viewer.auth)).status).toBe(403);
    const stranger = await portalFor(await makeInsurer(), { name: "Sara Example" });
    expect((await request(adminApp).post(`/api/insurer/cases/${job._id}/track-link`).set(stranger.auth)).status).toBe(404);

    // A cancelled case has no link to give.
    await Job.updateOne({ _id: job._id }, { $set: { job_status: "cancelled", cancelled_at: new Date() } });
    const refused = await request(adminApp).post(`/api/insurer/cases/${job._id}/track-link`).set(portal.auth);
    expect(refused.status).toBe(409);
    expect(refused.body.code).toBe("CANCELLED");
  });

  test("TRACK_LINK_BASE sets where the link points", async () => {
    process.env.TRACK_LINK_BASE = "https://track.example.test";
    const { portal, job } = await caseOnTheWay();
    const res = await request(adminApp).post(`/api/insurer/cases/${job._id}/track-link`).set(portal.auth);
    expect(res.status).toBe(201);
    expect(res.body.link).toMatch(/^https:\/\/track\.example\.test\/[A-Za-z0-9_-]{22}$/);
    expect((await page(res.body.link.split("/").pop())).status).toBe(200);
  });
});

describe("The public routes", () => {
  test("same origins as the portal, never with credentials", async () => {
    const origin = "http://localhost:5173";
    const res = await request(adminApp).get("/api/track/AAAAAAAAAAAAAAAAAAAAAA").set("Origin", origin);
    expect(res.status).toBe(404);
    expect(res.headers["access-control-allow-origin"]).toBe(origin);
    expect(res.headers["access-control-allow-credentials"]).toBeUndefined();
    const pre = await request(adminApp)
      .options("/api/track/AAAAAAAAAAAAAAAAAAAAAA/rating")
      .set("Origin", origin)
      .set("Access-Control-Request-Method", "POST")
      .set("Access-Control-Request-Headers", "content-type");
    expect(pre.status).toBe(204);
    expect(pre.headers["access-control-allow-credentials"]).toBeUndefined();
    // The portal's own API keeps its credentials.
    const portal = await request(adminApp).post("/api/insurer/auth/login").set("Origin", origin).send({});
    expect(portal.headers["access-control-allow-credentials"]).toBe("true");
    const stranger = await request(adminApp).get("/api/track/AAAAAAAAAAAAAAAAAAAAAA").set("Origin", "https://evil.example");
    expect(stranger.headers["access-control-allow-origin"]).toBeUndefined();
  });

  test("a rate limit per address", async () => {
    process.env.TRACK_RATE_LIMIT_IN_TESTS = "on";
    process.env.TRACK_RATE_LIMIT_MAX = "3";
    try {
      const codes = [];
      for (let i = 0; i < 4; i += 1) codes.push((await page("BBBBBBBBBBBBBBBBBBBBBB")).status);
      expect(codes).toEqual([404, 404, 404, 429]);
      const limited = await page("BBBBBBBBBBBBBBBBBBBBBB");
      expect(limited.body.code).toBe("TOO_MANY");
      expect(limited.headers["ratelimit-limit"] || limited.headers["ratelimit-policy"]).toBeTruthy();
    } finally {
      delete process.env.TRACK_RATE_LIMIT_IN_TESTS;
      delete process.env.TRACK_RATE_LIMIT_MAX;
    }
  });
});
