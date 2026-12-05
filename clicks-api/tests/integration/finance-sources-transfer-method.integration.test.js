/**
 * Finance portal, owner's list of 5 Dec 2026:
 *  1. the jobs list shows each job's source and sub source, and filters by them;
 *  2. the money request list filters on every tab (day asked, not only day sent);
 *  3. the transfer method: chosen when marking a request sent, shown, and
 *     filtered on (requests sent before it existed were Fawran);
 *  4. (the date asked is shown by the portal; nothing on the server.)
 */
const request = require("supertest");

jest.mock("../../clicks-admin-api/src/utils/techApiNotify", () => ({
  postToTechApi: jest.fn(async () => true),
}));
const { postToTechApi } = require("../../clicks-admin-api/src/utils/techApiNotify");
const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const { seedCompletedJob, seedFinanceUser, seedTechnician } = require("../helpers/seed");
const {
  Job,
  MoneyRequest,
  Notification,
  Source,
  TechnicianSettlement,
} = require("../../clicks-shared/models");

let adminApp;
let auth;

beforeAll(async () => {
  await connectTestDb();
  await TechnicianSettlement.createIndexes();
  adminApp = require("../../clicks-admin-api/src/createApp").createAdminApp();
});

afterAll(async () => {
  await disconnectTestDb();
});

beforeEach(async () => {
  await clearCollections();
  postToTechApi.mockClear();
  const password = "finance-sources-pass";
  const user = await seedFinanceUser(password);
  const login = await request(adminApp).post("/api/finance/auth/login").send({ email: user.email, password });
  expect(login.status).toBe(200);
  auth = { Authorization: `Bearer ${login.body.accessToken}` };
});

const get = (path) => request(adminApp).get(path).set(auth);
const post = (path, body) => request(adminApp).post(path).set(auth).send(body);

describe("jobs: source and sub source", () => {
  async function jobsWithSources() {
    const google = await Source.create({
      mainSourceName: "Google",
      subSources: [{ name: "Ads" }, { name: "Maps" }, { name: "Ads" }],
    });
    const partner = await Source.create({
      mainSourceName: "Insurance partner",
      subSources: [{ name: "QIC" }],
      isActive: false,
    });
    const technician = await seedTechnician();
    const a = await seedCompletedJob({ technician, source: google, price: 100 });
    const b = await seedCompletedJob({ technician, source: google, price: 200 });
    const c = await seedCompletedJob({ technician, source: partner, price: 300 });
    await Job.updateOne({ _id: a._id }, { $set: { subSource: "Ads", job_reference: "SAN-1" } });
    await Job.updateOne({ _id: b._id }, { $set: { subSource: "Maps", job_reference: "SAN-2" } });
    await Job.updateOne({ _id: c._id }, { $set: { subSource: "", job_reference: "SAN-3" } });
    return { google, partner };
  }
  const refs = (res) => res.body.jobs.map((job) => job.job_reference).sort();

  test("each row carries its source name and sub source", async () => {
    await jobsWithSources();
    const res = await get("/api/finance/jobs");
    expect(res.status).toBe(200);
    const byRef = Object.fromEntries(res.body.jobs.map((job) => [job.job_reference, job]));
    expect(byRef["SAN-1"].source).toMatchObject({ mainSourceName: "Google" });
    expect(byRef["SAN-1"].subSource).toBe("Ads");
    expect(byRef["SAN-3"].source).toMatchObject({ mainSourceName: "Insurance partner" });
    expect(byRef["SAN-3"].subSource).toBe("");
  });

  test("filter by source, by sub source, and both; the totals follow", async () => {
    const { google, partner } = await jobsWithSources();
    expect(refs(await get(`/api/finance/jobs?source_id=${google._id}`))).toEqual(["SAN-1", "SAN-2"]);
    expect(refs(await get(`/api/finance/jobs?source_id=${partner._id}`))).toEqual(["SAN-3"]);
    expect(refs(await get(`/api/finance/jobs?source_id=${google._id}&sub_source=Maps`))).toEqual(["SAN-2"]);
    expect(refs(await get("/api/finance/jobs?sub_source=Ads"))).toEqual(["SAN-1"]);
    // A bad id is ignored, as the other id filters are.
    expect(refs(await get("/api/finance/jobs?source_id=nope"))).toEqual(["SAN-1", "SAN-2", "SAN-3"]);
    const summary = await get(`/api/finance/jobs/summary?source_id=${google._id}`);
    expect(summary.body.count).toBe(2);
    expect(summary.body.revenue).toBe(300);
  });

  test("the CSV ends with Source and Sub Source", async () => {
    const { google } = await jobsWithSources();
    const res = await get(`/api/finance/jobs/export.csv?source_id=${google._id}`);
    expect(res.status).toBe(200);
    const lines = res.text.split("\r\n");
    const header = lines[0].split(",");
    expect(header.slice(-2)).toEqual(["Source", "Sub Source"]);
    const rows = lines.slice(1).map((line) => line.split(",").slice(-2));
    expect(rows).toEqual(expect.arrayContaining([["Google", "Ads"], ["Google", "Maps"]]));
    expect(rows).toHaveLength(2);
  });

  test("the sources list has every source, inactive ones too, with sub sources once each", async () => {
    await jobsWithSources();
    const res = await get("/api/finance/sources");
    expect(res.status).toBe(200);
    expect(res.body.sources).toEqual([
      expect.objectContaining({ name: "Google", isActive: true, subSources: ["Ads", "Maps"] }),
      expect.objectContaining({ name: "Insurance partner", isActive: false, subSources: ["QIC"] }),
    ]);
    expect((await request(adminApp).get("/api/finance/sources")).status).toBe(401);
  });
});

