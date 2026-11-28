const request = require("supertest");
const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const { adminToken, technicianToken, bearer } = require("../helpers/tokens");
const { seedAdmin } = require("../helpers/seed");
const Job = require("../../clicks-shared/models/Job");
const Source = require("../../clicks-shared/models/Source");
const { Technician } = require("../../clicks-shared/models");

/**
 * Data Analysis: the one-request Overview ("dashboard"), the trend that used
 * to fail, and the tabs that used to hold the server's only thread.
 *
 * The jobs are seeded once. The endpoints keep their answers for 90 seconds,
 * so every test reads the same data instead of fighting that memory.
 */

const DAY = 24 * 60 * 60 * 1000;
const MIN = 60 * 1000;

let adminApp;
let sources;
let techs;

function ymd(date) {
  const qatar = new Date(date.getTime() + 3 * 60 * 60 * 1000);
  return qatar.toISOString().slice(0, 10);
}

const PERIOD = {
  from: ymd(new Date(Date.now() - 30 * DAY)),
  to: ymd(new Date()),
  jobStatus: "completed",
  view: "canonical",
  excludeHistoricalImport: "true",
};

function get(path, query = PERIOD, token = adminToken("Super Admin")) {
  return request(adminApp).get(`/api/data-analysis/${path}`).query(query).set(bearer(token));
}

function job({
  phone,
  issue,
  jobType,
  make,
  model,
  price,
  source,
  tech,
  daysAgo,
  status = "completed",
  rating,
  arrivalMinutes,
  payment,
  legacyId,
}) {
  // 10:00 Qatar time on that day, so the hour is the same wherever this runs.
  const day = new Date(Date.now() - daysAgo * DAY);
  const at = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), 7, 0, 0));
  const assigned = new Date(at.getTime() + 2 * MIN);
  const arrived = arrivalMinutes ? new Date(assigned.getTime() + arrivalMinutes * MIN) : null;
  const started = new Date((arrived || assigned).getTime() + 2 * MIN);
  const completed = new Date(started.getTime() + 30 * MIN);
  const doc = {
    clientName: `Customer ${phone}`,
    clientMobileNumber: `+974${phone}`,
    search_phone: `974${phone}`,
    search_name: `customer ${phone}`,
    vehicleMake: make,
    vehicleModel: model,
    licensePlate: "",
    issue,
    location: "The Pearl",
    locationCoordinates: { type: "Point", coordinates: [51.5512, 25.3708] },
    dateTime: at,
    jobType,
    assignedTechnician: tech._id,
    price,
    source: source._id,
    job_status: status,
    payment_status: status === "completed" ? "paid" : "unpaid",
    createdAt: at,
    updatedAt: at,
  };
  if (status === "completed") {
    Object.assign(doc, { assigned_at: assigned, started_at: started, completed_at: completed });
    if (arrived) doc.arrived_at = arrived;
    if (payment) doc.payment_method = payment;
    if (rating) Object.assign(doc, { rating, rated_at: completed });
  }
  if (status === "cancelled") doc.cancelled_at = new Date(at.getTime() + 5 * MIN);
  if (legacyId) doc.legacy_id = legacyId;
  return doc;
}

beforeAll(async () => {
  await connectTestDb();
  adminApp = require("../../clicks-admin-api/src/createApp").createAdminApp();
  await clearCollections();
  await seedAdmin();
  sources = [
    await Source.create({ mainSourceName: "Call Center", isActive: true, subSources: [] }),
    await Source.create({ mainSourceName: "WhatsApp", isActive: true, subSources: [] }),
  ];
  techs = [];
  for (const [i, name] of ["Ahmed", "Khalid"].entries()) {
    techs.push(
      await Technician.create({
        firstName: name,
        lastName: "Tech",
        email: `da-tech-${i}@local.test`,
        phone: `+9745550100${i}`,
        password: "x",
        applicationStatus: "Approved",
        isActive: true,
        currentStatus: "Offline",
      })
    );
  }
  const [s1, s2] = sources;
  const [t1, t2] = techs;
  await Job.insertMany([
    // ---- this period ----
    job({ phone: "50000111", issue: "battery replacement", jobType: "Battery Replacement", make: "Toyota", model: "Camry", price: 300, source: s1, tech: t1, daysAgo: 5, rating: 5, arrivalMinutes: 20, payment: "cash" }),
    job({ phone: "50000111", issue: "Battery replacement", jobType: "Battery Replacement", make: "toyota", model: "camry", price: 500, source: s1, tech: t1, daysAgo: 4, rating: 4, arrivalMinutes: 40, payment: "card" }),
    job({ phone: "50000222", issue: "flat tyre", jobType: "Flat Tire", make: "toyota", model: "landcruiser", price: 100, source: s2, tech: t2, daysAgo: 3, arrivalMinutes: 30, payment: "cash" }),
    job({ phone: "50000333", issue: "Towing", jobType: "Towing", make: "Nissan", model: "Patrol", price: 200, source: s2, tech: t2, daysAgo: 3 }),
    job({ phone: "50000444", issue: "Towing", jobType: "Towing", make: "Nissan", model: "Patrol", price: 250, source: s2, tech: t2, daysAgo: 2, status: "cancelled" }),
    // historical import: hidden unless asked for
    job({ phone: "50000999", issue: "Towing", jobType: "Towing", make: "Nissan", model: "Patrol", price: 999, source: s2, tech: t2, daysAgo: 2, legacyId: 9001 }),
    // ---- the 31 days before it ----
    job({ phone: "50000111", issue: "Jump start", jobType: "Jump Start", make: "Toyota", model: "Camry", price: 100, source: s1, tech: t1, daysAgo: 45 }),
    job({ phone: "50000555", issue: "Jump start", jobType: "Jump Start", make: "Kia", model: "Sportage", price: 100, source: s1, tech: t1, daysAgo: 45 }),
  ]);
});

