/**
 * Sanad Finance, the finance team's phone app (10 Dec 2026):
 *  - staying signed in: the app asks for a refresh token, the website does not;
 *    a password reset ends every sign-in made before;
 *  - the phones that get finance alerts, each person's own;
 *  - the Home's money request steps (asked, approved, sent, settled);
 *  - the alert pushes: new money requests, Fawran package sales, refunds.
 * Firebase is never called: the sender is a stub that records each message.
 */
const request = require("supertest");
const mongoose = require("mongoose");
const jwt = require("../../clicks-admin-api/node_modules/jsonwebtoken");

jest.mock("../../clicks-admin-api/src/utils/techApiNotify", () => ({
  postToTechApi: jest.fn(async () => true),
}));
const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const { seedFinanceUser, seedTechnician } = require("../helpers/seed");
const { adminToken, bearer } = require("../helpers/tokens");
const {
  Admin,
  CustomerSubscription,
  FinanceDevice,
  FinancePushState,
  FinanceUser,
  Job,
  MoneyRequest,
  Refund,
  TechnicianSettlement,
} = require("../../clicks-shared/models");
const registry = require("../../clicks-shared/services/countryRegistry");
const watcher = require("../../clicks-admin-api/src/services/financeAlertWatcher");

const SUPER_ID = "507f1f77bcf86cd799439011";
const PASSWORD = "finance-app-pass";
const TOKEN_A = "fcm-finance-aaaaaaaaaaaaaaaa-0001";
const TOKEN_B = "fcm-finance-bbbbbbbbbbbbbbbb-0002";
const TOKEN_C = "fcm-finance-cccccccccccccccc-0003";
const HOUR = 3600 * 1000;

let app;

beforeAll(async () => {
  await connectTestDb();
  app = require("../../clicks-admin-api/src/createApp").createAdminApp();
});

afterAll(async () => {
  await disconnectTestDb();
});

beforeEach(async () => {
  await clearCollections();
  registry.clearCountryCache();
  await registry.seedQatarCountry();
  registry.clearCountryCache();
});

async function signIn(user, body = {}) {
  const res = await request(app)
    .post("/api/finance/auth/login")
    .send({ email: user.email, password: PASSWORD, ...body });
  expect(res.status).toBe(200);
  return res.body;
}

const auth = (token) => ({ Authorization: `Bearer ${token}` });

async function financeUser(role = "operator", extra = {}) {
  const user = await seedFinanceUser(PASSWORD, { role });
  if (Object.keys(extra).length) await FinanceUser.updateOne({ _id: user._id }, { $set: extra });
  return user;
}

let techSeq = 0;
async function technician(firstName, lastName) {
  techSeq += 1;
  return seedTechnician({
    firstName,
    lastName,
    email: `tech-app-${techSeq}-${Date.now()}@test.local`,
    phone: `+9745550${String(techSeq).padStart(4, "0")}`,
  });
}

