/**
 * QTree HQ, the head office phone app: its phones, the alert pushes, the
 * existing "SOS waiting" alert on the phones, and the morning summary.
 * Firebase is never called: the sender is a stub that records each message.
 */
const request = require("supertest");
const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const { seedCustomer, seedTechnician } = require("../helpers/seed");
const { adminToken, bearer } = require("../helpers/tokens");
const {
  Admin,
  AdminAuditLog,
  HeadOfficeSetting,
  HqDevice,
  HqPushState,
  SOSRequest,
} = require("../../clicks-shared/models");
const registry = require("../../clicks-shared/services/countryRegistry");
const { runUnscoped } = require("../../clicks-shared/utils/countryContext");
const { clearInsightsCache } = require("../../clicks-admin-api/src/controllers/superInsightsController");
const watcher = require("../../clicks-admin-api/src/services/hqAlertWatcher");
const finance = require("../../clicks-admin-api/src/services/superFinance");

const SUPER_ID = "507f1f77bcf86cd799439011";
const SECOND_SUPER_ID = "507f1f77bcf86cd799439012";
const QA_ADMIN_ID = "507f1f77bcf86cd799439033";
const MIN = 60 * 1000;
const TOKEN_A = "fcm-token-aaaaaaaaaaaaaaaaaaaa-0001";
const TOKEN_B = "fcm-token-bbbbbbbbbbbbbbbbbbbb-0002";
// 12:00 in Qatar (UTC+3): nobody's quiet hours.
const NOON = new Date("2026-12-05T09:00:00Z");
// 02:00 in Qatar: inside the default quiet hours (23:00 to 07:00).
const NIGHT = new Date("2026-12-05T23:00:00Z");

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
  clearInsightsCache();
  await registry.seedQatarCountry();
  registry.clearCountryCache();
  const person = { phone: "+97466600001", password: "x".repeat(20), isActive: true, countryCode: "QA" };
  await Admin.create([
    { ...person, _id: SUPER_ID, firstName: "Head", lastName: "Office", role: "Super Admin", email: "super@test.local" },
    { ...person, _id: SECOND_SUPER_ID, firstName: "Second", lastName: "Chief", role: "Super Admin", email: "super2@test.local" },
    { ...person, _id: QA_ADMIN_ID, firstName: "Doha", lastName: "Admin", role: "Admin", email: "qa@test.local" },
  ]);
});

const asSuper = (id = SUPER_ID) => bearer(adminToken("Super Admin", id));
const asCountryAdmin = () => bearer(adminToken("Admin", QA_ADMIN_ID));
const call = (method, path, body, headers = asSuper()) => {
  const r = request(app)[method](path).set(headers);
  return body === undefined ? r : r.send(body);
};
const register = (token = TOKEN_A, headers = asSuper()) =>
  call("post", "/api/super/devices", { token, platform: "android", model: "Galaxy A16", appVersion: "1.0.0" }, headers);

/** A stub Firebase: records every message, and calls the listed tokens gone. */
function stubSender({ gone = [] } = {}) {
  const messages = [];
  const send = async (tokens, message) => {
    messages.push({ tokens: [...tokens], ...message });
    return { sent: tokens.length - tokens.filter((t) => gone.includes(t)).length, invalid: tokens.filter((t) => gone.includes(t)) };
  };
  return { send, messages };
}

const alert = (severity, kind, title, extra = {}) => ({
  severity,
  kind,
  country: "QA",
  country_name: "Qatar",
  title,
  detail: `${title} (detail)`,
  open: null,
  ...extra,
});

async function device(token, admin = SUPER_ID, prefs = {}) {
  return HqDevice.create({ admin, token, platform: "android", prefs: { ...prefs } });
}

