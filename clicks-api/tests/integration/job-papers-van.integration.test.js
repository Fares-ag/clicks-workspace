/**
 * Van receipts and the batteries in the vans (docs/specs/job-papers.md):
 * counted into stock, used on a job at their cost, counted again, and a
 * missing one taken off the technician's next money request.
 */
jest.mock("../../clicks-admin-api/src/utils/techApiNotify", () => ({ postToTechApi: jest.fn(async () => true) }));
const h = require("../helpers/papers");
const {
  Job,
  MoneyRequest,
  PaperMoneyLine,
  RepairProcedure,
  TechnicianSettlement,
  VanBatteryLot,
  VanBatteryMissing,
  VanReceipt,
} = require("../../clicks-shared/models");

const { request } = h;
let apps;
let tech;
let finance;
let boss;

beforeAll(async () => {
  apps = await h.startApps();
  await TechnicianSettlement.createIndexes();
});
afterAll(() => apps.stop());
beforeEach(async () => {
  await h.freshDb();
  tech = await h.technician();
  boss = await h.financeAuth(apps.admin, "admin");
  finance = await h.financeAuth(apps.admin);
  await h.switchOn(apps.admin, boss);
});

const fin = (method, path, body) => request(apps.admin)[method](`/api/finance${path}`).set(finance).send(body);
async function vanReceipt(set = {}) {
  const pic = await h.photo(apps.tech, tech, "receipt");
  return request(apps.tech)
    .post("/api/technicians/papers/van-receipts")
    .set(tech.auth)
    .send({ client_id: h.newId(), kind: "batteries", photo: pic.id, total: 3900, paid_with: "company", shop: "Sample Batteries", receipt_no: "V-10", ...set });
}
const LINES = [
  { size: "70 ah", quantity: 10, unit_cost: 260 },
  { size: "100Ah", quantity: 5, unit_cost: 260 },
];

describe("van receipts", () => {
  test("sent once however often the phone tries; counted: batteries in stock, money finance sent stays out of the settlement", async () => {
    const clientId = h.newId();
    const first = await vanReceipt({ client_id: clientId });
    expect(first.status).toBe(201);
    expect((await vanReceipt({ client_id: clientId })).body.receipt.id).toBe(first.body.receipt.id);
    expect(await VanReceipt.countDocuments()).toBe(1);
    const id = first.body.receipt.id;

    expect((await fin("post", `/papers/van-receipts/${id}/count`, {})).body.code).toBe("NO_BATTERIES");
    const off = await fin("post", `/papers/van-receipts/${id}/count`, { lines: [LINES[0]] });
    expect(off.body).toMatchObject({ code: "NOT_THE_TOTAL", sum: 2600 });
    const ok = await fin("post", `/papers/van-receipts/${id}/count`, { lines: LINES, originals_received: true });
    expect(ok.status).toBe(200);
    expect(ok.body.receipt).toMatchObject({ status: "counted", batteries: 15 });
    expect((await fin("post", `/papers/van-receipts/${id}/count`, { lines: LINES })).body.code).toBe("DONE");
    expect(await PaperMoneyLine.countDocuments()).toBe(0);
    const stock = (await fin("get", "/papers/van-batteries")).body;
    expect(stock).toMatchObject({ total: 15, value: 3900, missing: 0 });
    expect(stock.rows.map((r) => [r.size, r.expected])).toEqual(expect.arrayContaining([["70Ah", 10], ["100Ah", 5]]));
  });

  test("petrol from the customers' cash goes in the settlement as petrol", async () => {
    const made = await fin("post", "/settlements", { technician_id: tech.id, period_from: h.today(), period_to: h.today() });
    const res = await vanReceipt({ kind: "petrol", total: 85, paid_with: "customer_cash", receipt_no: "" });
    expect((await fin("post", `/papers/van-receipts/${res.body.receipt.id}/count`, {})).status).toBe(200);
    expect((await TechnicianSettlement.findById(made.body.settlement._id)).entries[0]).toMatchObject({ type: "petrol", amount: 85 });
  });

  test("sent back, photographed again, counted", async () => {
    const res = await vanReceipt({ kind: "petrol", total: 85, paid_with: "own" });
    const id = res.body.receipt.id;
    expect((await fin("post", `/papers/van-receipts/${id}/send-back`, { reason: "not_clear" })).status).toBe(200);
    const summary = await request(apps.tech).get("/api/technicians/papers/summary").set(tech.auth);
    expect(summary.body.sent_back).toBe(1);
    const again = (body) => request(apps.tech).post(`/api/technicians/papers/van-receipts/${id}/photo`).set(tech.auth).send(body);
    expect((await again({ photo: res.body.receipt.photo })).body.code).toBe("TAKE_AGAIN");
    const pic = await h.photo(apps.tech, tech, "receipt");
    expect((await again({ photo: pic.id })).body.receipt.status).toBe("waiting");
    expect((await again({ photo: pic.id })).status).toBe(200);
  });
});

