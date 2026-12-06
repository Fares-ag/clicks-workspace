// Owner, 6 Dec 2026:
//  - Start Job is allowed within 500 m of the customer's pin (was 200 m);
//  - Arrived is set by where the phone is, within 500 m of the pin, never by
//    the technician's word: a request from further away is refused.
const request = require("supertest");
const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const { technicianToken, bearer } = require("../helpers/tokens");
const {
  JOB_LAT,
  JOB_LNG,
  seedArrivedJob,
  seedCustomerJob,
  seedTechnician,
  farTechCoords,
  nearTechCoords,
} = require("../helpers/seed");
const Job = require("../../clicks-shared/models/Job");
const Technician = require("../../clicks-shared/models/Technician");
const TechnicianActivityLog = require("../../clicks-shared/models/TechnicianActivityLog");
const {
  jobStartMaxMeters,
  jobArriveMaxMeters,
} = require("../../clicks-shared/utils/jobProximity");

let techApp;

// One degree of latitude is about 111.2 km.
const north = (meters) => ({ latitude: JOB_LAT + meters / 111195, longitude: JOB_LNG });

const arrive = (job, tech, body) =>
  request(techApp)
    .post(`/api/jobs/${job._id}/arrive`)
    .set(bearer(technicianToken(tech._id)))
    .send(body);

const start = (job, tech, body) =>
  request(techApp)
    .post(`/api/jobs/${job._id}/start`)
    .set(bearer(technicianToken(tech._id)))
    .send(body);

async function logOf(jobId, event) {
  for (let i = 0; i < 40; i += 1) {
    // eslint-disable-next-line no-await-in-loop
    const log = await TechnicianActivityLog.findOne({ job_id: jobId, event }).lean();
    if (log) return log;
    // eslint-disable-next-line no-await-in-loop
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  return null;
}

beforeAll(async () => {
  await connectTestDb();
  ({ app: techApp } = require("../../clicks-customer-tech-api/src/createApp").createTechApp());
});

afterAll(async () => {
  await disconnectTestDb();
});

beforeEach(async () => {
  await clearCollections();
});

describe("the limits", () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env.JOB_START_MAX_METERS = saved.JOB_START_MAX_METERS;
    process.env.JOB_ARRIVE_MAX_METERS = saved.JOB_ARRIVE_MAX_METERS;
  });

  test("both are 500 m unless the server is told otherwise", () => {
    delete process.env.JOB_START_MAX_METERS;
    delete process.env.JOB_ARRIVE_MAX_METERS;
    expect(jobStartMaxMeters()).toBe(500);
    expect(jobArriveMaxMeters()).toBe(500);

    process.env.JOB_START_MAX_METERS = "350";
    process.env.JOB_ARRIVE_MAX_METERS = "nonsense";
    expect(jobStartMaxMeters()).toBe(350);
    expect(jobArriveMaxMeters()).toBe(500);
  });
});

