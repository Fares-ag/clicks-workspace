/**
 * Private links to the insurance portal's demo (22 Dec 2026).
 *
 *  - a full admin makes a link; the raw link is shown once, never again;
 *  - the list carries no token and no hash;
 *  - a live link opens the demo and is counted; an ended, revoked or unknown
 *    link answers only { valid: false };
 *  - office staff below full admin, and nobody signed out, can make or list links.
 * Every name here is made up.
 */
const request = require("supertest");

const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const { adminToken, bearer } = require("../helpers/tokens");
const { seedAdmin } = require("../helpers/seed");
const models = require("../../clicks-shared/models");
const registry = require("../../clicks-shared/services/countryRegistry");

const { InsurerDemoLink } = models;
const DISPATCHER_ID = "507f1f77bcf86cd799439022";
const QATAR_ADMIN_ID = "507f1f77bcf86cd799439033";

let adminApp;
const admin = () => bearer(adminToken("Super Admin"));
const qatarAdmin = () => bearer(adminToken("Admin", QATAR_ADMIN_ID));
const dispatcher = () => bearer(adminToken("Job Dispatcher", DISPATCHER_ID));

const tokenOf = (link) => link.split("#")[1];

async function makeLink(body = { label: "Example Insurance, Mr Example", days: 14 }, as = admin()) {
  const res = await request(adminApp).post("/api/insurers/demo-links").set(as).send(body);
  expect(res.status).toBe(201);
  return res.body;
}

const open = (token) => request(adminApp).post("/api/insurer/demo/open").send({ token });

beforeAll(async () => {
  await connectTestDb();
  delete process.env.INSURANCE_PORTAL_URL;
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
  await seedAdmin({ _id: QATAR_ADMIN_ID, role: "Admin" });
  await seedAdmin({ _id: DISPATCHER_ID, role: "Job Dispatcher" });
});

