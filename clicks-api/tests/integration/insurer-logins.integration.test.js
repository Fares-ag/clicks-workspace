/**
 * Logins, team and activity history of the insurance portal (14 Dec 2026).
 *
 *  - rights: every portal route checks the login's role (a viewer cannot
 *    open a case or touch the cars; only an owner sees the team and history);
 *  - /me gives the role's name for the kind of account and its rights;
 *  - team: an owner invites by email (the link comes back only when email is
 *    off), changes roles, switches logins off; the last owner stays;
 *  - forgot / reset: always the same answer; a one-use link of 30 minutes;
 *  - two-step: own setup, sign-in with a ticket and a code, a code used once,
 *    an account that requires it, a lost phone reset by the owner or Sanad;
 *  - five wrong passwords pause a login for 15 minutes;
 *  - activity is recorded and read back with filters, and downloaded.
 * Every person and company here is made up.
 */
const request = require("supertest");

const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const { adminToken, bearer } = require("../helpers/tokens");
const { seedAdmin } = require("../helpers/seed");
const models = require("../../clicks-shared/models");
const registry = require("../../clicks-shared/services/countryRegistry");
const mailer = require("../../clicks-shared/services/mailer");
const twoStep = require("../../clicks-admin-api/src/utils/twoStep");

const { InsurerUser, InsurerAuditLog, Insurer } = models;

const PASSWORD = "insurer-pass-1";
let adminApp;
let seq = 0;
let outbox = [];

const admin = () => bearer(adminToken("Super Admin"));
const day = (offset) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
const portal = (method, path, auth) => {
  const r = request(adminApp)[method](`/api/insurer${path}`);
  return auth ? r.set(auth) : r;
};

async function makeInsurer(body = {}) {
  seq += 1;
  const res = await request(adminApp)
    .post("/api/insurers")
    .set(admin())
    .send({ name: `Logins Insurance ${seq}`, visitLimit: 3, contractStart: day(-100), contractEnd: day(300), ...body });
  expect(res.status).toBe(201);
  return res.body.insurer;
}

/** A login made by Sanad with a password, ready to sign in. */
async function makeLogin(insurer, role = "owner", extra = {}) {
  seq += 1;
  const email = `${role}-${seq}@insurer.test`;
  const res = await request(adminApp)
    .post(`/api/insurers/${insurer.id}/users`)
    .set(admin())
    .send({ name: `${role[0].toUpperCase()}${role.slice(1)} Example ${seq}`, email, password: PASSWORD, role, ...extra });
  expect(res.status).toBe(201);
  return { ...res.body.user, email };
}

const signIn = (email, password = PASSWORD) => portal("post", "/auth/login").send({ email, password });

async function signedIn(insurer, role = "owner") {
  const login = await makeLogin(insurer, role);
  const res = await signIn(login.email);
  expect(res.status).toBe(200);
  return { login, auth: bearer(res.body.accessToken), body: res.body };
}

const tokenOf = (text) => decodeURIComponent(/token=([^\s&]+)/.exec(text)[1]);
const now = () => twoStep.counterAt();
const code = (key, offset = 0) => twoStep.codeFor(key, now() + offset);

async function turnOnTwoStep(auth) {
  const start = await portal("post", "/account/two-step/start", auth);
  expect(start.status).toBe(200);
  expect(start.body.link).toMatch(/^otpauth:\/\/totp\//);
  const ok = await portal("post", "/account/two-step/confirm", auth).send({ code: code(start.body.key) });
  expect(ok.status).toBe(200);
  return start.body.key;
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
  outbox = [];
  mailer.__setTransport(null);
});

const mailOn = () =>
  mailer.__setTransport(async (message) => {
    outbox.push(message);
    return { sent: true, id: `m-${outbox.length}` };
  });