describe("QTree HQ phones", () => {
  test("only head office: a country admin and a stranger are refused", async () => {
    const id = "507f1f77bcf86cd799439099";
    const routes = [
      ["post", "/api/super/devices", { token: TOKEN_A, platform: "android" }],
      ["get", "/api/super/devices"],
      ["patch", `/api/super/devices/${id}/prefs`, { urgent: false }],
      ["delete", `/api/super/devices/${id}`],
      ["get", `/api/super/people/${SUPER_ID}/devices`],
      ["delete", `/api/super/people/${SUPER_ID}/devices/${id}`],
    ];
    for (const [method, path, body] of routes) {
      expect([path, (await call(method, path, body, asCountryAdmin())).status]).toEqual([path, 403]);
      expect([path, (await call(method, path, body, {})).status]).toEqual([path, 401]);
    }
    expect(await HqDevice.countDocuments()).toBe(0);
  });

  test("register, register again, and a token that moves to another person", async () => {
    const first = await register();
    expect(first.status).toBe(201);
    expect(first.body).toEqual({
      id: expect.any(String),
      admin_id: SUPER_ID,
      platform: "android",
      model: "Galaxy A16",
      app_version: "1.0.0",
      token_end: TOKEN_A.slice(-6),
      prefs: { urgent: true, warnings: true, summary: true, quiet_from: "23:00", quiet_to: "07:00", urgent_in_quiet: true },
      last_seen_at: expect.any(String),
      created_at: expect.any(String),
    });
    expect(JSON.stringify(first.body)).not.toContain(TOKEN_A);

    await call("patch", `/api/super/devices/${first.body.id}/prefs`, { summary: false });
    const again = await call("post", "/api/super/devices", { token: TOKEN_A, platform: "android", model: "Galaxy A16", app_version: "1.0.1" });
    expect(again.status).toBe(200);
    expect(again.body).toMatchObject({ id: first.body.id, app_version: "1.0.1", prefs: { summary: false } });

    // The same phone signed in by someone else: it is theirs now, with fresh settings.
    const moved = await register(TOKEN_A, asSuper(SECOND_SUPER_ID));
    expect(moved.status).toBe(200);
    expect(moved.body).toMatchObject({ id: first.body.id, admin_id: SECOND_SUPER_ID, prefs: { summary: true } });
    expect((await call("get", "/api/super/devices")).body).toEqual({ devices: [] });
    const theirs = await call("get", "/api/super/devices", undefined, asSuper(SECOND_SUPER_ID));
    expect(theirs.body.devices.map((d) => d.id)).toEqual([first.body.id]);
    expect(await HqDevice.countDocuments()).toBe(1);
  });

  test("a phone needs a token and a known platform", async () => {
    expect((await call("post", "/api/super/devices", { platform: "android" })).status).toBe(400);
    const bad = await call("post", "/api/super/devices", { token: TOKEN_A, platform: "windows" });
    expect(bad.status).toBe(400);
    expect(bad.body.message).toMatch(/android or ios/);
    expect((await call("post", "/api/super/devices", { token: TOKEN_A, platform: "IOS" })).status).toBe(201);
  });

  test("settings: own phone only, times as HH:MM, switches as true or false", async () => {
    const { body: mine } = await register();
    const { body: theirs } = await register(TOKEN_B, asSuper(SECOND_SUPER_ID));
    const patch = (id, body) => call("patch", `/api/super/devices/${id}/prefs`, body);

    const ok = await patch(mine.id, { quiet_from: "22:30", quiet_to: "06:00", urgent_in_quiet: false, warnings: false });
    expect(ok.status).toBe(200);
    expect(ok.body.prefs).toEqual({ urgent: true, warnings: false, summary: true, quiet_from: "22:30", quiet_to: "06:00", urgent_in_quiet: false });
    // The app may send the model's own names too.
    expect((await patch(mine.id, { quietFrom: "21:00" })).body.prefs.quiet_from).toBe("21:00");

    for (const bad of [{ quiet_from: "24:00" }, { quiet_to: "7:00" }, { quiet_to: "07:60" }, { quiet_from: 2300 }, { urgent: "yes" }, {}]) {
      const res = await patch(mine.id, bad);
      expect([JSON.stringify(bad), res.status]).toEqual([JSON.stringify(bad), 400]);
    }
    expect((await patch(theirs.id, { urgent: false })).status).toBe(404);
    expect((await patch("not-an-id", { urgent: false })).status).toBe(404);
    const after = await HqDevice.findById(mine.id).lean();
    expect(after.prefs).toMatchObject({ quietFrom: "21:00", quietTo: "06:00", urgentInQuiet: false, warnings: false });
  });

  test("taking a phone off: your own, or another person's from the People screen", async () => {
    const { body: mine } = await register();
    const { body: theirs } = await register(TOKEN_B, asSuper(SECOND_SUPER_ID));

    const people = await call("get", `/api/super/people/${SECOND_SUPER_ID}/devices`);
    expect(people.status).toBe(200);
    expect(people.body.devices.map((d) => d.id)).toEqual([theirs.id]);
    expect((await call("get", "/api/super/people/507f1f77bcf86cd799439099/devices")).status).toBe(404);

    // Not through /devices/:id: that is for your own phones.
    expect((await call("delete", `/api/super/devices/${theirs.id}`)).status).toBe(404);
    const own = await call("delete", `/api/super/devices/${mine.id}`);
    expect(own.status).toBe(200);
    expect(own.body).toEqual({ removed: true, id: mine.id, admin_id: SUPER_ID });

    // The wrong person in the path does not reach it.
    expect((await call("delete", `/api/super/people/${SUPER_ID}/devices/${theirs.id}`)).status).toBe(404);
    const other = await call("delete", `/api/super/people/${SECOND_SUPER_ID}/devices/${theirs.id}`, undefined, {
      ...asSuper(),
      "X-Client": "qtree-hq",
    });
    expect(other.status).toBe(200);
    expect(other.body).toEqual({ removed: true, id: theirs.id, admin_id: SECOND_SUPER_ID });
    expect(await HqDevice.countDocuments()).toBe(0);

    // Done from the phone app: the activity record says so.
    const audit = await runUnscoped(() => AdminAuditLog.findOne({ action: "hq_device.remove" }).lean());
    expect(audit).toMatchObject({ source: "qtree-hq", entity_type: "HqDevice" });
  });

  test("a head office action from the phone app is marked in the activity", async () => {
    const res = await call("post", "/api/super/announcements", { title: "Hello from the phone" }, { ...asSuper(), "X-Client": "qtree-hq" });
    expect(res.status).toBe(201);
    await call("post", "/api/super/announcements", { title: "Hello from the website" });
    const rows = await runUnscoped(() => AdminAuditLog.find({ action: "announcement.create" }).sort({ at: 1 }).lean());
    expect(rows.map((r) => [r.changes.name, r.source || null])).toEqual([
      ["Hello from the phone", "qtree-hq"],
      ["Hello from the website", null],
    ]);
  });
});