describe("Demo links: admin side", () => {
  test("a full admin makes a link; it is shown once and only its hash is kept", async () => {
    const body = await makeLink();
    expect(body.link).toMatch(/^https:\/\/insurance\.clicks\.qa\/demo#[A-Za-z0-9_-]{43}$/);
    expect(body.demoLink).toMatchObject({ label: "Example Insurance, Mr Example", opens: 0, status: "live", revokedAt: null });
    const days = (new Date(body.demoLink.expiresAt) - Date.now()) / 86400000;
    expect(days).toBeGreaterThan(13.9);
    expect(days).toBeLessThan(14.1);

    const row = await InsurerDemoLink.findById(body.demoLink.id).select("+tokenHash").lean();
    const hash = require("crypto").createHash("sha256").update(tokenOf(body.link)).digest("hex");
    expect(row.tokenHash).toBe(hash);
    expect(JSON.stringify(body)).not.toContain(hash);
    expect(JSON.stringify(row)).not.toContain(tokenOf(body.link));
  });

  test("days default to 30 and must be 1 to 90; a label is needed and at most 120 characters", async () => {
    const body = await makeLink({ label: "Default length" });
    const days = (new Date(body.demoLink.expiresAt) - Date.now()) / 86400000;
    expect(Math.round(days)).toBe(30);

    for (const bad of [0, 91, 2.5, "ten", { $gt: 1 }]) {
      const res = await request(adminApp).post("/api/insurers/demo-links").set(admin()).send({ label: "X", days: bad });
      expect(res.status).toBe(400);
    }
    expect((await request(adminApp).post("/api/insurers/demo-links").set(admin()).send({ label: "  ", days: 5 })).status).toBe(400);
    expect((await request(adminApp).post("/api/insurers/demo-links").set(admin()).send({ label: "x".repeat(121) })).status).toBe(400);
    expect((await request(adminApp).post("/api/insurers/demo-links").set(admin()).send({ label: "x".repeat(120), days: 90 })).status).toBe(201);
  });

  test("the list shows every link without a token or hash, newest first", async () => {
    const first = await makeLink({ label: "First" });
    const second = await makeLink({ label: "Second" }, qatarAdmin());
    const res = await request(adminApp).get("/api/insurers/demo-links").set(qatarAdmin());
    expect(res.status).toBe(200);
    expect(res.body.links.map((l) => l.label)).toEqual(["Second", "First"]);
    const text = JSON.stringify(res.body);
    for (const made of [first, second]) {
      const token = tokenOf(made.link);
      const hash = require("crypto").createHash("sha256").update(token).digest("hex");
      expect(text).not.toContain(token);
      expect(text).not.toContain(hash);
    }
    expect(text).not.toContain("tokenHash");
    expect(res.body.links[0].createdBy).toBe("Admin Tester");
  });

  test("office staff below full admin, and nobody signed out, are refused", async () => {
    expect((await request(adminApp).get("/api/insurers/demo-links").set(dispatcher())).status).toBe(403);
    expect((await request(adminApp).post("/api/insurers/demo-links").set(dispatcher()).send({ label: "X" })).status).toBe(403);
    const made = await makeLink();
    expect((await request(adminApp).post(`/api/insurers/demo-links/${made.demoLink.id}/revoke`).set(dispatcher())).status).toBe(403);
    expect((await request(adminApp).get("/api/insurers/demo-links")).status).toBe(401);
    expect((await request(adminApp).post("/api/insurers/demo-links").send({ label: "X" })).status).toBe(401);
    expect(await InsurerDemoLink.countDocuments({})).toBe(1);
  });

  test("an insurer login's token cannot make links", async () => {
    const insurerToken = bearer(adminToken("insurer"));
    expect((await request(adminApp).get("/api/insurers/demo-links").set(insurerToken)).status).toBe(403);
  });
});

describe("Demo links: opening the demo", () => {
  test("a live link opens and is counted; the answer is { valid: true } and nothing else", async () => {
    const made = await makeLink();
    const res = await open(tokenOf(made.link));
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ valid: true });
    expect(res.headers["cache-control"]).toBe("no-store");
    await open(tokenOf(made.link));
    const list = await request(adminApp).get("/api/insurers/demo-links").set(admin());
    expect(list.body.links[0].opens).toBe(2);
    expect(list.body.links[0].lastOpenedAt).toBeTruthy();
  });

  test("an ended link answers { valid: false } and is not counted", async () => {
    const made = await makeLink();
    await InsurerDemoLink.updateOne({ _id: made.demoLink.id }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    const res = await open(tokenOf(made.link));
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ valid: false });
    const row = await InsurerDemoLink.findById(made.demoLink.id).lean();
    expect(row.opens).toBe(0);
    const list = await request(adminApp).get("/api/insurers/demo-links").set(admin());
    expect(list.body.links[0].status).toBe("ended");
  });

  test("a revoked link answers { valid: false }; revoking twice keeps the first time", async () => {
    const made = await makeLink();
    expect((await open(tokenOf(made.link))).body).toEqual({ valid: true });
    const revoked = await request(adminApp).post(`/api/insurers/demo-links/${made.demoLink.id}/revoke`).set(admin());
    expect(revoked.status).toBe(200);
    expect(revoked.body.demoLink.status).toBe("revoked");
    const firstTime = revoked.body.demoLink.revokedAt;
    const again = await request(adminApp).post(`/api/insurers/demo-links/${made.demoLink.id}/revoke`).set(admin());
    expect(again.body.demoLink.revokedAt).toBe(firstTime);
    expect(JSON.stringify(revoked.body)).not.toContain("tokenHash");
    const res = await open(tokenOf(made.link));
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ valid: false });
    expect((await request(adminApp).post("/api/insurers/demo-links/507f1f77bcf86cd799439099/revoke").set(admin())).status).toBe(404);
  });

  test("an unknown, empty or odd token answers { valid: false } the same way", async () => {
    await makeLink();
    for (const token of ["not-a-real-token-at-all-0000000000000000000", "", undefined, ["a"], 12345]) {
      const res = await request(adminApp).post("/api/insurer/demo/open").send({ token });
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ valid: false });
    }
    // A query operator never reaches the lookup: the app's sanitizer refuses it, or it is read as text.
    const operator = await request(adminApp).post("/api/insurer/demo/open").send({ token: { $ne: "" } });
    expect(operator.body.valid).not.toBe(true);
    const row = await InsurerDemoLink.findOne({}).lean();
    expect(row.opens).toBe(0);
  });

  test("the link uses INSURANCE_PORTAL_URL when it is set", async () => {
    process.env.INSURANCE_PORTAL_URL = "https://portal.example.test/";
    try {
      const made = await makeLink();
      expect(made.link.startsWith("https://portal.example.test/demo#")).toBe(true);
    } finally {
      delete process.env.INSURANCE_PORTAL_URL;
    }
  });
});
