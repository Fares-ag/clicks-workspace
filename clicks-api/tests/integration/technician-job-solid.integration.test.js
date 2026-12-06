// Technician QA of 27 Nov 2026: the faults found in the job steps, each held
// here so it cannot come back.
//
//  - a step (en route, arrive, start, resume) is written only if the job is
//    still as the request read it: a cancel landing in between is not undone;
//  - the list of active jobs says who created a job and how a hold stands;
//  - taking a job off hold is written to the technician's log;
//  - junk positions are not stored as where a job was done;
//  - a job id that cannot be one answers 400 in plain words;
//  - the office tells the technician's app when it decides on a hold.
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
const TechnicianActivityLog = require("../../clicks-shared/models/TechnicianActivityLog");

let techApp;

beforeAll(async () => {
  await connectTestDb();
  ({ app: techApp } = require("../../clicks-customer-tech-api/src/createApp").createTechApp());
});

afterAll(async () => {
  await disconnectTestDb();
});

beforeEach(async () => {
  jest.restoreAllMocks();
  await clearCollections();
});

/**
 * The office cancels the job in the instant between the handler reading it
 * and saving it: the next `Job.findById(id)` hands the job back as it was
 * read, with the cancel already in the database.
 */
function cancelRightAfterTheNextRead(jobId) {
  const real = Job.findById.bind(Job);
  jest.spyOn(Job, "findById").mockImplementationOnce((id) =>
    (async () => {
      const doc = await real(id);
      await Job.updateOne(
        { _id: jobId },
        { $set: { job_status: "cancelled", cancelled_at: new Date(), cancelled_by: "admin" } }
      );
      return doc;
    })()
  );
}

async function heldJob(tech, before = "in_progress") {
  const job = await seedCustomerJob({ technician: tech, jobStatus: "on_hold" });
  await Job.updateOne(
    { _id: job._id },
    {
      $set: {
        status_before_hold: before,
        on_hold_at: new Date(),
        hold_reason: "Waiting for a part",
        en_route_at: new Date(),
        arrived_at: new Date(),
      },
    }
  );
  return job;
}

describe("a step is not written over a job the office has just changed", () => {
  test("arrive: a job cancelled in between stays cancelled, and the technician is told", async () => {
    const tech = await seedTechnician();
    const job = await seedCustomerJob({ technician: tech, jobStatus: "en_route" });
    cancelRightAfterTheNextRead(job._id);

    const res = await request(techApp)
      .post(`/api/jobs/${job._id}/arrive`)
      .set(bearer(technicianToken(tech._id)))
      .send(nearTechCoords());

    expect(res.status).toBe(409);
    expect(res.body.code).toBe("JOB_CHANGED");
    const stored = await Job.findById(job._id).lean();
    expect(stored.job_status).toBe("cancelled");
    expect(stored.arrived_at).toBeFalsy();
  });

  test("start: a job cancelled in between stays cancelled", async () => {
    const tech = await seedTechnician();
    const job = await seedArrivedJob({ technician: tech });
    cancelRightAfterTheNextRead(job._id);

    const res = await request(techApp)
      .post(`/api/jobs/${job._id}/start`)
      .set(bearer(technicianToken(tech._id)))
      .send(nearTechCoords());

    expect(res.status).toBe(409);
    const stored = await Job.findById(job._id).lean();
    expect(stored.job_status).toBe("cancelled");
    expect(stored.started_at).toBeFalsy();
    expect(stored.started_location).toBeUndefined();
  });

  test("resume: a job cancelled in between stays cancelled", async () => {
    const tech = await seedTechnician();
    const job = await heldJob(tech);
    cancelRightAfterTheNextRead(job._id);

    const res = await request(techApp)
      .post(`/api/jobs/${job._id}/resume`)
      .set(bearer(technicianToken(tech._id)))
      .send({});

    expect(res.status).toBe(409);
    expect((await Job.findById(job._id).lean()).job_status).toBe("cancelled");
  });

  test("a job given to another technician in between is not taken back", async () => {
    const tech = await seedTechnician();
    const other = await seedTechnician({ phone: "+97455550099", email: "other@test.local" });
    const job = await seedCustomerJob({ technician: tech, jobStatus: "en_route" });
    const real = Job.findById.bind(Job);
    jest.spyOn(Job, "findById").mockImplementationOnce((id) =>
      (async () => {
        const doc = await real(id);
        await Job.updateOne({ _id: job._id }, { $set: { assignedTechnician: other._id } });
        return doc;
      })()
    );

    const res = await request(techApp)
      .post(`/api/jobs/${job._id}/arrive`)
      .set(bearer(technicianToken(tech._id)))
      .send(nearTechCoords());

    expect(res.status).toBe(409);
    const stored = await Job.findById(job._id).lean();
    expect(stored.job_status).toBe("en_route");
    expect(String(stored.assignedTechnician)).toBe(String(other._id));
  });

  test("the ordinary steps still go through", async () => {
    const tech = await seedTechnician();
    const job = await seedCustomerJob({ technician: tech, jobStatus: "accepted" });
    const auth = bearer(technicianToken(tech._id));

    const enRoute = await request(techApp)
      .patch(`/api/jobs/${job._id}/status`)
      .set(auth)
      .send({ job_status: "en_route" });
    expect(enRoute.status).toBe(200);
    const arrive = await request(techApp).post(`/api/jobs/${job._id}/arrive`).set(auth).send(nearTechCoords());
    expect(arrive.status).toBe(200);
    const start = await request(techApp).post(`/api/jobs/${job._id}/start`).set(auth).send(nearTechCoords());
    expect(start.status).toBe(200);

    const stored = await Job.findById(job._id).lean();
    expect(stored.job_status).toBe("in_progress");
    expect(stored.en_route_at).toBeTruthy();
    expect(stored.arrived_at).toBeTruthy();
    expect(stored.started_location).toBeTruthy();
  });
});