describe("Alert pushes", () => {
  test("a new urgent alert is pushed once; again only after it clears and comes back, or an hour later", async () => {
    await device(TOKEN_A);
    await device(TOKEN_B, SECOND_SUPER_ID, { urgent: false });
    const { send, messages } = stubSender();
    const urgent = [alert("urgent", "no_technicians", "No technician is online")];

    const first = await watcher.watchAlerts({ now: NOON, send, alerts: urgent });
    expect(first.urgent).toEqual([{ key: "QA|no_technicians", to: 1, sent: 1 }]);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({
      tokens: [TOKEN_A],
      notification: { title: "Qatar: No technician is online", body: "No technician is online (detail)" },
      data: { type: "alert", kind: "no_technicians", country: "QA", severity: "urgent" },
      android: { priority: "high", notification: { channelId: "hq_urgent" } },
    });

    // Still there two minutes later: not again.
    await watcher.watchAlerts({ now: new Date(NOON.getTime() + 2 * MIN), send, alerts: urgent });
    expect(messages).toHaveLength(1);

    // Cleared, then back: new again.
    await watcher.watchAlerts({ now: new Date(NOON.getTime() + 4 * MIN), send, alerts: [] });
    await watcher.watchAlerts({ now: new Date(NOON.getTime() + 6 * MIN), send, alerts: urgent });
    expect(messages).toHaveLength(2);

    // Still there after an hour: a reminder.
    await watcher.watchAlerts({ now: new Date(NOON.getTime() + 30 * MIN), send, alerts: urgent });
    expect(messages).toHaveLength(2);
    await watcher.watchAlerts({ now: new Date(NOON.getTime() + 67 * MIN), send, alerts: urgent });
    expect(messages).toHaveLength(3);

    // The sent-state is in Mongo, and cleans itself up.
    const state = await HqPushState.findById("urgent|QA|no_technicians").lean();
    expect(state).toMatchObject({ present: true });
    expect(state.expiresAt.getTime()).toBeGreaterThan(NOON.getTime());
  });

  test("warnings go as one notice, at most every 30 minutes; notes never", async () => {
    await device(TOKEN_A);
    const { send, messages } = stubSender();
    const unpaid = alert("warning", "unpaid", "2 finished jobs unpaid for over 30 days");
    const rate = alert("warning", "no_usd_rate", "No dollar rate is set", { country: "EG", country_name: "Egypt" });
    const note = alert("note", "no_gm", "No Country GM");

    await watcher.watchAlerts({ now: NOON, send, alerts: [unpaid, rate, note] });
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({
      notification: {
        title: "2 things to look at",
        body: "Qatar: 2 finished jobs unpaid for over 30 days · Egypt: No dollar rate is set",
      },
      data: { type: "alert", kind: "warnings", country: "", severity: "warning" },
      android: { priority: "normal", notification: { channelId: "hq_updates" } },
    });

    // A new warning ten minutes later waits for the half hour.
    const cancels = alert("warning", "cancellations", "30% of today's jobs were cancelled");
    await watcher.watchAlerts({ now: new Date(NOON.getTime() + 10 * MIN), send, alerts: [unpaid, rate, cancels, note] });
    expect(messages).toHaveLength(1);
    // Half an hour after the first notice: only the new one, alone.
    await watcher.watchAlerts({ now: new Date(NOON.getTime() + 31 * MIN), send, alerts: [unpaid, rate, cancels, note] });
    expect(messages).toHaveLength(2);
    expect(messages[1].notification).toEqual({ title: "1 thing to look at", body: "Qatar: 30% of today's jobs were cancelled" });
    expect(messages[1].data).toEqual({ type: "alert", kind: "cancellations", country: "QA", severity: "warning" });

    // Nothing new: nothing sent, however long it stays.
    await watcher.watchAlerts({ now: new Date(NOON.getTime() + 120 * MIN), send, alerts: [unpaid, rate, cancels, note] });
    // Notes alone: never.
    await watcher.watchAlerts({ now: new Date(NOON.getTime() + 200 * MIN), send, alerts: [note] });
    expect(messages).toHaveLength(2);
    expect(messages.some((m) => /GM/.test(m.notification.body) || /GM/.test(m.notification.title))).toBe(false);
  });

  test("quiet hours: only urgent goes through, and only to phones that asked for it", async () => {
    await device(TOKEN_A, SUPER_ID, { urgentInQuiet: true });
    await device(TOKEN_B, SECOND_SUPER_ID, { urgentInQuiet: false });
    const { send, messages } = stubSender();
    const urgent = alert("urgent", "no_technicians", "No technician is online");
    const warning = alert("warning", "unpaid", "1 finished job unpaid for over 30 days");

    await watcher.watchAlerts({ now: NIGHT, send, alerts: [urgent, warning] });
    expect(messages.map((m) => [m.data.severity, m.tokens])).toEqual([["urgent", [TOKEN_A]]]);

    // Morning: the warning that waited goes out, to both.
    const morning = new Date(NIGHT.getTime() + 6 * 60 * MIN); // 08:00 Qatar
    // (The urgent one has cleared by then; it would otherwise get its hourly reminder.)
    await watcher.watchAlerts({ now: morning, send, alerts: [warning] });
    expect(messages.map((m) => [m.data.severity, m.tokens])).toEqual([
      ["urgent", [TOKEN_A]],
      ["warning", [TOKEN_A, TOKEN_B]],
    ]);

    // Equal times mean no quiet hours at all.
    expect(watcher.inQuietHours({ quietFrom: "00:00", quietTo: "00:00" }, NIGHT)).toBe(false);
    // Quiet hours inside one day.
    expect(watcher.inQuietHours({ quietFrom: "13:00", quietTo: "15:00" }, new Date("2026-12-05T10:30:00Z"))).toBe(true);
    expect(watcher.inQuietHours({ quietFrom: "13:00", quietTo: "15:00" }, NOON)).toBe(false);
  });

  test("a phone Firebase no longer knows is taken off", async () => {
    await device(TOKEN_A);
    await device(TOKEN_B, SECOND_SUPER_ID);
    const { send } = stubSender({ gone: [TOKEN_B] });
    await watcher.watchAlerts({ now: NOON, send, alerts: [alert("urgent", "no_technicians", "No technician is online")] });
    expect((await HqDevice.find({}).lean()).map((d) => d.token)).toEqual([TOKEN_A]);
  });

  test("Firebase down: nothing is marked sent, the next look tries again", async () => {
    await device(TOKEN_A);
    let up = false;
    const sent = [];
    const send = async (tokens, message) => {
      if (!up) throw new Error("network down");
      sent.push(message);
      return { sent: tokens.length, invalid: [] };
    };
    const urgent = [alert("urgent", "no_technicians", "No technician is online")];
    await watcher.watchAlerts({ now: NOON, send, alerts: urgent });
    up = true;
    await watcher.watchAlerts({ now: new Date(NOON.getTime() + 2 * MIN), send, alerts: urgent });
    expect(sent).toHaveLength(1);
  });

  test("no phones, or no Firebase account: it does not even look", async () => {
    const { send, messages } = stubSender();
    expect(await watcher.watchAlerts({ now: NOON, send, alerts: [alert("urgent", "x", "X")] })).toEqual({ skipped: "no phones" });
    // FIREBASE_SERVICE_ACCOUNT_JSON is not set in tests.
    await device(TOKEN_A);
    expect(await watcher.watchAlerts({ now: NOON })).toEqual({ skipped: "push is not set up" });
    expect(messages).toHaveLength(0);
  });
});

