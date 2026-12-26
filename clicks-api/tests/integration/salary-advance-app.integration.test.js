/**
 * Salary advances asked for in the technician app: who can ask and how much,
 * the signed form, HR or finance answering first, the money sent.
 * Every person, company and amount here is made up.
 */
jest.mock("../../clicks-admin-api/src/utils/techApiNotify", () => ({ postToTechApi: jest.fn(async () => true) }));
const { postToTechApi } = require("../../clicks-admin-api/src/utils/techApiNotify");
const bcrypt = require("../../clicks-admin-api/node_modules/bcryptjs");
const h = require("../helpers/papers");
const hrAuth = require("../../clicks-admin-api/src/controllers/hr/authController");
const { HrAdvance, HrEmployee, HrIssuedDocument, HrUser, Notification } = require("../../clicks-shared/models");

const { request } = h;
const SIGNATURE = `data:image/png;base64,${Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40, 1)]).toString("base64")}`;
let apps;
let tech;
let finance;
let boss;
let manager;
let seq = 0;

beforeAll(async () => {
  process.env.HR_TWO_STEP = "optional";
  apps = await h.startApps();
});
afterAll(() => apps.stop());
beforeEach(async () => {
  await h.freshDb();
  postToTechApi.mockClear();
  tech = await h.technician();
  boss = await h.financeAuth(apps.admin, "admin");
  finance = await h.financeAuth(apps.admin);
  seq += 1;
  const user = await HrUser.create({ name: "Hana Sample", email: `hr-app-${seq}@test.local`, password: bcrypt.hashSync("x-pass-1", 4), role: "manager", countryCode: "QA" });
  manager = { Authorization: `Bearer ${hrAuth.tokenFor(user)}` };
});

const app = (method, path = "", body, who = tech) => request(apps.tech)[method](`/api/technicians/salary-advance${path}`).set(who.auth).send(body);
const fin = (method, path, body, auth = boss) => request(apps.admin)[method](`/api/finance/salary-advances${path}`).set(auth).send(body);
const hr = (method, path, body) => request(apps.admin)[method](`/api/hr${path}`).set(manager).send(body);

async function staffFile({ start = "2023-01-01", basic = 2500, probationEnd = null } = {}) {
  await hr("put", "/settings", { company: { legal_name: "Sample Company L.L.C.", address_lines: ["Sample Street"] }, signatory: { name: "Sample Signatory", title: "Manager" } });
  const made = await hr("post", "/staff", { name: "Sample Person", start_date: start, job_title: "Technician", team: "Operations" });
  expect(made.status).toBe(201);
  const id = made.body.staff.id;
  await HrEmployee.updateOne({ _id: id }, { $set: { technician: tech.id, ...(probationEnd ? { probationEnd: new Date(`${probationEnd}T12:00:00Z`) } : {}) } });
  if (basic) expect((await hr("post", `/staff/${id}/pay`, { effective_from: start, basic })).status).toBe(201);
  return id;
}
const on = () => h.switchOn(apps.admin, boss, { enabled: false, salary_advance: true });
async function asked(amount = 1000) {
  await on();
  await staffFile();
  const res = await app("post", "", { amount, signature: SIGNATURE });
  expect(res.status).toBe(201);
  return res.body.current;
}

describe("who can ask", () => {
  test("off until finance switches it on, and it works without job submissions", async () => {
    await staffFile();
    expect((await app("get")).body).toMatchObject({ enabled: false });
    expect((await app("post", "", { amount: 100, signature: SIGNATURE })).body.code).toBe("OFF");
    await on();
    expect((await app("get")).body).toMatchObject({ enabled: true, can_ask: true, max: 2500, currency: "QAR", current: null });
    expect((await request(apps.tech).get("/api/technicians/papers/summary").set(tech.auth)).body).toMatchObject({ enabled: false, salary_advance: true });
  });

  test("no staff file, no salary, new, on probation: each says why, and none can ask", async () => {
    await on();
    expect((await app("get")).body).toMatchObject({ can_ask: false, why: "no_file", max: null });
    const id = await staffFile({ start: h.dayFrom(-20), basic: null });
    expect((await app("get")).body).toMatchObject({ why: "not_yet", started: h.dayFrom(-20) });
    await HrEmployee.updateOne({ _id: id }, { $set: { startDate: new Date("2023-01-01T12:00:00Z") } });
    expect((await app("get")).body.why).toBe("no_pay");
    await HrEmployee.updateOne({ _id: id }, { $set: { probationEnd: new Date(`${h.dayFrom(10)}T12:00:00Z`) } });
    expect((await app("get")).body).toMatchObject({ why: "not_yet", from: h.dayFrom(11) });
    expect((await app("post", "", { amount: 100, signature: SIGNATURE })).status).toBe(409);
    expect(await HrAdvance.countDocuments()).toBe(0);
  });

  test("at most one month's basic salary, signed, and one request at a time however often it is sent", async () => {
    await on();
    await staffFile();
    expect((await app("post", "", { amount: 2501, signature: SIGNATURE })).body).toMatchObject({ code: "TOO_MUCH", max: 2500 });
    expect((await app("post", "", { amount: 0, signature: SIGNATURE })).body.code).toBe("BAD_AMOUNT");
    expect((await app("post", "", { amount: 100 })).body.code).toBe("SIGN_FIRST");
    expect((await app("post", "", { amount: 100, signature: "data:image/png;base64,aGVsbG8gd29ybGQ=" })).body.code).toBe("SIGN_FIRST");
    const all = await Promise.all([1, 2, 3].map(() => app("post", "", { amount: 1000, signature: SIGNATURE })));
    expect(all.some((r) => r.status === 201)).toBe(true);
    expect(await HrAdvance.countDocuments()).toBe(1);
    expect(await HrIssuedDocument.countDocuments()).toBe(1);
    expect((await app("get")).body).toMatchObject({ can_ask: false, why: "waiting", current: { amount: 1000, status: "requested" } });
  });

  test("the form holds the words that were signed; nobody else can read it; it can be cancelled while it waits", async () => {
    const current = await asked();
    const form = (await app("get", `/${current.id}/form`)).body.form;
    expect(form.data).toMatchObject({ company: { legal_name: "Sample Company L.L.C." }, advance: { amount: 1000 } });
    expect(form.data.wording).toBeTruthy();
    expect(form.data.signature.image).toBe(SIGNATURE);
    const other = await h.technician();
    expect((await app("get", `/${current.id}/form`, undefined, other)).status).toBe(404);
    expect((await app("post", `/${current.id}/cancel`, {}, other)).status).toBe(409);
    expect((await app("post", `/${current.id}/cancel`, {})).body).toMatchObject({ can_ask: true, current: { status: "cancelled" } });
    expect((await app("post", `/${current.id}/cancel`, {})).body.code).toBe("DECIDED");
  });
});

