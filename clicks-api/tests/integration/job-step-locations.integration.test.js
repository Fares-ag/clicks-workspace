// Owner, 27 Nov 2026: record where a job was started AND where it was
// completed. A job can start in Doha, go to a garage, and be delivered and
// completed in Al Khor: both places are kept.
const request = require("supertest");
const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const { technicianToken, bearer } = require("../helpers/tokens");
const {
  seedArrivedJob,
  seedCustomerJob,
  seedInProgressCompletableJob,
  seedTechnician,
  nearTechCoords,
} = require("../helpers/seed");
const Job = require("../../clicks-shared/models/Job");
const Technician = require("../../clicks-shared/models/Technician");
const TechnicianActivityLog = require("../../clicks-shared/models/TechnicianActivityLog");
const { setAreaLookupForTests } = require("../../clicks-shared/utils/areaName");

let techApp;

// Al Khor, about 45 km north of Doha.
const AL_KHOR = { latitude: 25.6839, longitude: 51.5058 };

/**
 * Waits for the area name, which is written after the answer has gone out.
 * Gives up quietly after a second: the test then says what is missing.
 */
async function settle(jobId, field) {
  for (let i = 0; i < 40; i += 1) {
    // eslint-disable-next-line no-await-in-loop
    await new Promise((resolve) => setTimeout(resolve, 25));
    if (!jobId) continue;
    // eslint-disable-next-line no-await-in-loop
    const job = await Job.findById(jobId).select(field).lean();
    if (job?.[field]?.area) return;
  }
}

beforeAll(async () => {
  await connectTestDb();
  ({ app: techApp } = require("../../clicks-customer-tech-api/src/createApp").createTechApp());
});

afterAll(async () => {
  setAreaLookupForTests(null);
  await disconnectTestDb();
});

beforeEach(async () => {
  await clearCollections();
  // The area around a point, as Google would name it.
  setAreaLookupForTests(async (lat) => (lat > 25.5 ? "Al Khor" : "Al Sadd"));
});

describe("where a job was started and where it was completed", () => {
  test("Start Job keeps the phone's position, with the name of the area", async () => {
    const tech = await seedTechnician();
    const job = await seedArrivedJob({ technician: tech });
    const here = nearTechCoords();

    const res = await request(techApp)
      .post(`/api/jobs/${job._id}/start`)
      .set(bearer(technicianToken(tech._id)))
      .send(here);
    expect(res.status).toBe(200);
    await settle(job._id, "started_location");

    const stored = await Job.findById(job._id).lean();
    expect(stored.started_location.latitude).toBeCloseTo(here.latitude ?? here.lat, 5);
    expect(stored.started_location.longitude).toBeCloseTo(here.longitude ?? here.lng, 5);
    expect(stored.started_location.area).toBe("Al Sadd");
    expect(new Date(stored.started_location.at).getTime()).toBe(
      new Date(stored.started_at).getTime()
    );
    expect(stored.completed_location).toBeUndefined();
  });

  test("Complete keeps where it was finished, apart from where it began", async () => {
    const tech = await seedTechnician();
    const job = await seedInProgressCompletableJob({ technician: tech });
    // It began in Doha.
    await Job.updateOne(
      { _id: job._id },
      { $set: { started_location: { latitude: 25.2854, longitude: 51.531, area: "Al Sadd" } } }
    );

    const res = await request(techApp)
      .post(`/api/jobs/${job._id}/complete`)
      .set(bearer(technicianToken(tech._id)))
      .send({ job_reference: "KHOR-001", ...AL_KHOR });
    expect(res.status).toBe(200);
    expect(res.body.job_status).toBe("completed");
    await settle(job._id, "completed_location");

    const stored = await Job.findById(job._id).lean();
    expect(stored.completed_location).toMatchObject({ ...AL_KHOR, area: "Al Khor" });
    expect(stored.completed_location.at).toBeInstanceOf(Date);
    // The start is untouched: two places for one job.
    expect(stored.started_location).toMatchObject({
      latitude: 25.2854,
      longitude: 51.531,
      area: "Al Sadd",
    });

    const log = await TechnicianActivityLog.findOne({ job_id: job._id, event: "job.completed" }).lean();
    expect(log).toBeTruthy();
  });

  test("a phone that sends no position: the last place its tracking reported is used", async () => {
    const tech = await seedTechnician();
    await Technician.updateOne(
      { _id: tech._id },
      {
        $set: {
          currentLocation: { type: "Point", coordinates: [AL_KHOR.longitude, AL_KHOR.latitude] },
        },
      }
    );
    const job = await seedInProgressCompletableJob({ technician: tech });

    const res = await request(techApp)
      .post(`/api/jobs/${job._id}/complete`)
      .set(bearer(technicianToken(tech._id)))
      .send({ job_reference: "KHOR-002" });
    expect(res.status).toBe(200);

    const stored = await Job.findById(job._id).lean();
    expect(stored.completed_location).toMatchObject(AL_KHOR);
  });

  test("no position known at all: the job still completes, with no place recorded", async () => {
    const tech = await seedTechnician();
    const job = await seedInProgressCompletableJob({ technician: tech });

    const res = await request(techApp)
      .post(`/api/jobs/${job._id}/complete`)
      .set(bearer(technicianToken(tech._id)))
      .send({ job_reference: "NOPLACE-001" });
    expect(res.status).toBe(200);

    const stored = await Job.findById(job._id).lean();
    expect(stored.job_status).toBe("completed");
    expect(stored.completed_location).toBeUndefined();
  });

  test("an area that cannot be named leaves the point and an empty name", async () => {
    setAreaLookupForTests(async () => null);
    const tech = await seedTechnician();
    const job = await seedInProgressCompletableJob({ technician: tech });

    await request(techApp)
      .post(`/api/jobs/${job._id}/complete`)
      .set(bearer(technicianToken(tech._id)))
      .send({ job_reference: "NONAME-001", ...AL_KHOR });
    await settle();

    const stored = await Job.findById(job._id).lean();
    expect(stored.completed_location).toMatchObject({ ...AL_KHOR, area: "" });
  });

  test("arrival is logged with how far the phone was from the pin, and if GPS marked it", async () => {
    const tech = await seedTechnician();
    const job = await seedCustomerJob({ technician: tech, jobStatus: "en_route" });
    const here = nearTechCoords();

    const res = await request(techApp)
      .post(`/api/jobs/${job._id}/arrive`)
      .set(bearer(technicianToken(tech._id)))
      .send({ ...here, automatic: true });
    expect(res.status).toBe(200);
    expect(res.body.job_status).toBe("arrived");

    // The log is written after the answer.
    let log = null;
    for (let i = 0; i < 40 && !log; i += 1) {
      // eslint-disable-next-line no-await-in-loop
      await new Promise((resolve) => setTimeout(resolve, 25));
      // eslint-disable-next-line no-await-in-loop
      log = await TechnicianActivityLog.findOne({ job_id: job._id, event: "job.arrived" }).lean();
    }
    expect(log).toBeTruthy();
    expect(log.message).toMatch(/^Arrival marked by GPS/);
    expect(log.metadata.automatic).toBe(true);
    expect(log.metadata.distanceMeters).toBeLessThanOrEqual(200);
  });
});