describe("SOS waiting (the existing alert) on the phones", () => {
  async function sos(minutesAgo, status = "pending") {
    const customer = await seedCustomer({ first_name: "Private", last_name: "Person" });
    await SOSRequest.collection.insertOne({
      countryCode: "QA",
      customer_id: customer._id,
      status,
      location: { type: "Point", coordinates: [51.531, 25.2854] },
      createdAt: new Date(Date.now() - minutesAgo * MIN),
      updatedAt: new Date(),
    });
  }

  test("the alert's rule is unchanged: a warning from 5 minutes, urgent from 15", async () => {
    await seedTechnician({ countryCode: "QA", email: "qa-on@test.local", currentStatus: "Online" });
    const sosAlert = async () => (await finance.alertsAnswer({ countries: "QA" })).alerts.find((a) => a.kind === "sos_waiting");
    await sos(3);
    expect(await sosAlert()).toBeUndefined();
    await sos(6);
    expect(await sosAlert()).toMatchObject({ severity: "warning" });
    await sos(20);
    expect(await sosAlert()).toMatchObject({ severity: "urgent", title: "3 SOS waiting, the oldest for 20 minutes" });
  });

  test("pushed like any urgent alert, with nothing personal in it", async () => {
    await seedTechnician({ countryCode: "QA", email: "qa-on@test.local", currentStatus: "Online" });
    await device(TOKEN_A);
    await sos(20);
    const { send, messages } = stubSender();
    await watcher.watchAlerts({ now: new Date(), send });
    const pushed = messages.filter((m) => m.data.kind === "sos_waiting");
    expect(pushed).toHaveLength(1);
    expect(pushed[0]).toMatchObject({
      notification: { title: "Qatar: 1 SOS waiting, the oldest for 20 minutes", body: "Nobody has taken these requests yet." },
      data: { type: "alert", kind: "sos_waiting", country: "QA", severity: "urgent" },
      android: { priority: "high", notification: { channelId: "hq_urgent" } },
    });
    expect(JSON.stringify(messages)).not.toMatch(/Private|Person|\+974|51\.531|25\.2854/);
  });

  test("its title changes as the minutes pass, but it is the same alert: not pushed again", async () => {
    await device(TOKEN_A);
    const { send, messages } = stubSender();
    const at = (minutes) => [alert("urgent", "sos_waiting", `1 SOS waiting, the oldest for ${minutes} minutes`)];
    await watcher.watchAlerts({ now: NOON, send, alerts: at(15) });
    await watcher.watchAlerts({ now: new Date(NOON.getTime() + 2 * MIN), send, alerts: at(17) });
    await watcher.watchAlerts({ now: new Date(NOON.getTime() + 4 * MIN), send, alerts: at(19) });
    expect(messages.map((m) => m.notification.title)).toEqual(["Qatar: 1 SOS waiting, the oldest for 15 minutes"]);
  });
});

