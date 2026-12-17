const request = require("supertest");
const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const { adminToken, technicianToken, bearer } = require("../helpers/tokens");
const { seedAdmin } = require("../helpers/seed");
const Lead = require("../../clicks-shared/models/Lead");
const Source = require("../../clicks-shared/models/Source");
const LostLeadReview = require("../../clicks-shared/models/LostLeadReview");

/**
 * Data Analysis > Lost leads: the saved reading of the lost leads, counted for
 * the chosen days beside every lead that came in over them. All made-up data.
 */

const DAY = 24 * 60 * 60 * 1000;
let adminApp;
let source;

function ymd(date) {
  return new Date(date.getTime() + 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
}
const LAST_30 = { from: ymd(new Date(Date.now() - 30 * DAY)), to: ymd(new Date()) };

function get(query = LAST_30, token = adminToken("Super Admin")) {
  return request(adminApp).get("/api/data-analysis/lost-leads").query(query).set(bearer(token));
}

// 10:00 Qatar time, n days ago.
function daysAgo(n) {
  const d = new Date(Date.now() - n * DAY);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 7, 0, 0));
}

let seq = 0;
async function lead({ line, status, days }) {
  seq += 1;
  const doc = await Lead.create({
    countryCode: "QA",
    clientName: `Sample ${seq}`,
    clientMobileNumber: `+9745560${String(seq).padStart(4, "0")}`,
    inquiry: "sample inquiry",
    source: source._id,
    subSource: line,
    status,
  });
  await Lead.collection.updateOne({ _id: doc._id }, { $set: { createdAt: daysAgo(days) } });
  return doc;
}

function reading(doc, days, fields) {
  return { lead: doc._id, created: daysAgo(days), lostAt: daysAgo(days), line: doc.subSource, ...fields };
}

beforeAll(async () => {
  await connectTestDb();
  adminApp = require("../../clicks-admin-api/src/createApp").createAdminApp();
  await clearCollections();
  await seedAdmin();
  source = await Source.create({ mainSourceName: "Call Center", isActive: true, subSources: [] });
});

afterAll(async () => {
  await disconnectTestDb();
});