describe("staying signed in", () => {
  test("the website gets no refresh token; the app asks for one and trades it for a new pair", async () => {
    const user = await financeUser();
    const website = await signIn(user);
    expect(website.accessToken).toEqual(expect.any(String));
    expect(website).not.toHaveProperty("refreshToken");

    const phone = await signIn(user, { keep_signed_in: true });
    expect(phone.refreshToken).toEqual(expect.any(String));
    expect(jwt.decode(phone.refreshToken)).toMatchObject({ id: String(user._id), typ: "finance_refresh", sv: 0 });

    const renewed = await request(app).post("/api/finance/auth/refresh").send({ refreshToken: phone.refreshToken });
    expect(renewed.status).toBe(200);
    expect(renewed.body).toEqual({ accessToken: expect.any(String), refreshToken: expect.any(String) });
    const me = await request(app).get("/api/finance/me").set(auth(renewed.body.accessToken));
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe(user.email);
  });

  test("a refresh token is never an access token, and an access token never refreshes", async () => {
    const user = await financeUser();
    const phone = await signIn(user, { keep_signed_in: true });
    const asAccess = await request(app).get("/api/finance/me").set(auth(phone.refreshToken));
    expect(asAccess.status).toBe(403);

    const asRefresh = await request(app).post("/api/finance/auth/refresh").send({ refreshToken: phone.accessToken });
    expect(asRefresh.status).toBe(401);
    for (const body of [{}, { refreshToken: "" }, { refreshToken: "nonsense" }, { refreshToken: { a: 1 } }]) {
      const res = await request(app).post("/api/finance/auth/refresh").send(body);
      expect(res.status).toBe(401);
    }
    // A forged one with another secret.
    const forged = jwt.sign({ id: String(user._id), typ: "finance_refresh", sv: 0 }, "not-the-secret");
    expect((await request(app).post("/api/finance/auth/refresh").send({ refreshToken: forged })).status).toBe(401);
  });

  test("a password reset ends every earlier sign-in, on the website and on phones", async () => {
    await Admin.create({
      _id: SUPER_ID,
      firstName: "Head",
      lastName: "Office",
      role: "Super Admin",
      email: "super@test.local",
      phone: "+97466600001",
      password: "x".repeat(20),
      isActive: true,
      countryCode: "QA",
    });
    const user = await financeUser();
    const website = await signIn(user);
    const phone = await signIn(user, { keep_signed_in: true });

    const reset = await request(app)
      .post(`/api/finance-users/${user._id}/reset-password`)
      .set(bearer(adminToken("Super Admin", SUPER_ID)))
      .send({ password: "a-new-password" });
    expect(reset.status).toBe(200);
    expect((await FinanceUser.findById(user._id).lean()).sessionVersion).toBe(1);

    const old = await request(app).get("/api/finance/me").set(auth(website.accessToken));
    expect(old.status).toBe(401);
    expect(old.body.code).toBe("SESSION_ENDED");
    const oldRefresh = await request(app).post("/api/finance/auth/refresh").send({ refreshToken: phone.refreshToken });
    expect(oldRefresh.status).toBe(401);
    expect(oldRefresh.body.code).toBe("SESSION_ENDED");

    const again = await request(app)
      .post("/api/finance/auth/login")
      .send({ email: user.email, password: "a-new-password", keep_signed_in: true });
    expect(again.status).toBe(200);
    expect((await request(app).get("/api/finance/me").set(auth(again.body.accessToken))).status).toBe(200);
    expect((await request(app).post("/api/finance/auth/refresh").send({ refreshToken: again.body.refreshToken })).status).toBe(200);
  });

  test("a switched-off account cannot refresh", async () => {
    const user = await financeUser();
    const phone = await signIn(user, { keep_signed_in: true });
    await FinanceUser.updateOne({ _id: user._id }, { $set: { isActive: false } });
    const res = await request(app).post("/api/finance/auth/refresh").send({ refreshToken: phone.refreshToken });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe("ACCOUNT_INACTIVE");
  });
});

describe("finance phones", () => {
  const register = (token, headers, extra = {}) =>
    request(app)
      .post("/api/finance/devices")
      .set(headers)
      .send({ token, platform: "android", model: "Galaxy A16", appVersion: "1.0.0", ...extra });

  test("a finance sign-in is needed", async () => {
    const id = "507f1f77bcf86cd799439099";
    for (const [method, path] of [
      ["get", "/api/finance/devices"],
      ["post", "/api/finance/devices"],
      ["patch", `/api/finance/devices/${id}/prefs`],
      ["delete", `/api/finance/devices/${id}`],
    ]) {
      expect([path, (await request(app)[method](path)).status]).toEqual([path, 401]);
      expect([path, (await request(app)[method](path).set(bearer(adminToken("Super Admin")))).status]).toEqual([path, 403]);
    }
  });

  test("register, register again, alerts and language, and a token that moves to someone else", async () => {
    const mona = await financeUser("admin");
    const huda = await financeUser();
    const asMona = auth((await signIn(mona)).accessToken);
    const asHuda = auth((await signIn(huda)).accessToken);

    const first = await register(TOKEN_A, asMona, { language: "ar" });
    expect(first.status).toBe(201);
    expect(first.body).toEqual({
      id: expect.any(String),
      platform: "android",
      model: "Galaxy A16",
      app_version: "1.0.0",
      language: "ar",
      token_end: TOKEN_A.slice(-6),
      prefs: { money_requests: true, package_sales: true, refunds: true },
      last_seen_at: expect.any(String),
      created_at: expect.any(String),
    });
    expect(JSON.stringify(first.body)).not.toContain(TOKEN_A);
    const again = await register(TOKEN_A, asMona, { appVersion: "1.0.1", language: "ar" });
    expect(again.status).toBe(200);
    expect(again.body).toMatchObject({ id: first.body.id, app_version: "1.0.1" });

    expect((await register(TOKEN_B, asMona, { platform: "windows" })).status).toBe(400);
    expect((await register(TOKEN_B, asMona, { language: "fr" })).status).toBe(400);
    expect((await register("short", asMona)).status).toBe(400);

    const prefs = await request(app)
      .patch(`/api/finance/devices/${first.body.id}/prefs`)
      .set(asMona)
      .send({ refunds: false, language: "en" });
    expect(prefs.status).toBe(200);
    expect(prefs.body).toMatchObject({ language: "en", prefs: { money_requests: true, package_sales: true, refunds: false } });
    expect((await request(app).patch(`/api/finance/devices/${first.body.id}/prefs`).set(asMona).send({ refunds: "no" })).status).toBe(400);
    expect((await request(app).patch(`/api/finance/devices/${first.body.id}/prefs`).set(asMona).send({})).status).toBe(400);
    // Huda cannot touch Mona's phone.
    expect((await request(app).patch(`/api/finance/devices/${first.body.id}/prefs`).set(asHuda).send({ refunds: true })).status).toBe(404);
    expect((await request(app).delete(`/api/finance/devices/${first.body.id}`).set(asHuda)).status).toBe(404);

    // The same phone signed in by Huda moves to her, with every alert on again.
    const moved = await register(TOKEN_A, asHuda);
    expect(moved.status).toBe(200);
    expect(moved.body).toMatchObject({ id: first.body.id, prefs: { refunds: true }, language: "en" });
    expect((await request(app).get("/api/finance/devices").set(asMona)).body.devices).toEqual([]);
    expect((await request(app).get("/api/finance/devices").set(asHuda)).body.devices).toHaveLength(1);

    const removed = await request(app).delete(`/api/finance/devices/${first.body.id}`).set(asHuda);
    expect(removed.status).toBe(200);
    expect(await FinanceDevice.countDocuments()).toBe(0);
  });
});