describe("Arrived is set only near the customer's place", () => {
  test("2 km away: refused, the job stays en route, and the log says why", async () => {
    const tech = await seedTechnician();
    const job = await seedCustomerJob({ technician: tech, jobStatus: "en_route" });

    const res = await arrive(job, tech, farTechCoords());

    expect(res.status).toBe(400);
    expect(res.body.code).toBe("TOO_FAR_TO_ARRIVE");
    expect(res.body.maxMeters).toBe(500);
    expect(res.body.distanceMeters).toBeGreaterThan(1500);
    const stored = await Job.findById(job._id).lean();
    expect(stored.job_status).toBe("en_route");
    expect(stored.arrived_at).toBeFalsy();
    const log = await logOf(job._id, "job.arrive_blocked");
    expect(log).toBeTruthy();
    expect(log.metadata.reason).toBe("too_far");
  });

  test("600 m away: refused. 450 m away: arrived", async () => {
    const tech = await seedTechnician();
    const job = await seedCustomerJob({ technician: tech, jobStatus: "en_route" });

    const far = await arrive(job, tech, { ...north(600), automatic: true });
    expect(far.status).toBe(400);
    expect(far.body.code).toBe("TOO_FAR_TO_ARRIVE");

    const near = await arrive(job, tech, { ...north(450), automatic: true });
    expect(near.status).toBe(200);
    expect(near.body.job_status).toBe("arrived");
    const stored = await Job.findById(job._id).lean();
    expect(stored.job_status).toBe("arrived");
    expect(stored.arrived_at).toBeTruthy();
  });

  test("the technician's word alone is not enough: no position, no arrival", async () => {
    const tech = await seedTechnician();
    const job = await seedCustomerJob({ technician: tech, jobStatus: "en_route" });

    const res = await arrive(job, tech, {});

    expect(res.status).toBe(400);
    expect(res.body.code).toBe("LOCATION_REQUIRED");
    expect((await Job.findById(job._id).lean()).job_status).toBe("en_route");
  });

  test("with no position sent, the last tracked place decides", async () => {
    const tech = await seedTechnician();
    const job = await seedCustomerJob({ technician: tech, jobStatus: "en_route" });
    const far = farTechCoords();
    await Technician.updateOne(
      { _id: tech._id },
      { $set: { currentLocation: { type: "Point", coordinates: [far.longitude, far.latitude] } } }
    );
    expect((await arrive(job, tech, {})).status).toBe(400);

    await Technician.updateOne(
      { _id: tech._id },
      { $set: { currentLocation: { type: "Point", coordinates: [JOB_LNG, JOB_LAT] } } }
    );
    const res = await arrive(job, tech, {});
    expect(res.status).toBe(200);
    expect(res.body.job_status).toBe("arrived");
  });

  test("a job the technician added themselves is not measured", async () => {
    const tech = await seedTechnician();
    const job = await seedCustomerJob({ technician: tech, jobStatus: "en_route" });
    await Job.updateOne({ _id: job._id }, { $set: { created_by_technician: tech._id } });

    const res = await arrive(job, tech, farTechCoords());

    expect(res.status).toBe(200);
    expect(res.body.job_status).toBe("arrived");
  });

  test("a job with no pin has nothing to measure against", async () => {
    const tech = await seedTechnician();
    const job = await seedCustomerJob({ technician: tech, jobStatus: "en_route" });
    await Job.updateOne(
      { _id: job._id },
      { $set: { location: "Villa 12, Al Waab" }, $unset: { locationCoordinates: 1 } }
    );

    const res = await arrive(job, tech, farTechCoords());

    expect(res.status).toBe(200);
    expect(res.body.job_status).toBe("arrived");
  });
});

describe("Start Job is allowed within 500 m", () => {
  test("450 m away starts; 600 m away does not", async () => {
    const tech = await seedTechnician();
    const refused = await seedArrivedJob({ technician: tech });
    const far = await start(refused, tech, north(600));
    expect(far.status).toBe(400);
    expect(far.body.maxMeters).toBe(500);
    expect(far.body.error).toMatch(/within 500m/i);

    const res = await start(refused, tech, north(450));
    expect(res.status).toBe(200);
    expect(res.body.job_status).toBe("in_progress");
    expect(res.body.distanceMeters).toBeGreaterThan(400);
    expect(res.body.distanceMeters).toBeLessThanOrEqual(500);
  });

  test("the whole way: en route, arrived by position, started", async () => {
    const tech = await seedTechnician();
    const job = await seedCustomerJob({ technician: tech, jobStatus: "en_route" });

    expect((await start(job, tech, nearTechCoords())).status).toBe(400); // not arrived yet
    expect((await arrive(job, tech, { ...north(300), automatic: true })).status).toBe(200);
    const res = await start(job, tech, north(300));
    expect(res.status).toBe(200);
    expect(res.body.job_status).toBe("in_progress");
  });
});