describe("The morning summary", () => {
  const digest = { day: "2026-12-04", total: { jobs: 41, completed: 38, revenue_usd: 8582.4 }, alerts: { urgent: 0, warning: 1, note: 3, total: 4 } };
  const at = (qatarTime, day = "2026-12-05") => new Date(`${day}T${qatarTime}:00+03:00`);

  test("once a day at 08:00 Qatar time, to the phones that want it", async () => {
    await device(TOKEN_A);
    await device(TOKEN_B, SECOND_SUPER_ID, { summary: false });
    const { send, messages } = stubSender();

    expect((await watcher.sendMorningSummaryIfDue({ now: at("07:58"), send, digest })).due).toBe(false);
    const out = await watcher.sendMorningSummaryIfDue({ now: at("08:02"), send, digest });
    expect(out).toMatchObject({ due: true, day: "2026-12-05", to: 1, sent: 1 });
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({
      tokens: [TOKEN_A],
      notification: { title: "Morning summary", body: "Yesterday: 41 jobs, $8,582 · 1 thing needs you" },
      data: { type: "summary", day: "2026-12-04" },
      android: { notification: { channelId: "hq_updates" } },
    });
    // Claimed for the day: a second look, or a second server, sends nothing.
    expect((await watcher.sendMorningSummaryIfDue({ now: at("08:04"), send, digest })).due).toBe(false);
    expect(messages).toHaveLength(1);
    // Not sent late in the day by a server that just started.
    expect((await watcher.sendMorningSummaryIfDue({ now: at("15:00", "2026-12-06"), send, digest })).due).toBe(false);
    // The next morning, again.
    expect((await watcher.sendMorningSummaryIfDue({ now: at("08:01", "2026-12-06"), send, digest })).due).toBe(true);
  });

  test("at the daily summary email's hour when that is switched on; built from the real digest", async () => {
    await device(TOKEN_A);
    await HeadOfficeSetting.create({ key: "group", digest: { enabled: true, to: ["owner@sanad.test"], hour: 9 } });
    const { send, messages } = stubSender();
    // 08:00 is not its hour: the email's hour, 09:00, is.
    expect((await watcher.sendMorningSummaryIfDue({ now: at("08:30"), send })).due).toBe(false);
    const out = await watcher.sendMorningSummaryIfDue({ now: at("09:10"), send });
    expect(out.due).toBe(true);
    expect(messages[0].notification.body).toMatch(/^Yesterday: \d+ jobs?, \$[\d,]+ · (nothing needs you|1 thing needs you|\d+ things need you)$/);
  });

  test("the wording", () => {
    expect(watcher.summaryText({ total: { jobs: 1, revenue_usd: 0 }, alerts: { urgent: 0, warning: 0 } })).toBe("Yesterday: 1 job, $0 · nothing needs you");
    expect(watcher.summaryText({ total: { jobs: 1200, revenue_usd: 120000 }, alerts: { urgent: 2, warning: 1 } })).toBe("Yesterday: 1,200 jobs, $120,000 · 3 things need you");
  });
});
