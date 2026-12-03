/**
 * Filters on the money request list (owner, 3 Dec 2026: "in money request in
 * sent add filters"): purpose, the day sent (from and to), and a search by
 * request number, job, Fawran reference, or technician name or phone. The Sent list also gives
 * the total sent across every page of the filter. The same list serves the
 * finance portal, so both are checked.
 */
const request = require("supertest");

const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const { seedAdmin, seedFinanceUser, seedTechnician } = require("../helpers/seed");
const { adminToken, bearer } = require("../helpers/tokens");
const { MoneyRequest } = require("../../clicks-shared/models");

const ADMIN_ID = "507f1f77bcf86cd799439011";

let adminApp;

beforeAll(async () => {
  await connectTestDb();
  adminApp = require("../../clicks-admin-api/src/createApp").createAdminApp();
});

afterAll(async () => {
  await disconnectTestDb();
});

beforeEach(async () => {
  await clearCollections();
});

async function setup() {
  await seedAdmin({ _id: ADMIN_ID, role: "Super Admin" });
  const omar = await seedTechnician({ firstName: "Omar", lastName: "Khalid", phone: "+97455512345", email: "omar@test.local" });
  const ravi = await seedTechnician({ firstName: "Ravi", lastName: "Kumar", phone: "+97466698765", email: "ravi@test.local" });
  const sent = (number, technician, purpose, amount, sentDate, extra = {}) => ({
    number,
    technician_id: technician._id,
    purpose,
    amount_requested: amount,
    amount_approved: amount,
    amount_sent: amount,
    status: "sent",
    sent_date: sentDate,
    sent_at: new Date(`${sentDate}T09:00:00Z`),
    ...extra,
  });
  await MoneyRequest.create([
    sent(2001, omar, "job_part", 350, "2026-11-28", { job_reference: "SAN-4821" }),
    sent(2002, omar, "battery_stock", 1200, "2026-12-01", { fawran_reference: "FWR88213" }),
    sent(2003, ravi, "job_part", 80.5, "2026-12-02", { job_reference: "SAN-5007" }),
    sent(2004, ravi, "battery_stock", 600, "2026-12-03"),
    // Not sent: never in the Sent list, whatever the filter.
    { number: 2005, technician_id: omar._id, purpose: "job_part", amount_requested: 90, status: "waiting" },
  ]);
  return { omar, ravi, admin: bearer(adminToken("Super Admin", ADMIN_ID)) };
}

const list = (auth, query) => request(adminApp).get(`/api/finance-overview/money-requests?${query}`).set(auth);
const numbers = (res) => res.body.requests.map((r) => r.number).sort();

test("the Sent list gives the total sent; tab counts are not narrowed by the filters", async () => {
  const { admin } = await setup();
  const all = await list(admin, "status=sent");
  expect(all.status).toBe(200);
  expect(all.body.total).toBe(4);
  expect(all.body.sent_total).toBe(2230.5);

  const filtered = await list(admin, "status=sent&purpose=battery_stock");
  expect(numbers(filtered)).toEqual([2002, 2004]);
  expect(filtered.body.sent_total).toBe(1800);
  expect(filtered.body.counts).toMatchObject({ sent: 4, waiting: 1 });

  // Other tabs: no total.
  const waiting = await list(admin, "status=waiting");
  expect(waiting.body.sent_total).toBeUndefined();
});

test("purpose, day sent from and to (inclusive), and bad values ignored", async () => {
  const { admin } = await setup();
  expect(numbers(await list(admin, "status=sent&purpose=job_part"))).toEqual([2001, 2003]);
  expect(numbers(await list(admin, "status=sent&sent_from=2026-12-01"))).toEqual([2002, 2003, 2004]);
  expect(numbers(await list(admin, "status=sent&sent_to=2026-12-01"))).toEqual([2001, 2002]);
  const range = await list(admin, "status=sent&sent_from=2026-12-01&sent_to=2026-12-02");
  expect(numbers(range)).toEqual([2002, 2003]);
  expect(range.body.sent_total).toBe(1280.5);
  expect(numbers(await list(admin, "status=sent&purpose=fuel&sent_from=yesterday"))).toEqual([2001, 2002, 2003, 2004]);
});

test("search by request number, job, Fawran reference, technician name or phone", async () => {
  const { admin } = await setup();
  expect(numbers(await list(admin, "status=sent&search=MR-2003"))).toEqual([2003]);
  expect(numbers(await list(admin, "status=sent&search=2002"))).toEqual([2002]);
  expect(numbers(await list(admin, "status=sent&search=san-4821"))).toEqual([2001]);
  expect(numbers(await list(admin, "status=sent&search=fwr882"))).toEqual([2002]);
  expect(numbers(await list(admin, "status=sent&search=ravi"))).toEqual([2003, 2004]);
  expect(numbers(await list(admin, "status=sent&search=Omar%20Kh"))).toEqual([2001, 2002]);
  expect(numbers(await list(admin, "status=sent&search=6669"))).toEqual([2003, 2004]);
  expect(numbers(await list(admin, `status=sent&search=${encodeURIComponent("+974 5551")}`))).toEqual([2001, 2002]);
  // Regex characters are taken as text, and no match lists nothing.
  const none = await list(admin, `status=sent&search=${encodeURIComponent("(.*")}`);
  expect(none.status).toBe(200);
  expect(none.body.total).toBe(0);
  expect(none.body.sent_total).toBe(0);
  // Filters together.
  expect(numbers(await list(admin, "status=sent&search=ravi&purpose=battery_stock&sent_to=2026-12-03"))).toEqual([2004]);
});

test("the finance portal's list takes the same filters", async () => {
  await setup();
  const password = "money-request-pass";
  const user = await seedFinanceUser(password);
  const login = await request(adminApp).post("/api/finance/auth/login").send({ email: user.email, password });
  expect(login.status).toBe(200);
  const res = await request(adminApp)
    .get("/api/finance/money-requests?status=sent&search=omar&sent_from=2026-12-01")
    .set({ Authorization: `Bearer ${login.body.accessToken}` });
  expect(res.status).toBe(200);
  expect(res.body.requests.map((r) => r.number)).toEqual([2002]);
  expect(res.body.sent_total).toBe(1200);
});