describe("Rights on every portal route", () => {
  test("/me gives the role's name, its rights and the kind of account", async () => {
    const insurer = await makeInsurer();
    const { auth } = await signedIn(insurer, "viewer");
    const me = await portal("get", "/me", auth);
    expect(me.status).toBe(200);
    expect(me.body.user).toMatchObject({ role: "viewer", roleLabel: "Viewer", two_step: false });
    expect(me.body.kind).toBe("insurer");
    expect(me.body.rights).toEqual(expect.arrayContaining(["cases.view", "reports.view", "statement.view"]));
    expect(me.body.rights).not.toContain("cases.open");

    const owner = await signedIn(insurer, "owner");
    expect(owner.body.user.roleLabel).toBe("Account owner");
    expect(owner.body.rights).toEqual(expect.arrayContaining(["team.manage", "activity.view"]));

    // A dealership names the same roles in its own words.
    await Insurer.updateOne({ _id: insurer.id }, { $set: { kind: "dealer" } });
    const again = await portal("get", "/me", owner.auth);
    expect(again.body.kind).toBe("dealer");
    expect(again.body.user.roleLabel).toBe("Head office");
  });

  test("a viewer reads but cannot open a case or change cars; staff do not see the statement", async () => {
    const insurer = await makeInsurer();
    const viewer = await signedIn(insurer, "viewer");
    const staff = await signedIn(insurer, "staff");

    expect((await portal("get", "/cases", viewer.auth)).status).toBe(200);
    expect((await portal("get", "/cases/live", viewer.auth)).status).toBe(200);
    expect((await portal("get", "/statement", viewer.auth)).status).toBe(200);
    const open = await portal("post", "/cases", viewer.auth).send({ vehicle_id: "507f1f77bcf86cd799439099", jobType: "Battery Replacement" });
    expect(open.status).toBe(403);
    expect(open.body.code).toBe("NO_RIGHT");
    expect((await portal("post", "/cars/import", viewer.auth).send({ rows: [{ plate: "1" }] })).status).toBe(403);
    expect((await portal("post", "/cars", viewer.auth).send({ plate: "31 4827" })).status).toBe(403);
    expect((await portal("get", "/team", viewer.auth)).status).toBe(403);
    expect((await portal("get", "/activity", viewer.auth)).status).toBe(403);

    expect((await portal("get", "/statement", staff.auth)).status).toBe(403);
    expect((await portal("get", "/statement/export", staff.auth)).status).toBe(403);
    expect((await portal("get", "/team", staff.auth)).status).toBe(403);
    // Staff may open cases: the request gets past the rights check to the car check.
    expect((await portal("post", "/cases", staff.auth).send({ vehicle_id: "x", jobType: "Battery Replacement" })).body.code).toBe("NO_CAR");
  });
});