describe("the Home's money request steps", () => {
  test("asked, approved, sent (not on a closed settlement yet) and settled this month", async () => {
    const user = await financeUser();
    const headers = auth((await signIn(user)).accessToken);
    const tech = await technician("Khalid", "Hassan");
    const month = new Date(Date.now() + 3 * HOUR).toISOString().slice(0, 7);
    const [open, closed] = await TechnicianSettlement.create([
      { technician_id: tech._id, number: 1, period_from: `${month}-01`, period_to: `${month}-28`, status: "draft" },
      { technician_id: tech._id, number: 2, period_from: "2026-01-01", period_to: "2026-01-31", status: "closed" },
    ]);
    const base = { technician_id: tech._id, purpose: "job_part" };
    await MoneyRequest.insertMany([
      { ...base, number: 1, status: "waiting", amount_requested: 350 },
      { ...base, number: 2, status: "waiting", amount_requested: 600 },
      { ...base, number: 3, status: "approved", amount_requested: 300, amount_approved: 290 },
      { ...base, number: 4, status: "sent", amount_requested: 200, amount_sent: 200, sent_date: `${month}-02`, settlement_id: open._id },
      { ...base, number: 5, status: "sent", amount_requested: 100, amount_sent: 100, sent_date: `${month}-02` },
      { ...base, number: 6, status: "sent", amount_requested: 480, amount_sent: 480, sent_date: `${month}-01`, settlement_id: closed._id },
      { ...base, number: 7, status: "sent", amount_requested: 900, amount_sent: 900, sent_date: "2026-01-15", settlement_id: closed._id },
      { ...base, number: 8, status: "refused", amount_requested: 50 },
    ]);

    const res = await request(app).get("/api/finance/money-requests/journey").set(headers);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      currency: "QAR",
      month,
      asked: { count: 2, amount: 950, oldest_at: expect.any(String) },
      approved: { count: 1, amount: 290 },
      sent: { count: 2, amount: 300 },
      settled: { count: 1, amount: 480 },
    });
    expect((await request(app).get("/api/finance/money-requests/journey")).status).toBe(401);
  });
});

