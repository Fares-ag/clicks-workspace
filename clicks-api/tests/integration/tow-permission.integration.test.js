/**
 * Before a car is towed (22 Dec 2026): the office records who allowed the
 * tow, whether anyone was hurt and whether the police released the car.
 * "Not yet" stops the technician starting the job, never being sent; a job
 * with no answers is not stopped; nobody but the office reads the answers.
 */
const request = require("supertest");
const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const { adminToken, technicianToken, bearer } = require("../helpers/tokens");
const { seedAdmin, seedSource, seedArrivedJob, seedTechnician, nearTechCoords } = require("../helpers/seed");
const { Job, Lead, AdminAuditLog } = require("../../clicks-shared/models");
const { cleanAnswers, towStopReason } = require("../../clicks-shared/services/towPermission");

const DISPATCHER_ID = "507f1f77bcf86cd799439022";
const office = () => bearer(adminToken("Job Dispatcher", DISPATCHER_ID));
const YES = { allowed: true, allowed_by: "owner", name: "Sara Example", hurt: false };
let adminApp;
let techApp;

const recordOf = async (id) => (await Job.findById(id).select("+towPermission").lean()).towPermission;
const put = (id, body) => request(adminApp).put(`/api/jobs/${id}`).set(office()).send(body);
const start = (job, tech) =>
  request(techApp).post(`/api/jobs/${job._id}/start`).set(bearer(technicianToken(tech._id))).send(nearTechCoords());

async function arrivedTow(jobType = "Towing") {
  const tech = await seedTechnician();
  const job = await seedArrivedJob({ technician: tech });
  await Job.updateOne({ _id: job._id }, { $set: { jobType } });
  return { tech, job };
}

async function officeJob(extra = {}) {
  const source = await seedSource();
  return request(adminApp).post("/api/jobs").set(office()).send({
    clientName: "Test Driver",
    clientMobileNumber: "+97455001122",
    issue: "Car does not move",
    location: "25.2854, 51.5310",
    dateTime: new Date().toISOString(),
    jobType: "Towing",
    price: 200,
    source: String(source._id),
    ...extra,
  });
}

beforeAll(async () => {
  await connectTestDb();
  adminApp = require("../../clicks-admin-api/src/createApp").createAdminApp();
  ({ app: techApp } = require("../../clicks-customer-tech-api/src/createApp").createTechApp());
});
afterAll(disconnectTestDb);
beforeEach(async () => {
  await clearCollections();
  await seedAdmin({ _id: DISPATCHER_ID, role: "Job Dispatcher" });
  await seedAdmin();
});

describe("the answers", () => {
  test("every half answer is refused with its question", () => {
    expect(cleanAnswers(null)).toBeNull();
    expect(() => cleanAnswers({ hurt: false })).toThrow("owner agreed");
    expect(() => cleanAnswers({ allowed: true, allowed_by: "owner" })).toThrow("anyone was hurt");
    expect(() => cleanAnswers({ ...YES, hurt: true })).toThrow("police released");
    expect(() => cleanAnswers({ ...YES, allowed_by: "a friend" })).toThrow("who allowed");
    expect(() => cleanAnswers("yes")).toThrow();
  });

  test("a time stays with its answer, and moves when the answer changes", () => {
    const at = new Date("2026-12-22T08:00:00Z");
    const later = new Date("2026-12-22T09:00:00Z");
    const first = cleanAnswers({ ...YES, hurt: true, police_released: false }, { now: at });
    expect(first.police_released_at).toBeNull();
    const second = cleanAnswers({ ...YES, hurt: true, police_released: true }, { before: first, now: later });
    expect(second.allowed_at).toEqual(at);
    expect(second.police_released_at).toEqual(later);
    expect(cleanAnswers({ ...YES, name: "Omar Example" }, { before: first, now: later }).allowed_at).toEqual(later);
  });

  test("only a tow can be stopped", () => {
    const no = { allowed: false, hurt: false };
    expect(towStopReason({ jobType: "Towing", towPermission: no })).toContain("owner has not agreed");
    expect(towStopReason({ jobType: "Flat Tire", towPermission: no })).toBe("");
    expect(towStopReason({ jobType: "Towing" })).toBe("");
  });
});

