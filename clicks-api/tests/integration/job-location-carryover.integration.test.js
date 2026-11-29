/**
 * Location QA, 29 Nov 2026: a job's pin moved to another job's place. The job
 * page's "Edit location" box kept the previous job's place when the
 * dispatcher moved job to job, and saving it copied that place over.
 *
 * The page now starts fresh per job (website). Here, the server half:
 *   - the location preview names other customers' recent jobs on exactly the
 *     same point, so the page can ask before saving;
 *   - a new place saved without new words gets the new place's words, not
 *     the old ones.
 */
const request = require("supertest");
const { Job } = require("../../clicks-shared/models");
const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const { seedAdmin, seedCustomer, seedCustomerJob, seedTechnician } = require("../helpers/seed");
const { adminToken, bearer } = require("../helpers/tokens");

let adminApp;
const DISPATCHER = "507f1f77bcf86cd799439062";
const asDispatcher = () => bearer(adminToken("Job Dispatcher", DISPATCHER));

const LUSAIL = { lat: 25.4205, lng: 51.49 };
const AL_SADD = { lat: 25.264, lng: 51.516 };

beforeAll(async () => {
  await connectTestDb();
  adminApp = require("../../clicks-admin-api/src/createApp").createAdminApp();
});
afterAll(async () => {
  await disconnectTestDb();
});
beforeEach(async () => {
  await clearCollections();
  await seedAdmin({ _id: DISPATCHER, role: "Job Dispatcher" });
});

async function customerAt(place, phone) {
  const customer = await seedCustomer({ phone_number: phone, email: `${phone}@t.local` });
  const technician = await seedTechnician({ phone: `+9746${phone.slice(-7)}`, email: `t${phone}@t.local` });
  return seedCustomerJob({ customer, technician, lat: place.lat, lng: place.lng, jobStatus: "assigned" });
}

function preview(location, jobId) {
  return request(adminApp)
    .post("/api/jobs/resolve-location")
    .set(asDispatcher())
    .send(jobId ? { location, job_id: String(jobId) } : { location });
}

test("another customer's job on exactly this point is named", async () => {
  const other = await customerAt(LUSAIL, "+97455500001");
  const mine = await customerAt(AL_SADD, "+97455500002");

  const res = await preview(`${LUSAIL.lat}, ${LUSAIL.lng}`, mine._id);
  expect(res.status).toBe(200);
  expect(res.body.same_place_jobs).toHaveLength(1);
  expect(res.body.same_place_jobs[0]).toMatchObject({ id: String(other._id), job_status: "assigned" });
});

test("a place nobody else has, or one a few metres off, is not flagged", async () => {
  await customerAt(LUSAIL, "+97455500003");
  const mine = await customerAt(AL_SADD, "+97455500004");
  expect((await preview("25.4206, 51.4901", mine._id)).body.same_place_jobs).toEqual([]);
  expect((await preview("25.30, 51.50", mine._id)).body.same_place_jobs).toEqual([]);
});

test("the same customer's other job at the same place is not flagged", async () => {
  const customer = await seedCustomer({ phone_number: "+97455500005", email: "same@t.local" });
  const technician = await seedTechnician();
  await seedCustomerJob({ customer, technician, lat: LUSAIL.lat, lng: LUSAIL.lng });
  const second = await seedCustomerJob({ customer, technician, lat: AL_SADD.lat, lng: AL_SADD.lng });
  expect((await preview(`${LUSAIL.lat}, ${LUSAIL.lng}`, second._id)).body.same_place_jobs).toEqual([]);
});

test("old jobs (over two weeks) are not flagged, and without a job id nothing is checked", async () => {
  const old = await customerAt(LUSAIL, "+97455500006");
  await Job.collection.updateOne({ _id: old._id }, { $set: { createdAt: new Date(Date.now() - 20 * 86400000) } });
  const mine = await customerAt(AL_SADD, "+97455500007");
  expect((await preview(`${LUSAIL.lat}, ${LUSAIL.lng}`, mine._id)).body.same_place_jobs).toEqual([]);
  expect((await preview(`${LUSAIL.lat}, ${LUSAIL.lng}`)).body.same_place_jobs).toEqual([]);
});

test("a new place saved without new words drops the old place's words", async () => {
  const job = await customerAt(AL_SADD, "+97455500008");
  await Job.updateOne({ _id: job._id }, { $set: { location_label: "Al Sadd, behind the metro station" } });

  const res = await request(adminApp)
    .put(`/api/jobs/${job._id}`)
    .set(asDispatcher())
    .send({ location: `${LUSAIL.lat}, ${LUSAIL.lng}` });
  expect(res.status).toBe(200);
  const saved = await Job.findById(job._id).lean();
  expect(saved.locationCoordinates.coordinates).toEqual([LUSAIL.lng, LUSAIL.lat]);
  expect(saved.location_label).not.toBe("Al Sadd, behind the metro station");

  // Words sent with the new place are kept.
  await request(adminApp)
    .put(`/api/jobs/${job._id}`)
    .set(asDispatcher())
    .send({ location: `${AL_SADD.lat}, ${AL_SADD.lng}`, location_label: "Gate 3, Al Sadd" });
  expect((await Job.findById(job._id).lean()).location_label).toBe("Gate 3, Al Sadd");
});