describe("what the technician's list of jobs carries", () => {
  test("who created the job, and the stage a held job goes back to", async () => {
    const tech = await seedTechnician();
    const own = await seedCustomerJob({ technician: tech, jobStatus: "accepted" });
    await Job.updateOne({ _id: own._id }, { $set: { created_by_technician: tech._id } });
    const held = await heldJob(tech, "arrived");

    const res = await request(techApp)
      .get("/api/jobs/technician/session")
      .set(bearer(technicianToken(tech._id)));
    expect(res.status).toBe(200);

    const byId = Object.fromEntries(res.body.active_jobs.map((j) => [String(j._id), j]));
    expect(String(byId[String(own._id)].created_by_technician)).toBe(String(tech._id));
    expect(byId[String(held._id)].created_by_technician ?? null).toBeNull();
    expect(byId[String(held._id)].status_before_hold).toBe("arrived");
    expect(byId[String(held._id)].on_hold_at).toBeTruthy();
  });
});

describe("taking a job off hold", () => {
  test("is written to the technician's log", async () => {
    const tech = await seedTechnician();
    const job = await heldJob(tech);

    const res = await request(techApp)
      .post(`/api/jobs/${job._id}/resume`)
      .set(bearer(technicianToken(tech._id)))
      .send({});
    expect(res.status).toBe(200);
    expect(res.body.job_status).toBe("in_progress");

    let row = null;
    for (let i = 0; i < 40 && !row; i += 1) {
      // eslint-disable-next-line no-await-in-loop
      await new Promise((resolve) => setTimeout(resolve, 25));
      // eslint-disable-next-line no-await-in-loop
      row = await TechnicianActivityLog.findOne({ job_id: job._id, event: "job.resumed" }).lean();
    }
    expect(row).toBeTruthy();
    expect(row.category).toBe("job");
  });
});