afterAll(async () => {
  await disconnectTestDb();
});

describe("Data Analysis dashboard: one request for the Overview", () => {
  test("headline numbers match the old overview endpoint", async () => {
    const [dash, overview] = await Promise.all([get("dashboard"), get("overview")]);
    expect(dash.status).toBe(200);
    expect(overview.status).toBe(200);

    expect(dash.body.jobs).toBe(4);
    expect(dash.body.revenue).toBe(1100);
    expect(dash.body.avgTicket).toBe(275);
    expect(dash.body.uniqueCustomers).toBe(3);
    expect(dash.body.repeatCustomers).toBe(1);

    for (const key of ["jobs", "revenue", "avgTicket", "uniqueCustomers", "repeatCustomers", "repeatRate"]) {
      expect(dash.body[key]).toBe(overview.body[key]);
    }
    expect(dash.body.coverage).toEqual(overview.body.coverage);
    // 800 of the 1,100 came from the one customer who booked twice.
    expect(dash.body.repeatRevenueShare).toBe(72.7);
  });

  test("compares with the period before, of the same length", async () => {
    const { body } = await get("dashboard");
    expect(body.previous.jobs).toBe(2);
    expect(body.previous.revenue).toBe(200);
    expect(body.changes.jobs).toBe(100);
    expect(body.changes.revenue).toBe(450);
    expect(body.changes.uniqueCustomers).toBe(50);
  });

  test("no comparison when the filter has no dates (All time)", async () => {
    const { status, body } = await get("dashboard", { jobStatus: "completed", excludeHistoricalImport: "true" });
    expect(status).toBe(200);
    expect(body.jobs).toBe(6);
    expect(body.previous).toBeNull();
    expect(body.changes).toBeNull();
    expect(body.customerSplit).toBeNull();
  });

  test("the trend has one point per day with the empty days filled in", async () => {
    const { body } = await get("dashboard");
    const { grain, items } = body.trend;
    expect(grain).toBe("day");
    expect(items.length).toBeGreaterThanOrEqual(30);
    expect(items.reduce((sum, row) => sum + row.jobs, 0)).toBe(4);
    expect(items.reduce((sum, row) => sum + row.revenue, 0)).toBe(1100);
    expect(items.filter((row) => row.jobs === 0).length).toBeGreaterThan(20);
    for (let i = 1; i < items.length; i += 1) {
      const gap = new Date(`${items[i].key}T00:00:00Z`) - new Date(`${items[i - 1].key}T00:00:00Z`);
      expect(gap).toBe(DAY);
    }
  });

  test("a long period is drawn by month and marks the months it only partly covers", async () => {
    const { body } = await get("dashboard", {
      ...PERIOD,
      from: ymd(new Date(Date.now() - 365 * DAY)),
    });
    const { grain, items } = body.trend;
    expect(grain).toBe("month");
    expect(items.length).toBeGreaterThanOrEqual(12);
    expect(items.reduce((sum, row) => sum + row.jobs, 0)).toBe(6);
    // Whole months in the middle are never marked.
    expect(items.slice(1, -1).some((row) => row.partial)).toBe(false);
  });

  test("issues, services, sources, areas and makes are cleaned and ranked", async () => {
    const { body } = await get("dashboard");
    expect(body.topIssues[0]).toMatchObject({ id: "battery_replacement", count: 2, revenue: 800, share: 50 });
    expect(body.services[0]).toMatchObject({ jobType: "Battery Replacement", count: 2, avgTicket: 400 });
    expect(body.sources.map((row) => [row.name, row.count]).sort()).toEqual([
      ["Call Center", 2],
      ["WhatsApp", 2],
    ]);
    // "Toyota", "toyota" and "toyota landcruiser" are one make.
    expect(body.topMakes[0]).toMatchObject({ make: "Toyota", count: 3 });
    expect(body.topAreas[0]).toMatchObject({ areaId: "the_pearl", count: 4 });
    const paid = Object.fromEntries(body.payments.map((row) => [row.method, row.count]));
    expect(paid.cash).toBe(2);
    expect(paid.card).toBe(1);
  });

  test("busiest times: a weekday by hour grid in Qatar time", async () => {
    const { body } = await get("dashboard");
    const { matrix, hours, weekdays, busiest } = body.time;
    expect(matrix).toHaveLength(7);
    expect(matrix.every((row) => row.length === 24)).toBe(true);
    expect(matrix.flat().reduce((sum, n) => sum + n, 0)).toBe(4);
    expect(hours.reduce((sum, row) => sum + row.count, 0)).toBe(4);
    expect(weekdays.reduce((sum, row) => sum + row.count, 0)).toBe(4);
    expect(busiest.count).toBeGreaterThanOrEqual(1);
    expect(matrix[busiest.weekday - 1][busiest.hour]).toBe(busiest.count);
  });

  test("ratings, time to arrive, technicians, cancellations, new and returning", async () => {
    const { body } = await get("dashboard");
    expect(body.ratings).toMatchObject({ rated: 2, average: 4.5, ratedShare: 50 });
    expect(body.ratings.distribution.find((row) => row.stars === 5).count).toBe(1);

    expect(body.durations.arrival).toMatchObject({ jobs: 3, median: 30, average: 30 });
    expect(body.durations.onSite).toMatchObject({ jobs: 4, median: 30 });

    const ahmed = body.technicians.find((row) => row.name.startsWith("Ahmed"));
    const khalid = body.technicians.find((row) => row.name.startsWith("Khalid"));
    expect(ahmed).toMatchObject({ count: 2, revenue: 800, rating: 4.5, rated: 2, arrivalMinutes: 30 });
    expect(khalid).toMatchObject({ count: 2, revenue: 300, rating: null, arrivalMinutes: 30 });

    // 4 completed + 1 cancelled were requested in the period; the import is left out.
    expect(body.statuses).toMatchObject({ total: 5, cancelled: 1, cancelRate: 20 });
    // One of the three customers had a job before this period.
    expect(body.customerSplit).toEqual({ new: 2, returning: 1 });
  });

  test("the historical import is counted only when asked for", async () => {
    const { body } = await get("dashboard", { ...PERIOD, excludeHistoricalImport: "false" });
    expect(body.jobs).toBe(5);
    expect(body.revenue).toBe(2099);
  });

  test("only full admins may read it", async () => {
    const asTech = await get("dashboard", PERIOD, technicianToken(techs[0]._id));
    expect([401, 403]).toContain(asTech.status);
    const anonymous = await request(adminApp).get("/api/data-analysis/dashboard").query(PERIOD);
    expect(anonymous.status).toBe(401);
  });
});