describe("Team", () => {
  test("an owner invites a login; with email off the link comes back to the owner only", async () => {
    const insurer = await makeInsurer();
    const owner = await signedIn(insurer, "owner");

    const added = await portal("post", "/team", owner.auth).send({ name: "Noor Example", email: "noor@insurer.test", role: "staff" });
    expect(added.status).toBe(201);
    expect(added.body.login).toMatchObject({ status: "invited", role: "staff", role_label: "Claims team" });
    expect(added.body.invitation.sent).toBe(false);
    expect(added.body.invitation.link).toMatch(/\/set-password\?token=/);
    expect(added.body.invitation.link.startsWith("https://insurance.clicks.qa/")).toBe(true);

    // An invited login cannot sign in before it chooses a password.
    expect((await signIn("noor@insurer.test", PASSWORD)).status).toBe(401);
    const link = await portal("post", "/auth/link").send({ token: tokenOf(added.body.invitation.link) });
    expect(link.body).toMatchObject({ valid: true, purpose: "invite", name: "Noor Example" });
    const set = await portal("post", "/auth/reset").send({ token: tokenOf(added.body.invitation.link), password: "noor-chosen-pass" });
    expect(set.status).toBe(200);
    expect((await signIn("noor@insurer.test", "noor-chosen-pass")).status).toBe(200);
    // The link works once.
    expect((await portal("post", "/auth/reset").send({ token: tokenOf(added.body.invitation.link), password: "another-pass-9" })).status).toBe(400);

    const team = await portal("get", "/team", owner.auth);
    expect(team.status).toBe(200);
    expect(team.body.logins.find((l) => l.email === "noor@insurer.test").status).toBe("active");
    expect(team.body.roles.map((r) => r.key)).toEqual(["owner", "staff", "viewer"]);
    expect(JSON.stringify(team.body)).not.toMatch(/hash|secret|token/i);

    // Same email twice, an unknown role, a dealership role on an insurer.
    expect((await portal("post", "/team", owner.auth).send({ name: "Twin", email: "noor@insurer.test", role: "staff" })).status).toBe(409);
    expect((await portal("post", "/team", owner.auth).send({ name: "Sam", email: "sam@insurer.test", role: "sales" })).status).toBe(400);
    expect((await portal("post", "/team", owner.auth).send({ name: "Sam", email: "sam@insurer.test", role: "boss" })).status).toBe(400);
  });

  test("with email on, the invitation is emailed and no link is in the answer", async () => {
    mailOn();
    const insurer = await makeInsurer();
    const owner = await signedIn(insurer, "owner");
    const added = await portal("post", "/team", owner.auth).send({ name: "Huda Example", email: "huda@insurer.test", role: "viewer" });
    expect(added.status).toBe(201);
    expect(added.body.invitation).toMatchObject({ sent: true });
    expect(added.body.invitation.link).toBeUndefined();
    expect(outbox).toHaveLength(1);
    expect(outbox[0].to).toEqual(["huda@insurer.test"]);
    expect(outbox[0].text).toMatch(/set-password\?token=/);

    const resent = await portal("post", `/team/${added.body.login.id}/resend`, owner.auth);
    expect(resent.status).toBe(200);
    expect(outbox).toHaveLength(2);
    // The first link stops working when a new one is sent.
    expect((await portal("post", "/auth/link").send({ token: tokenOf(outbox[0].text) })).body.valid).toBe(false);
    expect((await portal("post", "/auth/link").send({ token: tokenOf(outbox[1].text) })).body.valid).toBe(true);
  });

  test("a new role or switching off ends the login's sign-ins; the last owner stays", async () => {
    const insurer = await makeInsurer();
    const owner = await signedIn(insurer, "owner");
    const staff = await signedIn(insurer, "staff");

    const promoted = await portal("patch", `/team/${staff.login.id}`, owner.auth).send({ role: "viewer" });
    expect(promoted.status).toBe(200);
    expect(promoted.body.login.role).toBe("viewer");
    expect((await portal("get", "/me", staff.auth)).status).toBe(401);
    const fresh = await signIn(staff.login.email);
    expect(fresh.body.user.role).toBe("viewer");

    const off = await portal("patch", `/team/${staff.login.id}`, owner.auth).send({ isActive: false });
    expect(off.body.login.status).toBe("off");
    expect((await portal("get", "/me", bearer(fresh.body.accessToken))).status).toBe(401);
    expect((await signIn(staff.login.email)).status).toBe(401);

    // Nobody switches off or demotes themselves, and the only owner stays an owner.
    expect((await portal("patch", `/team/${owner.login.id}`, owner.auth).send({ isActive: false })).status).toBe(400);
    expect((await portal("patch", `/team/${owner.login.id}`, owner.auth).send({ role: "staff" })).status).toBe(400);
    const second = await signedIn(insurer, "owner");
    const demote = await portal("patch", `/team/${owner.login.id}`, second.auth).send({ role: "staff" });
    expect(demote.status).toBe(200);
    const last = await portal("patch", `/team/${second.login.id}`, owner.auth);
    expect(last.status).toBe(401); // the demoted owner was signed out
    const ownerAgain = await signIn(owner.login.email);
    expect((await portal("get", "/team", bearer(ownerAgain.body.accessToken))).status).toBe(403);

    // Another account's logins are not reachable.
    const other = await makeInsurer();
    const stranger = await makeLogin(other, "staff");
    expect((await portal("patch", `/team/${stranger.id}`, second.auth).send({ isActive: false })).status).toBe(404);
  });

  test("Sanad's office invites, changes roles of the account's kind, resends and resets", async () => {
    const insurer = await makeInsurer();
    const invited = await request(adminApp)
      .post(`/api/insurers/${insurer.id}/users`)
      .set(admin())
      .send({ name: "Office Invite", email: "office.invite@insurer.test", role: "viewer" });
    expect(invited.status).toBe(201);
    expect(invited.body.user.status).toBe("invited");
    expect(invited.body.invitation.link).toMatch(/set-password/);

    expect(
      (await request(adminApp).patch(`/api/insurers/${insurer.id}/users/${invited.body.user.id}`).set(admin()).send({ role: "sales" })).status
    ).toBe(400);
    const resend = await request(adminApp).post(`/api/insurers/${insurer.id}/users/${invited.body.user.id}/resend`).set(admin());
    expect(resend.status).toBe(200);
    expect(resend.body.invitation.link).toMatch(/set-password/);

    const rule = await request(adminApp).put(`/api/insurers/${insurer.id}/two-step-required`).set(admin()).send({ required: true });
    expect(rule.body.two_step_required).toBe(true);
    const detail = await request(adminApp).get(`/api/insurers/${insurer.id}`).set(admin());
    expect(detail.body.insurer.twoStepRequired).toBe(true);
    expect(detail.body.users[0]).toMatchObject({ role_label: "Viewer", status: "invited", two_step: false });
  });
});