describe("finance alert pushes", () => {
  function stubSender({ gone = [], fail = false } = {}) {
    const messages = [];
    const send = async (tokens, message) => {
      if (fail) throw new Error("Firebase is down");
      messages.push({ tokens: [...tokens], ...message });
      const invalid = tokens.filter((t) => gone.includes(t));
      return { sent: tokens.length - invalid.length, invalid };
    };
    return { send, messages };
  }

  async function phone(user, token, extra = {}) {
    return FinanceDevice.create({ financeUser: user._id, token, platform: "android", countryCode: "QA", ...extra });
  }

  async function waitingRequest(tech, number, extra = {}) {
    const [doc] = await MoneyRequest.insertMany([
      {
        number,
        technician_id: tech._id,
        purpose: "job_part",
        amount_requested: 350,
        status: "waiting",
        job_reference: "SAN-4821",
        shop: "Doha Auto Parts",
        vendor_name_ar: "الدوحة لقطع الغيار",
        ...extra,
      },
    ]);
    return doc;
  }

  test("nothing happens while no phone is registered", async () => {
    const { send, messages } = stubSender();
    await waitingRequest(await technician("Khalid", "Hassan"), 1);
    expect(await watcher.watchFinanceAlerts({ send })).toEqual({ skipped: "no phones" });
    expect(messages).toHaveLength(0);
  });

  test("a new money request is pushed once, in each phone's language, to that market's finance team", async () => {
    const mona = await financeUser("admin");
    const huda = await financeUser();
    const omani = await financeUser("operator", { countryCode: "OM" });
    const switchedOff = await financeUser("operator", { isActive: false });
    await phone(mona, TOKEN_A);
    await phone(huda, TOKEN_B, { language: "ar" });
    await phone(omani, TOKEN_C, { countryCode: "OM" });
    await phone(switchedOff, "fcm-finance-dddddddddddddddd-0004");
    const tech = await technician("Khalid", "Hassan");
    const doc = await waitingRequest(tech, 42);
    const { send, messages } = stubSender();

    const out = await watcher.watchFinanceAlerts({ send });
    expect(out.pushed).toEqual([{ kind: "money_request", market: "QA", events: 1, to: 2, sent: 2 }]);
    expect(messages).toHaveLength(2);
    const en = messages.find((m) => m.tokens.includes(TOKEN_A));
    const ar = messages.find((m) => m.tokens.includes(TOKEN_B));
    expect(en.tokens).toEqual([TOKEN_A]);
    expect(en.notification).toEqual({
      title: "New money request · QAR 350",
      body: "Khalid Hassan · Parts · SAN-4821 · Doha Auto Parts",
    });
    expect(ar.notification).toEqual({
      title: "طلب مبلغ جديد · ٣٥٠ ر.ق",
      body: "Khalid Hassan · قطع غيار · SAN-4821 · الدوحة لقطع الغيار",
    });
    expect(en.data).toEqual({ type: "money_request", id: String(doc._id) });
    expect(en.android).toMatchObject({ priority: "high", notification: { channelId: "finance_alerts" } });
    expect(await FinancePushState.findById(`money_request|${doc._id}`).lean()).toMatchObject({ to: 2 });

    // The next look pushes nothing again.
    expect(await watcher.watchFinanceAlerts({ send })).toEqual({ pushed: [] });
    expect(messages).toHaveLength(2);
  });

  test("package sales go to whoever wants them; refunds only to finance admins", async () => {
    const mona = await financeUser("admin");
    const huda = await financeUser();
    await phone(mona, TOKEN_A);
    await phone(huda, TOKEN_B, { prefs: { packageSales: false } });
    const ids = () => new mongoose.Types.ObjectId();
    const [sale] = await CustomerSubscription.insertMany([
      {
        customer_id: ids(),
        customer_vehicle_id: ids(),
        plan_id: ids(),
        planName: "Gold yearly",
        planNameAr: "الذهبية السنوية",
        interval: "year",
        durationMonths: 12,
        priceQar: 1200,
        status: "pending_payment",
        source: "technician",
        sale: { method: "fawran", finance_status: "waiting", number: 1043, sold_by_name: "Yousef Ali" },
      },
    ]);
    const job = await Job.collection.insertOne({ job_reference: "SAN-4790", job_status: "completed" });
    const [refund] = await Refund.insertMany([
      {
        kind: "job",
        job_id: job.insertedId,
        amount: 150,
        reason: "Customer cancelled before the technician arrived",
        status: "requested",
        requested_by: { type: "finance", name: "Huda Ali" },
      },
    ]);
    const { send, messages } = stubSender();

    const out = await watcher.watchFinanceAlerts({ send });
    expect(out.pushed).toEqual(
      expect.arrayContaining([
        { kind: "package_sale", market: "QA", events: 1, to: 1, sent: 1 },
        { kind: "refund", market: "QA", events: 1, to: 1, sent: 1 },
      ])
    );
    expect(messages.map((m) => m.tokens)).toEqual([[TOKEN_A], [TOKEN_A]]);
    const saleMessage = messages.find((m) => m.data.type === "package_sale");
    expect(saleMessage.notification).toEqual({
      title: "Package sale to confirm · QAR 1,200",
      body: "PKG-01043 · Gold yearly, paid by Fawran · sold by Yousef Ali",
    });
    expect(saleMessage.data).toEqual({ type: "package_sale", id: String(sale._id) });
    const refundMessage = messages.find((m) => m.data.type === "refund");
    expect(refundMessage.notification).toEqual({ title: "Refund to approve · QAR 150", body: "Job SAN-4790 · asked by Huda Ali" });
    // The reason (it can name the customer) never goes in a push.
    expect(JSON.stringify(messages)).not.toContain("Customer cancelled");
    expect(refundMessage.data).toEqual({ type: "refund", id: String(refund._id) });
  });

  test("the Arabic words for a sale and a refund", () => {
    const sale = watcher.words(
      { kind: "package_sale", amount: 1200, currency: "QAR", number: "PKG-01043", plan: "Gold yearly", planAr: "الذهبية السنوية", technician: "Yousef Ali" },
      "ar"
    );
    expect(sale).toEqual({ title: "بيع باقة بانتظار التأكيد · ١٬٢٠٠ ر.ق", body: "PKG-01043 · الذهبية السنوية، مدفوعة عبر فورا · البائع: Yousef Ali" });
    const refund = watcher.words({ kind: "refund", amount: 99.5, currency: "QAR", refundKind: "membership", job: "", askedBy: "", askedByType: "system" }, "ar");
    expect(refund).toEqual({ title: "استرداد بانتظار الموافقة · ٩٩٫٥٠ ر.ق", body: "اشتراك · فتحه النظام" });
    expect(watcher.amountText(1234.5, "QAR", "en")).toBe("QAR 1,234.50");
  });

  test("more than three at once go as one notice; old ones are never pushed", async () => {
    const mona = await financeUser("admin");
    await phone(mona, TOKEN_A);
    const khalid = await technician("Khalid", "Hassan");
    const yousef = await technician("Yousef", "Ali");
    const omar = await technician("Omar", "Nasser");
    await waitingRequest(khalid, 1, { amount_requested: 100 });
    await waitingRequest(yousef, 2, { amount_requested: 200 });
    await waitingRequest(omar, 3, { amount_requested: 300 });
    await waitingRequest(khalid, 4, { amount_requested: 400 });
    const { send, messages } = stubSender();

    // Two hours on, they are old news.
    expect(await watcher.watchFinanceAlerts({ send, now: new Date(Date.now() + 2 * HOUR) })).toEqual({ pushed: [] });
    expect(messages).toHaveLength(0);

    const out = await watcher.watchFinanceAlerts({ send });
    expect(out.pushed).toEqual([{ kind: "money_request", market: "QA", events: 4, to: 1, sent: 1 }]);
    expect(messages).toHaveLength(1);
    expect(messages[0].notification).toEqual({
      title: "4 new money requests · QAR 1,000",
      body: "Khalid Hassan, Yousef Ali and 1 more",
    });
    expect(messages[0].data).toEqual({ type: "money_request", id: "", count: "4" });
    expect(await FinancePushState.countDocuments()).toBe(4);
  });

  test("Firebase down: nothing is marked and the next look tries again; a phone Firebase no longer knows is taken off", async () => {
    const mona = await financeUser("admin");
    const huda = await financeUser("admin");
    await phone(mona, TOKEN_A);
    await phone(huda, TOKEN_B);
    await waitingRequest(await technician("Khalid", "Hassan"), 7);

    const down = stubSender({ fail: true });
    const failed = await watcher.watchFinanceAlerts({ send: down.send });
    expect(failed.pushed[0]).toMatchObject({ kind: "money_request", sent: 0, error: "Firebase is down" });
    expect(await FinancePushState.countDocuments()).toBe(0);

    const up = stubSender({ gone: [TOKEN_B] });
    const out = await watcher.watchFinanceAlerts({ send: up.send });
    expect(out.pushed).toEqual([{ kind: "money_request", market: "QA", events: 1, to: 2, sent: 1 }]);
    expect(await FinanceDevice.find().distinct("token")).toEqual([TOKEN_A]);
    expect(await FinancePushState.countDocuments()).toBe(1);
  });

  test("when nobody in the market wants it, it is marked and never pushed later", async () => {
    const huda = await financeUser();
    await phone(huda, TOKEN_B, { prefs: { moneyRequests: false } });
    const doc = await waitingRequest(await technician("Khalid", "Hassan"), 9);
    const { send, messages } = stubSender();
    const out = await watcher.watchFinanceAlerts({ send });
    expect(out.pushed).toEqual([{ kind: "money_request", market: "QA", events: 1, to: 0, sent: 0 }]);
    expect(messages).toHaveLength(0);
    expect(await FinancePushState.findById(`money_request|${doc._id}`).lean()).toMatchObject({ to: 0 });
  });
});