describe("money requests: filters on every tab and the transfer method", () => {
  async function requests() {
    const omar = await seedTechnician({ firstName: "Omar", lastName: "Khalid", phone: "+97455512345", email: "omar@test.local" });
    const ravi = await seedTechnician({ firstName: "Ravi", lastName: "Kumar", phone: "+97466698765", email: "ravi@test.local" });
    const rows = await MoneyRequest.create([
      { number: 3001, technician_id: omar._id, purpose: "job_part", amount_requested: 100, status: "waiting" },
      { number: 3002, technician_id: ravi._id, purpose: "battery_stock", amount_requested: 250, status: "waiting" },
      { number: 3003, technician_id: omar._id, purpose: "battery_stock", amount_requested: 400, status: "waiting" },
      { number: 3004, technician_id: ravi._id, purpose: "job_part", amount_requested: 90, amount_approved: 80, status: "approved" },
      // Sent before methods existed: Fawran.
      { number: 3005, technician_id: omar._id, purpose: "job_part", amount_requested: 50, amount_approved: 50, amount_sent: 50, status: "sent", sent_date: "2026-12-01" },
      { number: 3006, technician_id: ravi._id, purpose: "job_part", amount_requested: 70, amount_approved: 70, amount_sent: 70, status: "sent", sent_date: "2026-12-02", transfer_method: "cash" },
      { number: 3007, technician_id: ravi._id, purpose: "battery_stock", amount_requested: 600, amount_approved: 600, amount_sent: 600, status: "sent", sent_date: "2026-12-03", transfer_method: "bank_transfer", fawran_reference: "QNB-7781" },
      { number: 3008, technician_id: omar._id, purpose: "job_part", amount_requested: 30, status: "refused", refused_reason: "Too much" },
    ]);
    // Days asked, on Qatar's clock (UTC+3): 3001 on 30 Nov, 3002 at 01:00
    // on 1 Dec (still 30 Nov in UTC), 3003 on 2 Dec.
    const asked = {
      3001: "2026-11-30T10:00:00Z",
      3002: "2026-11-30T22:00:00Z",
      3003: "2026-12-02T10:00:00Z",
    };
    for (const row of rows) {
      if (asked[row.number]) {
        await MoneyRequest.collection.updateOne({ _id: row._id }, { $set: { createdAt: new Date(asked[row.number]) } });
      }
    }
    return { omar, ravi, byNumber: Object.fromEntries(rows.map((row) => [row.number, row])) };
  }
  const list = (query) => get(`/api/finance/money-requests?${query}`);
  const numbers = (res) => res.body.requests.map((r) => r.number).sort();

  test("Waiting: search, purpose and the day asked (market days, inclusive)", async () => {
    await requests();
    expect(numbers(await list("status=waiting"))).toEqual([3001, 3002, 3003]);
    expect(numbers(await list("status=waiting&search=omar"))).toEqual([3001, 3003]);
    expect(numbers(await list("status=waiting&purpose=battery_stock"))).toEqual([3002, 3003]);
    expect(numbers(await list("status=waiting&asked_from=2026-12-01"))).toEqual([3002, 3003]);
    expect(numbers(await list("status=waiting&asked_to=2026-11-30"))).toEqual([3001]);
    expect(numbers(await list("status=waiting&asked_from=2026-12-01&asked_to=2026-12-01"))).toEqual([3002]);
    // Not a day: ignored.
    expect(numbers(await list("status=waiting&asked_from=2026-02-30&asked_to=soon"))).toEqual([3001, 3002, 3003]);
  });

  test("every tab adds up its money: asked, approved to send, sent", async () => {
    await requests();
    const waiting = await list("status=waiting");
    expect(waiting.body.amount_total).toBe(750);
    expect(waiting.body.sent_total).toBeUndefined();
    expect((await list("status=waiting&purpose=battery_stock")).body.amount_total).toBe(650);
    expect((await list("status=approved")).body.amount_total).toBe(80);
    const sent = await list("status=sent");
    expect(sent.body.amount_total).toBe(720);
    expect(sent.body.sent_total).toBe(720);
    expect((await list("status=refused,cancelled")).body.amount_total).toBe(30);
  });

  test("summary cards: the whole picture whatever the filters; sent this month by the day sent", async () => {
    const { byNumber } = await requests();
    const { marketToday } = require("../../clicks-shared/services/moneyRequests");
    // 3005 and 3006 sent today (this month); 3007 sent long ago.
    await MoneyRequest.updateMany({ _id: { $in: [byNumber[3005]._id, byNumber[3006]._id] } }, { $set: { sent_date: marketToday() } });
    await MoneyRequest.updateOne({ _id: byNumber[3007]._id }, { $set: { sent_date: "2025-01-15" } });
    await MoneyRequest.create({ number: 3009, technician_id: byNumber[3001].technician_id, purpose: "job_part", amount_requested: 20, status: "cancelled" });

    const expected = {
      waiting: { count: 3, amount: 750, oldest_at: "2026-11-30T10:00:00.000Z" },
      approved: { count: 1, amount: 80 },
      sent: { count: 3, amount: 720, month: marketToday().slice(0, 7), month_count: 2, month_amount: 120 },
      refused: { count: 2, cancelled: 1 },
    };
    expect((await list("status=waiting")).body.summary).toEqual(expected);
    // Filters narrow the list and its total, never the cards.
    const filtered = await list("status=sent&search=ravi&transfer_method=cash");
    expect(filtered.body.total).toBe(1);
    expect(filtered.body.summary).toEqual(expected);
  });

  test("Sent: the transfer method is shown and filtered on; old rows are Fawran", async () => {
    await requests();
    const sent = await list("status=sent");
    const methods = Object.fromEntries(sent.body.requests.map((r) => [r.number, [r.transfer_method, r.transfer_method_label]]));
    expect(methods).toEqual({
      3005: ["fawran", "Fawran"],
      3006: ["cash", "Cash"],
      3007: ["bank_transfer", "Bank transfer"],
    });
    expect(numbers(await list("status=sent&transfer_method=fawran"))).toEqual([3005]);
    expect(numbers(await list("status=sent&transfer_method=cash"))).toEqual([3006]);
    expect(numbers(await list("status=sent&transfer_method=bank_transfer"))).toEqual([3007]);
    expect(numbers(await list("status=sent&transfer_method=pigeon"))).toEqual([3005, 3006, 3007]);
    // The transfer reference is searchable whatever the method.
    expect(numbers(await list("status=sent&search=qnb-77"))).toEqual([3007]);
    // Not sent yet: no method.
    const waiting = await list("status=waiting");
    expect(waiting.body.requests.every((r) => r.transfer_method === "")).toBe(true);
  });

  test("marking sent records the method; the settlement line and the technician's message name it", async () => {
    const { ravi, byNumber } = await requests();
    const today = new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const draft = await post("/api/finance/settlements", {
      technician_id: ravi._id,
      period_from: today,
      period_to: today,
    });
    expect(draft.status).toBe(201);

    const id = byNumber[3004]._id;
    const bad = await post(`/api/finance/money-requests/${id}/sent`, { amount: 80, method: "pigeon" });
    expect(bad.status).toBe(400);
    expect(bad.body.code).toBe("INVALID_METHOD");

    const sent = await post(`/api/finance/money-requests/${id}/sent`, { amount: 80, method: "cash" });
    expect(sent.status).toBe(200);
    expect(sent.body.request).toMatchObject({ status: "sent", transfer_method: "cash", transfer_method_label: "Cash" });

    const settlement = await TechnicianSettlement.findById(draft.body.settlement._id).lean();
    const lines = settlement.entries.filter((entry) => String(entry.money_request_id) === String(id));
    expect(lines.map((line) => line.type).sort()).toEqual(["fawran_from_company", "work_expense_fawran"]);
    expect(lines.find((line) => line.type === "fawran_from_company").note).toBe("MR-3004: Parts · Cash");
    // Cash To Collect is the same either way: the two lines cancel out.
    expect(settlement.totals.cash_to_collect).toBe(0);

    const inbox = await Notification.findOne({ technician_id: ravi._id, type: "money_request" }).lean();
    expect(inbox.body).toBe("Finance sent QAR 80 to you in cash (MR-3004).");
    expect(postToTechApi).toHaveBeenCalledWith(
      "/api/technicians/internal/money-request-updated",
      expect.objectContaining({ status: "sent", body: "Finance sent QAR 80 to you in cash (MR-3004)." })
    );
  });

  test("no method given (the admin website, older pages): Fawran", async () => {
    const { byNumber } = await requests();
    const id = byNumber[3004]._id;
    const sent = await post(`/api/finance/money-requests/${id}/sent`, { amount: 80, reference: "FW-1" });
    expect(sent.status).toBe(200);
    expect(sent.body.request).toMatchObject({ transfer_method: "fawran", fawran_reference: "FW-1" });
    const stored = await MoneyRequest.findById(id).lean();
    expect(stored.transfer_method).toBe("fawran");
    expect(stored.history.at(-1).note).toBe("Fawran FW-1");
  });
});
