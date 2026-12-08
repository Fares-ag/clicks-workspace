const request = require("supertest");
const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const { technicianToken, bearer } = require("../helpers/tokens");
const { seedInProgressCompletableJob, seedTechnician } = require("../helpers/seed");
const { Job, TechnicianActivityLog } = require("../../clicks-shared/models");

let techApp;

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

function complete(job, token, reference) {
  return request(techApp)
    .post(`/api/jobs/${job._id}/complete`)
    .set(bearer(token))
    .send({ job_reference: reference });
}

// The Job ID is the number in the technician's paper book: one number, one job.
describe("A technician cannot use the same Job ID on two jobs", () => {
  test("the second job with the same Job ID is refused and stays open", async () => {
    const tech = await seedTechnician();
    const token = technicianToken(tech._id);
    const first = await seedInProgressCompletableJob({ technician: tech });
    const second = await seedInProgressCompletableJob({ technician: tech });

    expect((await complete(first, token, "6363")).status).toBe(200);

    const res = await complete(second, token, "6363");
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("job_reference_repeated");
    expect(res.body.error).toMatch(/already used/i);
    // The app matches these two older sentences; the new one must not look like them.
    expect(res.body.error).not.toMatch(/job id is required|job id must be 64/i);

    const still = await Job.findById(second._id).lean();
    expect(still.job_status).toBe("in_progress");
    expect(still.job_reference || "").toBe("");
  });

  test("the refusal ignores letter case and spaces around the number", async () => {
    const tech = await seedTechnician();
    const token = technicianToken(tech._id);
    const first = await seedInProgressCompletableJob({ technician: tech });
    const second = await seedInProgressCompletableJob({ technician: tech });

    expect((await complete(first, token, "ab-12")).status).toBe(200);
    expect((await complete(second, token, "  AB-12 ")).status).toBe(400);
  });

  test("a Job ID is matched whole, and its symbols are not a pattern", async () => {
    const tech = await seedTechnician();
    const token = technicianToken(tech._id);
    const first = await seedInProgressCompletableJob({ technician: tech });
    const second = await seedInProgressCompletableJob({ technician: tech });
    const third = await seedInProgressCompletableJob({ technician: tech });

    expect((await complete(first, token, "6363")).status).toBe(200);
    // "63636" contains "6363" but is a different number.
    expect((await complete(second, token, "63636")).status).toBe(200);
    // "6.6." would match "6363" if the dots were read as a pattern.
    expect((await complete(third, token, "6.6.")).status).toBe(200);
  });

  test("the right number is accepted after a refusal", async () => {
    const tech = await seedTechnician();
    const token = technicianToken(tech._id);
    const first = await seedInProgressCompletableJob({ technician: tech });
    const second = await seedInProgressCompletableJob({ technician: tech });

    await complete(first, token, "6363");
    expect((await complete(second, token, "6363")).status).toBe(400);

    const ok = await complete(second, token, "6364");
    expect(ok.status).toBe(200);
    expect(ok.body.job_status).toBe("completed");
  });

  test("another technician may use the same number from their own book", async () => {
    const one = await seedTechnician();
    const two = await seedTechnician();
    const first = await seedInProgressCompletableJob({ technician: one });
    const second = await seedInProgressCompletableJob({ technician: two });

    expect((await complete(first, technicianToken(one._id), "6363")).status).toBe(200);
    expect((await complete(second, technicianToken(two._id), "6363")).status).toBe(200);
  });

  test("a cancelled job does not hold its number", async () => {
    const tech = await seedTechnician();
    const token = technicianToken(tech._id);
    const cancelled = await seedInProgressCompletableJob({ technician: tech });
    await Job.updateOne(
      { _id: cancelled._id },
      { $set: { job_status: "cancelled", job_reference: "6363" } }
    );
    const job = await seedInProgressCompletableJob({ technician: tech });

    expect((await complete(job, token, "6363")).status).toBe(200);
  });

  test("sending the same job's own number again is not a repeat", async () => {
    const tech = await seedTechnician();
    const token = technicianToken(tech._id);
    const job = await seedInProgressCompletableJob({ technician: tech });
    // Dispatch may have written the number on the job before the technician does.
    await Job.updateOne({ _id: job._id }, { $set: { job_reference: "6363" } });

    expect((await complete(job, token, "6363")).status).toBe(200);
  });

  test("the refusal is written to the technician's activity log", async () => {
    const tech = await seedTechnician();
    const token = technicianToken(tech._id);
    const first = await seedInProgressCompletableJob({ technician: tech });
    const second = await seedInProgressCompletableJob({ technician: tech });

    await complete(first, token, "6363");
    await complete(second, token, "6363");

    // The log is written without waiting, so give it a moment.
    let row = null;
    for (let i = 0; i < 20 && !row; i += 1) {
      row = await TechnicianActivityLog.findOne({
        job_id: second._id,
        event: "job.complete_blocked",
      }).lean();
      if (!row) await new Promise((r) => setTimeout(r, 50));
    }
    expect(row).toBeTruthy();
    expect(row.metadata.reason).toBe("job_reference_repeated");
  });
});