describe("Data Analysis tabs that used to fail or stall", () => {
  test("/trends answers (the function behind it was missing)", async () => {
    const [trends, dash] = await Promise.all([get("trends"), get("dashboard")]);
    expect(trends.status).toBe(200);
    expect(trends.body.grain).toBe("day");
    expect(trends.body.items).toEqual(dash.body.trend.items);
  });

  test("/vehicles groups spellings into makes and models, each with its top issue", async () => {
    const started = Date.now();
    const { status, body } = await get("vehicles");
    expect(status).toBe(200);
    expect(Date.now() - started).toBeLessThan(5000);
    expect(body.makes.find((row) => row.make === "Toyota").count).toBe(3);
    const camry = body.models.find((row) => row.make === "Toyota" && /camry/i.test(row.model));
    expect(camry.count).toBe(2);
    expect(camry.topIssue).toBe("Battery replacement");
    const patrol = body.models.find((row) => row.make === "Nissan");
    expect(patrol.topIssue).toBe("Towing");
  });

  test("/vehicles in raw view still answers", async () => {
    const { status, body } = await get("vehicles", { ...PERIOD, view: "raw" });
    expect(status).toBe(200);
    expect(body.models.length).toBeGreaterThan(0);
  });

  test("/services nests the issues under each service", async () => {
    const { status, body } = await get("services");
    expect(status).toBe(200);
    const battery = body.items.find((row) => row.jobType === "Battery Replacement");
    expect(battery.count).toBe(2);
    expect(battery.issues.map((row) => row.label)).toContain("Battery replacement");
    const towing = body.items.find((row) => row.jobType === "Towing");
    expect(towing.issues.map((row) => row.label)).toEqual(["Towing"]);
  });

  test("/time carries the weekday by hour grid as well as the two totals", async () => {
    const { status, body } = await get("time");
    expect(status).toBe(200);
    expect(body.hours).toHaveLength(24);
    expect(body.weekdays).toHaveLength(7);
    expect(body.matrix).toHaveLength(7);
    expect(body.matrix.flat().reduce((sum, n) => sum + n, 0)).toBe(4);
    // Created at 10:00 Qatar time and finished 34 to 74 minutes later.
    expect(body.hours[10].count + body.hours[11].count).toBe(4);
  });

  test("/crosstabs issue by make counts every job once", async () => {
    const { status, body } = await get("crosstabs", { ...PERIOD, rows: "issue", cols: "make" });
    expect(status).toBe(200);
    expect(body.cells.reduce((sum, cell) => sum + cell.count, 0)).toBe(4);
    const rowKey = body.rows.find((row) => row.label === "Battery replacement").key;
    const colKey = body.cols.find((col) => col.label === "Toyota").key;
    expect(body.cells.find((cell) => cell.rowKey === rowKey && cell.colKey === colKey).count).toBe(2);
  });
});