describe("Forgot and reset password", () => {
  test("the same answer for any email; a one-use link of 30 minutes ends old sign-ins", async () => {
    mailOn();
    const insurer = await makeInsurer();
    const { login, auth } = await signedIn(insurer, "staff");

    const unknown = await portal("post", "/auth/forgot").send({ email: "nobody@insurer.test" });
    const known = await portal("post", "/auth/forgot").send({ email: login.email });
    expect(unknown.status).toBe(200);
    expect(known.status).toBe(200);
    expect(known.body).toEqual(unknown.body);
    expect(outbox).toHaveLength(1);
    expect(outbox[0].text).toMatch(/https:\/\/insurance\.clicks\.qa\/reset-password\?token=/);
    const token = tokenOf(outbox[0].text);

    // Only the hash is kept.
    const stored = await InsurerUser.findById(login.id).select("+passwordLink.hash").lean();
    expect(stored.passwordLink.hash).not.toBe(token);
    expect(stored.passwordLink.hash).toHaveLength(64);
    expect(new Date(stored.passwordLink.expiresAt).getTime() - Date.now()).toBeLessThanOrEqual(30 * 60 * 1000);

    expect((await portal("post", "/auth/reset").send({ token, password: "short" })).status).toBe(400);
    const reset = await portal("post", "/auth/reset").send({ token, password: "a-brand-new-pass" });
    expect(reset.status).toBe(200);
    expect((await portal("get", "/me", auth)).status).toBe(401);
    expect((await signIn(login.email)).status).toBe(401);
    expect((await signIn(login.email, "a-brand-new-pass")).status).toBe(200);
    expect((await portal("post", "/auth/reset").send({ token, password: "again-new-pass" })).body.code).toBe("LINK_ENDED");

    // An ended link is refused.
    await portal("post", "/auth/forgot").send({ email: login.email });
    await InsurerUser.updateOne({ _id: login.id }, { $set: { "passwordLink.expiresAt": new Date(Date.now() - 1000) } });
    expect((await portal("post", "/auth/reset").send({ token: tokenOf(outbox[1].text), password: "late-new-pass-1" })).status).toBe(400);
  });

  test("with email off nothing is sent, and the answer is still the same", async () => {
    const insurer = await makeInsurer();
    const { login } = await signedIn(insurer, "staff");
    const res = await portal("post", "/auth/forgot").send({ email: login.email });
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).not.toMatch(/token=/);
  });
});

