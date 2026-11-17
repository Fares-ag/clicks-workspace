/**
 * The admin heat map's data: squares of jobs for the heat, and the busiest
 * areas with their names.
 */
const request = require("supertest");
const mongoose = require("mongoose");
const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const { seedAdmin } = require("../helpers/seed");
const { adminToken, bearer } = require("../helpers/tokens");
const { Job } = require("../../clicks-shared/models");
const { setAreaLookupForTests, pickAreaName } = require("../../clicks-shared/utils/areaName");

let adminApp;
let seq = 0;

beforeAll(async () => {
  await connectTestDb();
  adminApp = require("../../clicks-admin-api/src/createApp").createAdminApp();
});

afterAll(async () => {
  setAreaLookupForTests();
  await disconnectTestDb();
});

beforeEach(async () => {
  await clearCollections();
  await seedAdmin();
  setAreaLookupForTests(async () => null);
});

const admin = () => bearer(adminToken("Super Admin"));

/** `count` jobs at one place, straight into the collection (fast). */
function jobsAt(lat, lng, count, jobType = "Flat Tire") {
  const docs = [];
  for (let i = 0; i < count; i += 1) {
    docs.push({
      _id: new mongoose.Types.ObjectId(),
      clientName: "Heat Test",
      issue: jobType,
      jobType,
      job_status: "completed",
      dateTime: new Date("2026-11-10T09:00:00.000Z"),
      createdAt: new Date(),
      locationCoordinates: {
        type: "Point",
        // a few metres apart, inside the same square
        coordinates: [lng + i * 0.00001, lat + i * 0.00001],
      },
    });
  }
  return Job.collection.insertMany(docs);
}

/** A view of Doha at zoom 11 (squares of 0.004 degrees), nudged per call so
 *  each test asks for a view nobody has cached. */
function view(extra = {}) {
  seq += 1;
  return {
    north: 25.45 + seq * 0.0001,
    south: 25.0,
    east: 51.75,
    west: 51.2,
    zoom: 11,
    ...extra,
  };
}

const heatmap = (query) =>
  request(adminApp).get("/api/jobs/heatmap").set(admin()).query(query);

describe("heat map data", () => {
  test("squares come busiest first and add up to the jobs in view", async () => {
    await jobsAt(25.286, 51.531, 30);
    await jobsAt(25.166, 51.598, 12);
    await jobsAt(25.33, 51.45, 3);

    const res = await heatmap(view());
    expect(res.status).toBe(200);
    const weights = res.body.points.map((p) => p.weight);
    expect(weights).toEqual([...weights].sort((a, b) => b - a));
    expect(weights[0]).toBe(30);
    expect(res.body.stats.inView).toBe(45);
    expect(res.body.stats.gridSize).toBe(0.004);
  });

  test("busiest areas do not sit on top of each other", async () => {
    // One busy place that straddles two neighbouring squares, and two others.
    // At zoom 11 an area square is 0.02 degrees wide; 51.52 is an edge.
    await jobsAt(25.2861, 51.519, 40);
    await jobsAt(25.2861, 51.521, 35); // the square next door
    await jobsAt(25.166, 51.598, 20);
    await jobsAt(25.33, 51.45, 10);

    const res = await heatmap(view());
    const spots = res.body.hotspots;
    expect(spots.map((s) => s.count)).toEqual([40, 20, 10]);
    for (const spot of spots) {
      expect(spot.bounds.north).toBeGreaterThan(spot.bounds.south);
    }
  });

  test("a busy area carries its name, looked up once per place", async () => {
    const asked = [];
    setAreaLookupForTests(async (lat, lng) => {
      asked.push(`${lat.toFixed(2)},${lng.toFixed(2)}`);
      return lat > 25.25 ? "Al Sadd" : "Al Wakra";
    });
    await jobsAt(25.286, 51.531, 30);
    await jobsAt(25.166, 51.598, 12);

    const first = await heatmap(view());
    expect(first.body.hotspots.map((s) => s.name)).toEqual(["Al Sadd", "Al Wakra"]);

    const again = await heatmap(view());
    expect(again.body.hotspots.map((s) => s.name)).toEqual(["Al Sadd", "Al Wakra"]);
    expect(asked).toHaveLength(2);
  });

  test("two squares of the same named area are one entry", async () => {
    setAreaLookupForTests(async (lat) => (lat > 25.25 ? "Al Sadd" : "Al Wakra"));
    await jobsAt(25.286, 51.531, 30);
    await jobsAt(25.33, 51.45, 25); // far from the first, same name
    await jobsAt(25.166, 51.598, 12);

    const res = await heatmap(view());
    expect(res.body.hotspots.map((s) => [s.name, s.count])).toEqual([
      ["Al Sadd", 55],
      ["Al Wakra", 12],
    ]);
  });

  test("no name when the lookup fails: the list still loads", async () => {
    setAreaLookupForTests(async () => {
      throw new Error("lookup down");
    });
    await jobsAt(25.286, 51.531, 5);
    const res = await heatmap(view());
    expect(res.status).toBe(200);
    expect(res.body.hotspots[0]).toMatchObject({ count: 5, name: null });
  });

  test("a job-type filter is not answered from another filter's cache", async () => {
    await jobsAt(25.286, 51.531, 9, "Flat Tire");
    await jobsAt(25.286, 51.531, 4, "Towing");
    const query = view();

    const all = await heatmap(query);
    expect(all.body.stats.inView).toBe(13);
    const towing = await heatmap({ ...query, jobType: "Towing" });
    expect(towing.body.stats.inView).toBe(4);
  });
});

describe("reading an area name from a Google answer", () => {
  const part = (name, ...types) => ({ long_name: name, types });

  test("the most local name wins", () => {
    const results = [
      { address_components: [part("Doha", "locality"), part("Qatar", "country")] },
      { address_components: [part("Al Sadd", "sublocality", "sublocality_level_1")] },
      { address_components: [part("Fereej Al Nasr", "neighborhood")] },
    ];
    expect(pickAreaName(results)).toBe("Fereej Al Nasr");
    expect(pickAreaName(results.slice(0, 2))).toBe("Al Sadd");
    expect(pickAreaName(results.slice(0, 1))).toBe("Doha");
  });

  test("nothing usable gives null", () => {
    expect(pickAreaName([])).toBeNull();
    expect(pickAreaName([{ address_components: [part("Qatar", "country")] }])).toBeNull();
    expect(pickAreaName(undefined)).toBeNull();
  });
});
