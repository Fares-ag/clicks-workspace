/**
 * Owner, 12 Dec 2026: the technician app shows the customer's number hidden;
 * the technician taps Reveal to see it and call, and every reveal shows in
 * Technician Logs. POST /api/technicians/jobs/:id/reveal-phone answers the
 * tap and writes the log row.
 */
const request = require("supertest");
const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const { technicianToken, adminToken, bearer } = require("../helpers/tokens");
const { seedTechnician, seedSource, seedAdmin } = require("../helpers/seed");
const Job = require("../../clicks-shared/models/Job");
const TechnicianActivityLog = require("../../clicks-shared/models/TechnicianActivityLog");
const {
  flushTechnicianActivity,
  resetTechnicianActivityThrottle,
} = require("../../clicks-shared/services/technicianActivityLog");

let techApp;
let adminApp;

const JOB_LAT = 25.2854;
const JOB_LNG = 51.531;
const PHONE = "+97455501234";

async function seedJob(technician, overrides = {}) {
  const source = await seedSource("Reveal");
  return Job.create({
    clientName: "Mariam",
    clientMobileNumber: PHONE,
    issue: "Battery",
    location: `${JOB_LAT},${JOB_LNG}`,
    locationCoordinates: { type: "Point", coordinates: [JOB_LNG, JOB_LAT] },
    dateTime: new Date(),
    jobType: "Flat Tire",
    assignedTechnician: technician._id,
    price: 150,
    source: source._id,
    job_status: "accepted",
    payment_status: "unpaid",
    ...overrides,
  });
}

async function reveals(technicianId) {
  await flushTechnicianActivity();
  return TechnicianActivityLog.find({
    technician_id: technicianId,
    event: "job.customer_phone_revealed",
  })
    .sort({ at: 1 })
    .lean();
}

function reveal(job, tech, body = {}) {
  return request(techApp)
    .post(`/api/technicians/jobs/${job._id}/reveal-phone`)
    .set(bearer(technicianToken(tech._id)))
    .set("x-app-version", "1.2.18")
    .send(body);
}

beforeAll(async () => {
  await connectTestDb();
  ({ app: techApp } = require("../../clicks-customer-tech-api/src/createApp").createTechApp());
  adminApp = require("../../clicks-admin-api/src/createApp").createAdminApp();
});

afterAll(async () => {
  await disconnectTestDb();
});

beforeEach(async () => {
  await clearCollections();
  await seedAdmin();
  resetTechnicianActivityThrottle();
});