describe("Data Analysis > Lost leads", () => {
  it("says there is no reading yet, and is for full admins only", async () => {
    const none = await get();
    expect(none.status).toBe(200);
    expect(none.body.review).toBeNull();

    const tech = await get(LAST_30, technicianToken("507f1f77bcf86cd799439099"));
    expect([401, 403]).toContain(tech.status);
  });

  it("counts the reading for the period beside all leads, and lists the leads behind a bar", async () => {
    // This period: Road Pro 4 leads (3 lost, 1 converted); Sanad Battery 2 (1 lost, 1 converted).
    const a = await lead({ line: "Road Pro", status: "lost", days: 3 });
    const b = await lead({ line: "Road Pro", status: "lost", days: 4 });
    const c = await lead({ line: "Road Pro", status: "lost", days: 5 });
    await lead({ line: "Road Pro", status: "converted", days: 5 });
    const d = await lead({ line: "Sanad Battery", status: "lost", days: 6 });
    await lead({ line: "Sanad Battery", status: "converted", days: 6 });
    // Long before the period: must not count in the last 30 days.
    const old = await lead({ line: "Road Pro", status: "lost", days: 90 });

    await LostLeadReview.create({
      countryCode: "QA",
      readAt: new Date(),
      readBy: "Claude",
      leadsRead: 5,
      findings: [{ title: "A third were never customers", text: "Made-up finding." }],
      leads: [
        reading(a, 3, { want: "battery", topic: "AGM battery", make: "Toyota", model: "Land Cruiser", why: "quoted_no_reply", price: 350, winnable: "yes", fix: "Follow up after quote", summary: "Quoted 350, no reply." }),
        reading(b, 4, { want: "battery", topic: "AGM battery", make: "Toyota", why: "price_too_high", price: 400, winnable: "yes", fix: "follow up after quote ", summary: "Said too much." }),
        reading(c, 5, { want: "other_company", topic: "Car dealer", company: "Tayseer", why: "looking_for_other_company", winnable: "no", summary: "Wrong number." }),
        reading(d, 6, { want: "tyre_new", topic: "Truck tyres", why: "service_not_offered", vehicle: "truck", winnable: "maybe", fix: "Truck tyre stock", summary: "Truck tyre not in stock." }),
        reading(old, 90, { want: "towing", why: "too_far", winnable: "maybe", summary: "Too far." }),
      ],
    });

    const res = await get();
    expect(res.status).toBe(200);
    const body = res.body;
    expect(body.review.findings[0].title).toBe("A third were never customers");
    expect(body.totals).toMatchObject({
      lost: 4,
      leadsInPeriod: 6,
      converted: 2,
      lostShare: 66.7,
      realCustomers: 3,
      notCustomers: 1,
      winnable: 2,
      maybe: 1,
      quoted: 2,
    });
    const roadPro = body.lines.find((l) => l.key === "Road Pro");
    expect(roadPro).toMatchObject({ lost: 3, realLost: 2, leads: 4, lossRate: 75 });
    expect(body.want[0]).toMatchObject({ key: "battery", count: 2, label: "Battery" });
    // The same fix typed twice is counted once with both leads.
    expect(body.fixes[0]).toMatchObject({ count: 2, yes: 2 });
    expect(body.prices.find((p) => p.key === "battery")).toMatchObject({ count: 2, avgQuoted: 375, lostOnPrice: 2 });
    expect(body.vehicles.find((v) => v.key === "truck").count).toBe(1);
    // Wrong numbers are left out of "why real customers were lost".
    expect(body.realWhy.map((w) => w.key)).not.toContain("wrong_number");
    expect(body.bands.find((b) => b.key === "morning").count).toBe(3);

    // What exactly they asked about, including what is not for us.
    expect(body.topics[0]).toMatchObject({ key: "AGM battery", count: 2, group: "Battery", realCustomers: 2 });
    expect(body.unrelated.map((t) => t.key).sort()).toEqual(["Car dealer", "Truck tyres"]);
    expect(body.companies).toEqual([expect.objectContaining({ key: "Tayseer", count: 1 })]);
    expect(body.makes).toEqual([expect.objectContaining({ key: "Toyota", count: 2 })]);
    expect(body.models).toEqual([expect.objectContaining({ key: "Toyota Land Cruiser", count: 1 })]);
    expect(body.totals).toMatchObject({ topics: 3, unrelated: 2, withCompany: 1, withCar: 2 });

    const agm = await get({ ...LAST_30, topic: "AGM battery" });
    expect(agm.body.list.total).toBe(2);
    expect(agm.body.list.rows[0]).toMatchObject({ topic: "AGM battery", car: "Toyota Land Cruiser" });
    expect((await get({ ...LAST_30, company: "Tayseer" })).body.list.total).toBe(1);
    expect((await get({ ...LAST_30, unrelated: "true" })).body.list.total).toBe(2);
    expect((await get({ ...LAST_30, make: "Toyota" })).body.list.total).toBe(2);

    const battery = await get({ ...LAST_30, want: "battery" });
    expect(battery.body.list.total).toBe(2);
    expect(battery.body.list.rows[0]).toMatchObject({ lead: String(a._id), want: "Battery", summary: "Quoted 350, no reply." });

    const all = await get({});
    expect(all.body.totals.lost).toBe(5);
  });

  it("shows the newest reading when there are two", async () => {
    await LostLeadReview.create({ countryCode: "QA", readAt: new Date(Date.now() - 60 * DAY), leadsRead: 0, findings: [{ title: "Older", text: "x" }] });
    const res = await get();
    expect(res.body.review.findings[0].title).toBe("A third were never customers");
  });
});