describe("Two-step sign-in", () => {
  test("own setup, then every sign-in needs a ticket and a fresh code", async () => {
    const insurer = await makeInsurer();
    const { login, auth } = await signedIn(insurer, "staff");
    const key = await turnOnTwoStep(auth);
    expect((await portal("get", "/me", auth)).body.user.two_step).toBe(true);

    const first = await signIn(login.email);
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ twoStepRequired: true, step: "two_step" });
    expect(first.body.accessToken).toBeUndefined();
    // The ticket is not a sign-in.
    expect((await portal("get", "/me", bearer(first.body.ticket))).status).toBe(403);

    expect((await portal("post", "/auth/two-step").send({ ticket: first.body.ticket, code: "000000" })).status).toBe(401);
    // The code that turned it on cannot be used again.
    const used = (await InsurerUser.findById(login.id).select("+twoStep.lastCounter").lean()).twoStep.lastCounter;
    expect((await portal("post", "/auth/two-step").send({ ticket: first.body.ticket, code: twoStep.codeFor(key, used) })).status).toBe(401);
    const ok = await portal("post", "/auth/two-step").send({ ticket: first.body.ticket, code: twoStep.codeFor(key, used + 1) });
    expect(ok.status).toBe(200);
    expect(ok.body.accessToken).toBeTruthy();

    // Off needs a code too.
    const signed = bearer(ok.body.accessToken);
    expect((await portal("post", "/account/two-step/off", signed).send({ code: "123456" })).status).toBe(400);
  });

  test("an account that requires two-step makes a login set it up after the password", async () => {
    const insurer = await makeInsurer();
    const owner = await signedIn(insurer, "owner");
    const staff = await makeLogin(insurer, "staff");

    // The owner turns it on for themselves before asking it of everyone.
    expect((await portal("put", "/account/two-step-required", owner.auth).send({ required: true })).status).toBe(409);
    await turnOnTwoStep(owner.auth);
    expect((await portal("put", "/account/two-step-required", owner.auth).send({ required: true })).body.two_step_required).toBe(true);

    const first = await signIn(staff.email);
    expect(first.body).toMatchObject({ step: "two_step_setup", twoStepSetupRequired: true });
    expect(first.body.link).toMatch(/^otpauth:/);
    expect((await portal("post", "/auth/two-step/setup").send({ ticket: first.body.ticket, code: "111111" })).status).toBe(401);
    const done = await portal("post", "/auth/two-step/setup").send({ ticket: first.body.ticket, code: code(first.body.key) });
    expect(done.status).toBe(200);
    expect(done.body.accessToken).toBeTruthy();
    // Required: it cannot be switched off.
    expect((await portal("post", "/account/two-step/off", bearer(done.body.accessToken)).send({ code: code(first.body.key, 1) })).status).toBe(409);

    // Lost phone: the owner resets it, the login is signed out and sets it up again.
    const reset = await portal("post", `/team/${staff.id}/reset-two-step`, owner.auth);
    expect(reset.status).toBe(200);
    expect(reset.body.login.two_step).toBe(false);
    expect((await portal("get", "/me", bearer(done.body.accessToken))).status).toBe(401);
    expect((await signIn(staff.email)).body.step).toBe("two_step_setup");

    // Sanad can reset it too.
    const bySanad = await request(adminApp).post(`/api/insurers/${insurer.id}/users/${owner.login.id}/reset-two-step`).set(admin());
    expect(bySanad.status).toBe(200);
    expect((await signIn(owner.login.email)).body.step).toBe("two_step_setup");
  });
});