describe("where a job was done: junk is not a place", () => {
  const junk = [
    ["zero, zero", { latitude: 0, longitude: 0 }],
    ["empty strings", { latitude: "", longitude: "" }],
    ["true and true", { latitude: true, longitude: true }],
    ["lists", { latitude: [], longitude: [] }],
    ["off the Earth", { latitude: 250, longitude: 51.5 }],
    ["one half missing", { latitude: 25.3 }],
  ];

  test.each(junk)("Complete with %s: the tracked position is used instead", async (_name, sent) => {
    const tech = await seedTechnician();
    const job = await seedInProgressCompletableJob({ technician: tech });

    const res = await request(techApp)
      .post(`/api/jobs/${job._id}/complete`)
      .set(bearer(technicianToken(tech._id)))
      .send({ job_reference: "JUNK-1", ...sent });
    expect(res.status).toBe(200);

    const stored = await Job.findById(job._id).lean();
    const place = stored.completed_location;
    // Either the technician's last tracked place or nothing: never the junk.
    if (place) {
      expect(place.latitude).not.toBe(0);
      expect(place.latitude).not.toBe(1);
      expect(Math.abs(place.latitude)).toBeLessThanOrEqual(90);
      expect(place.latitude).toBeGreaterThan(20);
    }
  });

  test("numbers sent as text are read as numbers", async () => {
    const tech = await seedTechnician();
    const job = await seedInProgressCompletableJob({ technician: tech });

    const res = await request(techApp)
      .post(`/api/jobs/${job._id}/complete`)
      .set(bearer(technicianToken(tech._id)))
      .send({ job_reference: "TXT-1", latitude: "25.6839", longitude: "51.5058" });
    expect(res.status).toBe(200);

    const stored = await Job.findById(job._id).lean();
    expect(stored.completed_location.latitude).toBeCloseTo(25.6839, 4);
    expect(stored.completed_location.longitude).toBeCloseTo(51.5058, 4);
  });
});

describe("a job id that cannot be one", () => {
  test.each([
    ["post", "/api/jobs/abc/arrive"],
    ["post", "/api/jobs/abc/start"],
    ["post", "/api/jobs/abc/resume"],
    ["post", "/api/jobs/not-an-id/complete"],
    ["patch", "/api/jobs/123/status"],
    ["get", "/api/jobs/abc"],
  ])("%s %s answers 400 in plain words", async (method, path) => {
    const tech = await seedTechnician();
    const res = await request(techApp)[method](path)
      .set(bearer(technicianToken(tech._id)))
      .send({});
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("INVALID_JOB_ID");
    expect(JSON.stringify(res.body)).not.toMatch(/Cast to ObjectId|CastError/);
  });

  test("the technician's own routes without an id are untouched", async () => {
    const tech = await seedTechnician();
    const res = await request(techApp)
      .get("/api/jobs/technician/session")
      .set(bearer(technicianToken(tech._id)));
    expect(res.status).toBe(200);
  });
});

describe("the office decided on a hold", () => {
  test("the technician's app is told to read its jobs again", async () => {
    const tech = await seedTechnician();
    const job = await heldJob(tech);
    const told = [];
    const before = techApp.get("notifyTechnicianJobEvent");
    techApp.set("notifyTechnicianJobEvent", async (...args) => {
      told.push(args);
      return true;
    });
    try {
      const res = await request(techApp)
        .post("/api/sos/notify-job-updated")
        .set("x-internal-secret", process.env.INTERNAL_API_SECRET)
        .send({ job_id: String(job._id), technician_id: String(tech._id), reason: "hold_approved" });
      expect(res.status).toBe(200);
    } finally {
      techApp.set("notifyTechnicianJobEvent", before);
    }

    expect(told).toHaveLength(1);
    expect(told[0][0]).toBe(String(tech._id));
    expect(told[0][1]).toBe("jobUpdated");
    expect(told[0][2]).toMatchObject({ job_id: String(job._id), reason: "hold_approved" });
  });

  test("needs the shared secret, and both ids", async () => {
    const noSecret = await request(techApp)
      .post("/api/sos/notify-job-updated")
      .send({ job_id: "a", technician_id: "b" });
    expect(noSecret.status).toBe(401);

    const noIds = await request(techApp)
      .post("/api/sos/notify-job-updated")
      .set("x-internal-secret", process.env.INTERNAL_API_SECRET)
      .send({ job_id: "a" });
    expect(noIds.status).toBe(400);
  });
});