describe("HR or finance, whoever is first", () => {
  test("finance: only an admin opens and answers it; the name goes on the form; the technician is told", async () => {
    const current = await asked();
    const list = await fin("get", "", undefined, finance);
    expect(list.body).toMatchObject({ can_decide: false, summary: { waiting: 1, to_send: 0 } });
    expect(list.body.rows[0]).toMatchObject({ id: current.id, amount: 1000, status: "requested", source: "app" });
    expect((await fin("get", `/${current.id}`, undefined, finance)).status).toBe(403);
    expect((await fin("post", `/${current.id}/decision`, { action: "approve", amount: 1000 }, finance)).status).toBe(403);

    const one = (await fin("get", `/${current.id}`)).body;
    expect(one).toMatchObject({ basic: 2500, monthly_limit: 250 });
    expect(one.terms.every((t) => t.ok)).toBe(true);
    const ok = await fin("post", `/${current.id}/decision`, { action: "approve", amount: 800, first_month: one.first_month });
    expect(ok.status).toBe(200);
    const seen = (await app("get")).body;
    expect(seen).toMatchObject({ can_ask: false, why: "paying_back", current: { status: "approved", approved_amount: 800, left: 800, paid: null, decided_in: "finance" } });
    const form = (await app("get", `/${current.id}/form`)).body.form.data;
    expect(form.approval).toMatchObject({ status: "approved", name: "Finance Tester", amount: 800 });
    expect(form.advance.amount).toBe(1000);
    expect(postToTechApi).toHaveBeenCalledWith("/api/technicians/internal/notice", expect.objectContaining({ event: "salaryAdvanceUpdated", technician_id: tech.id }));
    expect(await Notification.countDocuments({ technician_id: tech.id })).toBe(1);
    // HR sees it answered.
    const late = await hr("post", `/advances/${current.id}/decision`, { action: "refuse", note: "Too late" });
    expect(late.status).toBe(409);
  });

  test("both answer at the same moment: one answer stands", async () => {
    const current = await asked();
    const month = (await fin("get", `/${current.id}`)).body.first_month;
    const both = await Promise.all([
      fin("post", `/${current.id}/decision`, { action: "approve", amount: 1000, first_month: month }),
      hr("post", `/advances/${current.id}/decision`, { action: "refuse", note: "Not this month" }),
    ]);
    expect(both.filter((r) => r.status === 200)).toHaveLength(1);
    expect(both.filter((r) => r.status === 409)).toHaveLength(1);
    expect(await Notification.countDocuments({ technician_id: tech.id })).toBe(1);
  });

  test("the money: any finance user marks it as sent, once", async () => {
    const current = await asked();
    const pay = (body, auth = finance) => fin("post", `/${current.id}/paid`, body, auth);
    expect((await pay({ method: "fawran" })).body.code).toBe("NOT_TO_SEND");
    const month = (await fin("get", `/${current.id}`)).body.first_month;
    await fin("post", `/${current.id}/decision`, { action: "approve", amount: 1000, first_month: month });
    expect((await fin("get", "", undefined, finance)).body.summary.to_send).toBe(1);
    expect((await pay({ method: "gold" })).body.code).toBe("BAD_METHOD");
    expect((await pay({ method: "fawran", date: h.dayFrom(1) })).body.code).toBe("BAD_DATE");
    expect((await pay({ method: "fawran", reference: "FW-9" })).status).toBe(200);
    expect((await pay({ method: "cash" })).body.code).toBe("NOT_TO_SEND");
    expect((await app("get")).body.current.paid).toMatchObject({ method: "fawran", reference: "FW-9", day: h.today() });
  });

  test("refused: the reason reaches the technician, who can ask again", async () => {
    const current = await asked();
    expect((await hr("post", `/advances/${current.id}/decision`, { action: "refuse", note: "Please ask again next month" })).status).toBe(200);
    expect((await app("get")).body).toMatchObject({ can_ask: true, current: { status: "refused", note: "Please ask again next month", decided_in: "hr" } });
  });
});