describe("Lockout", () => {
  test("five wrong passwords in a row pause the login for 15 minutes", async () => {
    const insurer = await makeInsurer();
    const login = await makeLogin(insurer, "staff");
    for (let i = 0; i < 4; i += 1) expect((await signIn(login.email, "wrong-pass-123")).status).toBe(401);
    const fifth = await signIn(login.email, "wrong-pass-123");
    expect(fifth.status).toBe(429);
    expect(fifth.body.code).toBe("PAUSED");
    // Even the right password waits.
    expect((await signIn(login.email)).body.code).toBe("PAUSED");

    const stored = await InsurerUser.findById(login.id).lean();
    const left = new Date(stored.lockedUntil).getTime() - Date.now();
    expect(left).toBeGreaterThan(14 * 60 * 1000);
    expect(left).toBeLessThanOrEqual(15 * 60 * 1000);

    await InsurerUser.updateOne({ _id: login.id }, { $set: { lockedUntil: new Date(Date.now() - 1000) } });
    expect((await signIn(login.email)).status).toBe(200);
    // A right password starts the count again.
    expect((await InsurerUser.findById(login.id).lean()).failedLogins).toBe(0);
  });
});

describe("Activity history", () => {
  test("sign-ins, cars, downloads and team changes are recorded and filtered", async () => {
    const insurer = await makeInsurer();
    const owner = await signedIn(insurer, "owner");
    const staff = await signedIn(insurer, "staff");
    await signIn(staff.login.email, "wrong-pass-123");

    const rows = [
      { plate: "31 4827", policyNumber: "MP-1", holderName: "Khalid Example", holderPhone: "+974 5000 0142", coverStart: day(-10), coverEnd: day(300) },
      { plate: "7 20561", policyNumber: "MP-2", holderName: "Mona Example", holderPhone: "+974 5000 0143", coverStart: day(-10), coverEnd: day(300) },
      { plate: "", coverStart: day(0), coverEnd: day(10) },
    ];
    expect((await portal("post", "/cars/import", staff.auth).send({ rows })).status).toBe(200);
    const cars = await portal("get", "/cars", staff.auth);
    expect((await portal("post", `/cars/${cars.body.cars[0].id}/cancel`, staff.auth)).status).toBe(200);
    expect((await portal("get", "/cars/export", staff.auth)).status).toBe(200);
    await portal("post", "/team", owner.auth).send({ name: "Invited Example", email: "invited@insurer.test", role: "viewer" });
    await request(adminApp)
      .post(`/api/insurers/${insurer.id}/cars/import`)
      .set(admin())
      .send({ rows: [{ plate: "55 1234", coverStart: day(-1), coverEnd: day(100) }] });

    const all = await portal("get", "/activity", owner.auth);
    expect(all.status).toBe(200);
    const actions = all.body.rows.map((r) => r.action);
    expect(actions).toEqual(
      expect.arrayContaining(["sign_in", "sign_in_failed", "cars.imported", "cars.cancelled", "export.cars", "team.invited"])
    );
    const imported = all.body.rows.find((r) => r.action === "cars.imported" && r.who.kind === "insurer_user");
    expect(imported.text).toBe("Uploaded a list of cars: 2 added, 0 changed, 1 not taken");
    expect(imported.who.name).toBe(staff.login.name);
    // Our staff are "Sanad RSA" to the insurer, with no address.
    const bySanad = all.body.rows.find((r) => r.who.kind === "sanad_staff");
    expect(bySanad.who.name).toBe("Sanad RSA");
    expect(bySanad.ip).toBe("");

    const staffOnly = await portal("get", "/activity", owner.auth).query({ person: staff.login.id });
    expect(staffOnly.body.rows.length).toBeGreaterThan(0);
    // Their own actions, and what was done to their login (Sanad made it); nobody else's.
    expect(staffOnly.body.rows.some((r) => r.who.id === staff.login.id && r.action === "cars.imported")).toBe(true);
    expect(staffOnly.body.rows.every((r) => r.who.id === staff.login.id || r.target?.name === staff.login.name)).toBe(true);
    const signIns = await portal("get", "/activity", owner.auth).query({ kind: "sign_in" });
    expect(signIns.body.rows.every((r) => r.group === "sign_in")).toBe(true);
    const searched = await portal("get", "/activity", owner.auth).query({ q: "off cover" });
    expect(searched.body.rows.map((r) => r.action)).toEqual(["cars.cancelled"]);
    const sanadRows = await portal("get", "/activity", owner.auth).query({ person: "sanad" });
    expect(sanadRows.body.rows.every((r) => r.who.kind === "sanad_staff")).toBe(true);
    expect((await portal("get", "/activity", owner.auth).query({ from: "2026-02-31" })).status).toBe(400);
    expect((await portal("get", "/activity", owner.auth).query({ from: day(1), to: day(2) })).body.rows).toHaveLength(0);

    const file = await portal("get", "/activity/export", owner.auth).buffer(true).parse((res, cb) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => cb(null, Buffer.concat(chunks)));
    });
    expect(file.status).toBe(200);
    expect(file.headers["content-type"]).toMatch(/spreadsheetml/);
    const XLSX = require("../../clicks-admin-api/node_modules/xlsx");
    const sheet = XLSX.read(file.body, { type: "buffer" });
    const table = XLSX.utils.sheet_to_json(sheet.Sheets.Activity, { header: 1 });
    expect(table[0]).toEqual(["When", "Who", "What happened", "Kind", "IP address", "Device"]);
    expect(table.length).toBeGreaterThan(5);
    expect(await InsurerAuditLog.countDocuments({ insurer_id: insurer.id, action: "export.activity" })).toBe(1);

    // Sanad reads the same history with its staff's names.
    const forSanad = await request(adminApp).get(`/api/insurers/${insurer.id}/activity`).set(admin());
    expect(forSanad.status).toBe(200);
    expect(forSanad.body.rows.find((r) => r.who.kind === "sanad_staff").who.name).toBe("Admin Tester");

    // Another account's history is its own.
    const other = await makeInsurer();
    const otherOwner = await signedIn(other, "owner");
    const theirs = await portal("get", "/activity", otherOwner.auth);
    expect(theirs.body.rows.length).toBeGreaterThan(0);
    expect(theirs.body.rows.every((r) => ["sign_in", "team.added"].includes(r.action))).toBe(true);
  });

  test("a case opened on the portal is recorded, and the helper never throws", async () => {
    const insurer = await makeInsurer();
    const owner = await signedIn(insurer, "owner");
    await portal("post", "/cars/import", owner.auth).send({
      rows: [{ plate: "31 4827", policyNumber: "MP-1", holderName: "Khalid Example", holderPhone: "+974 5000 0142", coverStart: day(-10), coverEnd: day(300) }],
    });
    const found = await portal("get", "/cover", owner.auth).query({ q: "31 4827" });
    const opened = await portal("post", "/cases", owner.auth).send({
      vehicle_id: found.body.vehicle.id,
      jobType: "Battery Replacement",
      driverPhone: "5000 0142",
      place: "Al Waab Street",
    });
    expect(opened.status).toBe(201);
    const row = await InsurerAuditLog.findOne({ insurer_id: insurer.id, action: "case.opened" }).lean();
    expect(row.summary).toBe(`Opened case ${opened.body.case.caseNumber} for 31 4827`);

    const { recordInsurerActivity } = require("../../clicks-shared/services/insurerActivity");
    await expect(recordInsurerActivity(null, { action: "x" })).resolves.toBeNull();
    await expect(recordInsurerActivity({ headers: {} }, { insurerId: "not-an-id", action: "alerts.changed" })).resolves.toBeNull();
  });
});