describe("Reveal the customer's phone", () => {
  test("after accepting, the number comes back and the reveal is logged", async () => {
    const tech = await seedTechnician();
    const job = await seedJob(tech);

    const res = await reveal(job, tech, {
      screen: "job",
      latitude: JOB_LAT,
      longitude: JOB_LNG,
    });
    expect(res.status).toBe(200);
    expect(res.body.phone).toBe(PHONE);

    const rows = await reveals(tech._id);
    expect(rows).toHaveLength(1);
    expect(rows[0].outcome).toBe("success");
    expect(rows[0].category).toBe("job");
    expect(String(rows[0].job_id)).toBe(String(job._id));
    expect(rows[0].message).toContain("Mariam");
    expect(rows[0].metadata.screen).toBe("job");
    expect(rows[0].metadata.job_status).toBe("accepted");
    expect(rows[0].app_version).toBe("1.2.18");
    expect(rows[0].coordinates.coordinates).toEqual([JOB_LNG, JOB_LAT]);
    // The number itself is not written into the log.
    expect(JSON.stringify(rows[0])).not.toContain(PHONE);
  });

  test("every tap is a new row", async () => {
    const tech = await seedTechnician();
    const job = await seedJob(tech, { job_status: "en_route" });

    expect((await reveal(job, tech)).status).toBe(200);
    expect((await reveal(job, tech, { screen: "client_sheet" })).status).toBe(200);

    const rows = await reveals(tech._id);
    expect(rows).toHaveLength(2);
    expect(rows[1].metadata.screen).toBe("client_sheet");
  });

  test("a completed job can still be revealed (Activity)", async () => {
    const tech = await seedTechnician();
    const job = await seedJob(tech, { job_status: "completed" });

    const res = await reveal(job, tech, { screen: "activity" });
    expect(res.status).toBe(200);
    expect(res.body.phone).toBe(PHONE);
  });

  test("before accepting, the number is refused and the try is logged as blocked", async () => {
    const tech = await seedTechnician();
    const job = await seedJob(tech, { job_status: "assigned" });

    const res = await reveal(job, tech);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("PHONE_NOT_AVAILABLE");
    expect(res.body.phone).toBeUndefined();

    // Not a reveal: its own row, so the office tells the two apart.
    expect(await reveals(tech._id)).toHaveLength(0);
    await flushTechnicianActivity();
    const refused = await TechnicianActivityLog.find({
      technician_id: tech._id,
      event: "job.customer_phone_reveal_refused",
    }).lean();
    expect(refused).toHaveLength(1);
    expect(refused[0].outcome).toBe("blocked");
    expect(refused[0].message).toContain("(assigned)");
  });

  test("a hold the office put on a job nobody accepted keeps it hidden", async () => {
    const tech = await seedTechnician();
    const held = await seedJob(tech, { job_status: "on_hold", status_before_hold: "assigned" });
    expect((await reveal(held, tech)).status).toBe(409);

    const heldAfterAccept = await seedJob(tech, {
      job_status: "on_hold",
      status_before_hold: "en_route",
    });
    expect((await reveal(heldAfterAccept, tech)).status).toBe(200);
  });

  test("a cancelled job is refused", async () => {
    const tech = await seedTechnician();
    const job = await seedJob(tech, { job_status: "cancelled", accepted_at: new Date() });

    const res = await reveal(job, tech);
    expect(res.status).toBe(409);
  });

  test("a job the technician added themselves shows at once", async () => {
    const tech = await seedTechnician();
    const job = await seedJob(tech, {
      job_status: "assigned",
      created_by_technician: tech._id,
    });

    expect((await reveal(job, tech)).status).toBe(200);
  });

  test("another technician's job is not found, and nothing is logged for them", async () => {
    const owner = await seedTechnician();
    const other = await seedTechnician({ phone: "+97455599911", email: "other@test.local" });
    const job = await seedJob(owner);

    const res = await reveal(job, other);
    expect(res.status).toBe(404);
    expect(res.body.phone).toBeUndefined();
    expect(await reveals(other._id)).toHaveLength(0);
  });

  test("a made-up id is not found", async () => {
    const tech = await seedTechnician();
    const res = await request(techApp)
      .post("/api/technicians/jobs/not-an-id/reveal-phone")
      .set(bearer(technicianToken(tech._id)))
      .send({});
    expect(res.status).toBe(404);
  });

  test("no sign-in, no number", async () => {
    const tech = await seedTechnician();
    const job = await seedJob(tech);
    const res = await request(techApp)
      .post(`/api/technicians/jobs/${job._id}/reveal-phone`)
      .send({});
    expect(res.status).toBe(401);
  });

  test("the admin Technician Logs list shows the reveal and offers it as a filter", async () => {
    const tech = await seedTechnician();
    const job = await seedJob(tech);
    expect((await reveal(job, tech, { screen: "job" })).status).toBe(200);
    await flushTechnicianActivity();

    const token = bearer(adminToken("Super Admin"));
    const filters = await request(adminApp)
      .get("/api/technician-activity/filters")
      .set(token);
    expect(filters.status).toBe(200);
    const option = filters.body.events.find(
      (e) => e.value === "job.customer_phone_revealed"
    );
    expect(option.label).toBe("Revealed customer phone");

    const list = await request(adminApp)
      .get("/api/technician-activity")
      .query({ event: "job.customer_phone_revealed" })
      .set(token);
    expect(list.status).toBe(200);
    expect(list.body.logs).toHaveLength(1);
    expect(list.body.logs[0].event_label).toBe("Revealed customer phone");
    expect(list.body.logs[0].message).toContain("Mariam");
  });
});