describe("the office makes the job", () => {
  test("the answers are kept with who recorded them; the job page shows them", async () => {
    const res = await officeJob({ tow_permission: YES });
    expect(res.status).toBe(201);
    const kept = await recordOf(res.body.job._id);
    expect(kept).toMatchObject({ allowed: true, allowed_by: "owner", name: "Sara Example", hurt: false });
    expect(String(kept.recorded_by)).toBe(DISPATCHER_ID);
    const page = await request(adminApp).get(`/api/jobs/${res.body.job._id}`).set(office());
    expect(page.body.job.towPermission.name).toBe("Sara Example");
    expect(typeof page.body.job.towPermission.recorded_by).toBe("string");
  });

  test("a wrong answer makes no job; no answer still makes one", async () => {
    const bad = await officeJob({ tow_permission: { allowed: true } });
    expect(bad.status).toBe(400);
    expect(bad.body.code).toBe("TOW_PERMISSION_INVALID");
    expect(await Job.countDocuments()).toBe(0);
    const none = await officeJob();
    expect(none.status).toBe(201);
    const page = await request(adminApp).get(`/api/jobs/${none.body.job._id}`).set(office());
    expect(page.body.job.towPermission).toBeNull();
  });

  test("answers sent with a job that is no tow are left out", async () => {
    const res = await officeJob({ jobType: "Flat Tire", tow_permission: YES });
    expect(res.status).toBe(201);
    expect(await recordOf(res.body.job._id)).toBeUndefined();
  });

  test("a lead turned into a tow keeps them too", async () => {
    const source = await seedSource();
    const lead = await Lead.create({ clientName: "Lead Driver", clientMobileNumber: "+97455003344", inquiry: "Tow please", source: source._id, status: "new" });
    const res = await request(adminApp).post(`/api/leads/${lead._id}/convert`).set(office()).send({
      jobType: "Towing",
      location: "25.2854, 51.5310",
      dateTime: new Date().toISOString(),
      price: 150,
      issue: "Tow",
      tow_permission: { ...YES, allowed_by: "driver" },
    });
    expect([200, 201]).toContain(res.status);
    const job = await Job.findOne({ lead_id: lead._id }).select("+towPermission").lean();
    expect(job.towPermission.allowed_by).toBe("driver");
    expect(String(job.towPermission.recorded_by)).toBe(DISPATCHER_ID);
  });
});

describe("the technician starts", () => {
  test("stopped while the owner has not agreed, then free once the office records yes", async () => {
    const { tech, job } = await arrivedTow();
    expect((await put(job._id, { tow_permission: { allowed: false, hurt: false } })).status).toBe(200);
    const no = await start(job, tech);
    expect(no.status).toBe(409);
    expect(no.body).toMatchObject({ code: "TOW_NOT_ALLOWED", error: expect.stringContaining("Call the office") });
    expect((await Job.findById(job._id).lean()).job_status).toBe("arrived");
    expect((await put(job._id, { tow_permission: YES })).status).toBe(200);
    expect((await start(job, tech)).status).toBe(200);
  });

  test("stopped after an accident with injuries until the police release the car", async () => {
    const { tech, job } = await arrivedTow("Accident");
    await put(job._id, { tow_permission: { ...YES, hurt: true, police_released: false } });
    const no = await start(job, tech);
    expect(no.status).toBe(409);
    expect(no.body.error).toContain("police have not released");
    await put(job._id, { tow_permission: { ...YES, hurt: true, police_released: true } });
    expect((await start(job, tech)).status).toBe(200);
  });

  test("a tow with no answers is not stopped", async () => {
    const { tech, job } = await arrivedTow();
    expect((await start(job, tech)).status).toBe(200);
  });

  test("a full admin cannot start it by hand either", async () => {
    const { job } = await arrivedTow();
    await put(job._id, { tow_permission: { allowed: false, hurt: false } });
    const res = await request(adminApp).put(`/api/jobs/${job._id}`).set(bearer(adminToken("Super Admin"))).send({ job_status: "in_progress" });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("TOW_NOT_ALLOWED");
  });
});

describe("who can change and read them", () => {
  test("refused on other jobs and closed jobs, and a change is in the log", async () => {
    const { job } = await arrivedTow();
    await put(job._id, { tow_permission: YES });
    const log = await AdminAuditLog.findOne({ entity_id: job._id, "changes.towPermission": { $exists: true } }).lean();
    expect(log.changes.towPermission.to.allowed).toBe(true);
    expect(JSON.stringify(log.changes.towPermission)).not.toContain("Sara");
    await Job.updateOne({ _id: job._id }, { $set: { job_status: "completed" } });
    expect((await put(job._id, { tow_permission: YES })).status).toBe(409);
    await Job.updateOne({ _id: job._id }, { $set: { job_status: "arrived", jobType: "Flat Tire" } });
    expect((await put(job._id, { tow_permission: YES })).status).toBe(400);
  });

  test("an ordinary read of the job, as the apps and portals do, does not carry them", async () => {
    const { tech, job } = await arrivedTow();
    await put(job._id, { tow_permission: YES });
    expect((await Job.findById(job._id).lean()).towPermission).toBeUndefined();
    const seen = await request(techApp).get(`/api/jobs/${job._id}`).set(bearer(technicianToken(tech._id)));
    expect(JSON.stringify(seen.body)).not.toContain("towPermission");
    const list = await request(adminApp).get("/api/jobs").set(office());
    expect(JSON.stringify(list.body)).not.toContain("towPermission");
  });
});