describe("batteries in the van", () => {
  const add = (body = {}) => fin("post", "/papers/van-batteries", { technician_id: tech.id, size: "70Ah", quantity: 2, unit_cost: 260, ...body });

  test("a job uses one: it leaves the van and its cost goes on the bill line; the last one is used once", async () => {
    await add({ quantity: 1 });
    const jobs = [await h.doneJob(tech, { job_reference: "1" }), await h.doneJob(tech, { job_reference: "2" })];
    const line = await RepairProcedure.create({ job_id: jobs[0]._id, technician_id: tech.id, name: "Battery 70Ah", description: "Battery", quantity: 1, price: 450, cost: 0 });
    for (const job of jobs) await h.submitJob(apps.tech, tech, job);
    expect((await fin("post", `/papers/jobs/${jobs[0]._id}/accept`, {})).body.code).toBe("BATTERY_NEEDED");
    const lot = (await fin("get", `/papers/jobs/${jobs[0]._id}`)).body.van_batteries[0];
    expect(lot).toMatchObject({ size: "70Ah", left: 1, unit_cost: 260 });
    const both = await Promise.all(jobs.map((job) => fin("post", `/papers/jobs/${job._id}/accept`, { van_lot_id: lot.id })));
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await VanBatteryLot.findById(lot.id)).left).toBe(0);
    if (both[0].status === 200) expect((await RepairProcedure.findById(line._id)).cost).toBe(260);
    expect(await PaperMoneyLine.countDocuments()).toBe(0);
  });

  test("a count finds one missing: charged, then taken off the next money request once", async () => {
    await add({ quantity: 3 });
    const count = (counted) => fin("post", "/papers/van-batteries/count", { technician_id: tech.id, size: "70Ah", counted });
    const short = await count(2);
    expect(short.body).toMatchObject({ expected: 3, counted: 2, missing: { quantity: 1, value: 260, status: "open" } });
    const id = short.body.missing.id;
    expect((await fin("post", `/papers/van-batteries/missing/${id}`, { action: "not_charge" })).body.code).toBe("REASON_NEEDED");
    expect((await fin("post", `/papers/van-batteries/missing/${id}`, { action: "charge" })).body.status).toBe("charged");

    await h.doneJob(tech, { job_reference: "SAN-1" });
    const asked = await request(apps.tech)
      .post("/api/technicians/money-requests")
      .set(tech.auth)
      .send({ purpose: "battery_stock", amount: 500, job: "SAN-1", shop: "Sample Batteries", note: "For the van" });
    expect(asked.status).toBe(201);
    const requestId = asked.body.request.id;
    expect((await fin("post", `/money-requests/${requestId}/approve`, { batch_number: "B-1", amount: 500 })).status).toBe(200);
    const row = (await fin("get", "/money-requests?status=approved")).body.requests.find((r) => String(r.id) === String(requestId));
    expect(row.missing_batteries).toHaveLength(1);
    const sent = await fin("post", `/money-requests/${requestId}/sent`, { amount: 240, date: h.today(), reference: "FW-1", method: "fawran", missing_battery_ids: [id] });
    expect(sent.status).toBe(200);
    expect(await MoneyRequest.findById(requestId).lean()).toMatchObject({ amount_sent: 240, deduction: 260 });
    expect(await VanBatteryMissing.findById(id).lean()).toMatchObject({ status: "deducted", quantity: 1 });
  });

  test("counted again and it is there: found, back in the van", async () => {
    await add({ quantity: 3 });
    const count = (counted) => fin("post", "/papers/van-batteries/count", { technician_id: tech.id, size: "70 ah", counted });
    const id = (await count(2)).body.missing.id;
    expect((await count(5)).body.code).toBe("MORE_THAN_EXPECTED");
    expect((await count(3)).status).toBe(200);
    expect((await VanBatteryMissing.findById(id)).status).toBe("found");
    expect((await fin("get", "/papers/van-batteries")).body.rows[0].expected).toBe(3);
  });

  test("another technician's battery cannot be used", async () => {
    const other = await h.technician();
    const lot = (await add({ technician_id: other.id })).body.lot;
    const job = await h.doneJob(tech);
    await h.submitJob(apps.tech, tech, job);
    expect((await fin("post", `/papers/jobs/${job._id}/accept`, { van_lot_id: lot.id })).body.code).toBe("NONE_LEFT");
    expect((await Job.findById(job._id)).papers_status).toBe("submitted");
  });
});
