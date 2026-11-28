/**
 * Faults found in the Job Dispatcher QA of 28 Nov 2026 (report:
 * docs/investigations/dispatcher-qa-2026-11-28.md), and their fixes:
 *  - office "Mark as completed" no longer puts an unpaid bill on the
 *    technician's cash balance, nor records an unpriced job as paid/waived;
 *  - a direct PUT can no longer reprice a paid job or reopen a finished one;
 *  - picking a technician cannot skip a due inspection fee; two dispatchers
 *    assigning at once ring one technician;
 *  - a job cannot be made from a cancelled booking, or born "completed";
 *  - the place dispatch types reaches the technician: an SOS moved by typed
 *    coordinates, the typed words kept beside the pin, a customer note;
 *  - an Offline technician stays Offline when the office ends their job;
 *  - the dispatcher's screen hears about completion and payment.
 */
const request = require("supertest");
const axios = require("axios");
const {
  Job,
  ServiceRequest,
  SOSRequest,
  Technician,
  TechnicianEarnings,
} = require("../../clicks-shared/models");
const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const {
  seedAdmin,
  seedCustomer,
  seedCustomerJob,
  seedInProgressCompletableJob,
  seedSource,
  seedTechnician,
  JOB_LAT,
  JOB_LNG,
} = require("../helpers/seed");
const { adminToken, technicianToken, bearer } = require("../helpers/tokens");

let adminApp;
let techApp;
const SUPER = "507f1f77bcf86cd799439051";
const DISPATCHER = "507f1f77bcf86cd799439052";
const DISPATCHER2 = "507f1f77bcf86cd799439053";

const asSuper = () => bearer(adminToken("Super Admin", SUPER));
const asDispatcher = (id = DISPATCHER) => bearer(adminToken("Job Dispatcher", id));

beforeAll(async () => {
  await connectTestDb();
  adminApp = require("../../clicks-admin-api/src/createApp").createAdminApp();
  ({ app: techApp } = require("../../clicks-customer-tech-api/src/createApp").createTechApp());
});

afterAll(async () => {
  await disconnectTestDb();
});

beforeEach(async () => {
  await clearCollections();
  await seedAdmin({ _id: SUPER, role: "Super Admin" });
  await seedAdmin({ _id: DISPATCHER, role: "Job Dispatcher" });
  await seedAdmin({ _id: DISPATCHER2, role: "Job Dispatcher" });
  if (axios.post?.mockClear) axios.post.mockClear();
});

async function newJobBody(overrides = {}) {
  const source = await seedSource("Phone Call");
  return {
    clientName: "Salem Al-Hajri",
    clientMobileNumber: "+97455123456",
    issue: "Battery dead",
    location: `${JOB_LAT}, ${JOB_LNG}`,
    dateTime: new Date().toISOString(),
    jobType: "Battery Replacement",
    source: String(source._id),
    ...overrides,
  };
}

describe("office completion and money", () => {
  test("completing an unpaid job leaves the technician's cash balance alone and records pay-later", async () => {
    const tech = await seedTechnician({ currentStatus: "On Job" });
    const job = await seedCustomerJob({ technician: tech, jobStatus: "assigned", price: 150 });

    const res = await request(adminApp).post(`/api/jobs/${job._id}/complete`).set(asDispatcher()).send({});
    expect(res.status).toBe(200);

    const after = await Job.findById(job._id).lean();
    expect(after.job_status).toBe("completed");
    expect(after.payment_status).toBe("unpaid");
    expect(after.payment_method).toBe("pay_later");
    const earnings = await TechnicianEarnings.findOne({ technician_id: tech._id }).lean();
    expect(Number(earnings?.cash_balance || 0)).toBe(0);
  });

  test("a job without a price or without a technician cannot be completed from the office", async () => {
    const tech = await seedTechnician({ currentStatus: "On Job" });
    const unpriced = await seedCustomerJob({ technician: tech, jobStatus: "assigned", price: null });
    await Job.updateOne({ _id: unpriced._id }, { $unset: { price: 1 } });
    const r1 = await request(adminApp).post(`/api/jobs/${unpriced._id}/complete`).set(asDispatcher()).send({});
    expect(r1.status).toBe(400);
    expect(r1.body.code).toBe("PRICE_MISSING");
    expect((await Job.findById(unpriced._id).lean()).payment_status).toBe("unpaid");

    const body = await newJobBody({ price: 90 });
    const created = await request(adminApp).post("/api/jobs").set(asDispatcher()).send(body);
    expect(created.status).toBe(201);
    const r2 = await request(adminApp).post(`/api/jobs/${created.body.job._id}/complete`).set(asDispatcher()).send({});
    expect(r2.status).toBe(400);
    expect(r2.body.code).toBe("NO_TECHNICIAN");
  });

  test("a paid job's price cannot change, and a dispatcher cannot write a status or a payment method", async () => {
    const tech = await seedTechnician({ currentStatus: "On Job" });
    const paid = await seedInProgressCompletableJob({ technician: tech, price: 180 });

    const price = await request(adminApp).put(`/api/jobs/${paid._id}`).set(asSuper()).send({ price: 1 });
    expect(price.status).toBe(409);
    expect(price.body.code).toBe("PRICE_LOCKED_PAID");

    const status = await request(adminApp).put(`/api/jobs/${paid._id}`).set(asDispatcher()).send({ job_status: "assigned" });
    expect(status.status).toBe(403);

    const method = await request(adminApp).put(`/api/jobs/${paid._id}`).set(asDispatcher()).send({ payment_method: "waived" });
    expect(method.status).toBe(403);

    const after = await Job.findById(paid._id).lean();
    expect(after.price).toBe(180);
    expect(after.job_status).toBe("in_progress");
  });

  test("not even an admin reopens a completed job through a bare status write", async () => {
    const tech = await seedTechnician();
    const job = await seedCustomerJob({ technician: tech, jobStatus: "completed", price: 100 });
    const res = await request(adminApp).put(`/api/jobs/${job._id}`).set(asSuper()).send({ job_status: "in_progress" });
    expect(res.status).toBe(409);
    expect((await Job.findById(job._id).lean()).job_status).toBe("completed");
  });

  test("an unpaid job's price can still be set by the dispatcher", async () => {
    const tech = await seedTechnician({ currentStatus: "On Job" });
    const job = await seedCustomerJob({ technician: tech, jobStatus: "en_route", price: 100 });
    const res = await request(adminApp).put(`/api/jobs/${job._id}`).set(asDispatcher()).send({ price: 140 });
    expect(res.status).toBe(200);
    expect((await Job.findById(job._id).lean()).price).toBe(140);
  });
});

describe("assigning", () => {
  test("picking a technician cannot skip a due inspection fee", async () => {
    const tech = await seedTechnician();
    const job = await seedCustomerJob({ technician: tech, jobStatus: "pending", price: 0 });
    await Job.updateOne(
      { _id: job._id },
      { $unset: { assignedTechnician: 1 }, $set: { "inspection_fee.status": "due", "inspection_fee.amount": 100 } }
    );
    const res = await request(adminApp).put(`/api/jobs/${job._id}`).set(asDispatcher()).send({ assignedTechnician: String(tech._id) });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("INSPECTION_FEE_DUE");
    expect((await Job.findById(job._id).lean()).job_status).toBe("pending");
  });

  test("two dispatchers assigning the same waiting job at once: one wins", async () => {
    const a = await seedTechnician({ phone: "+97455000101", email: "a@t.local" });
    const b = await seedTechnician({ phone: "+97455000102", email: "b@t.local" });
    const created = await request(adminApp).post("/api/jobs").set(asDispatcher()).send(await newJobBody({ price: 90 }));
    const id = created.body.job._id;
    const [r1, r2] = await Promise.all([
      request(adminApp).put(`/api/jobs/${id}`).set(asDispatcher()).send({ assignedTechnician: String(a._id) }),
      request(adminApp).put(`/api/jobs/${id}`).set(asDispatcher(DISPATCHER2)).send({ assignedTechnician: String(b._id) }),
    ]);
    const statuses = [r1.status, r2.status].sort();
    expect(statuses[0]).toBe(200);
    expect(statuses[1]).toBeGreaterThanOrEqual(400);
    expect((await Job.findById(id).lean()).job_status).toBe("assigned");
  });

  test("an Offline technician stays Offline when the office cancels their job", async () => {
    const tech = await seedTechnician({ currentStatus: "Offline" });
    const job = await seedCustomerJob({ technician: tech, jobStatus: "assigned", price: 100 });
    const res = await request(adminApp)
      .post(`/api/jobs/${job._id}/cancel`)
      .set(asDispatcher())
      .send({ reason: "Customer requested cancellation" });
    expect(res.status).toBe(200);
    expect((await Technician.findById(tech._id).lean()).currentStatus).toBe("Offline");
  });
});

describe("making a job", () => {
  test("a new job cannot be born completed", async () => {
    const res = await request(adminApp).post("/api/jobs").set(asDispatcher()).send(await newJobBody({ job_status: "completed", price: 50 }));
    expect(res.status).toBe(400);
    expect(await Job.countDocuments({})).toBe(0);
  });

  test("a booking the customer cancelled cannot become a job", async () => {
    const customer = await seedCustomer();
    const sr = await ServiceRequest.create({
      customer_id: customer._id,
      service_type: "Oil Change",
      timing: "immediate",
      status: "cancelled",
      location: { type: "Point", coordinates: [JOB_LNG, JOB_LAT] },
    });
    const res = await request(adminApp)
      .post("/api/jobs")
      .set(asDispatcher())
      .send(await newJobBody({ service_request_id: String(sr._id), price: 80 }));
    expect(res.status).toBe(409);
    expect(await Job.countDocuments({})).toBe(0);
  });
});

describe("where the technician goes", () => {
  test("typed words are kept beside the pin, and a customer note travels with the job", async () => {
    const res = await request(adminApp)
      .post("/api/jobs")
      .set(asDispatcher())
      .send(
        await newJobBody({
          location: `Villa 12, Street 340, Al Waab (${JOB_LAT}, ${JOB_LNG})`,
          customer_note: "Gate code 1234, call on arrival",
          price: 90,
        })
      );
    expect(res.status).toBe(201);
    const job = await Job.findById(res.body.job._id).lean();
    expect(job.location).toBe(`${JOB_LAT}, ${JOB_LNG}`);
    expect(job.location_label).toBe("Villa 12, Street 340, Al Waab");
    expect(job.customer_note).toBe("Gate code 1234, call on arrival");
  });

  test("a map link's pin and place name: the pin, not the map centre", async () => {
    const link =
      "https://www.google.com/maps/place/Villaggio+Mall/@25.2554,51.4429,17z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d25.2537!4d51.4441";
    const res = await request(adminApp).post("/api/jobs").set(asDispatcher()).send(await newJobBody({ location: link, price: 90 }));
    expect(res.status).toBe(201);
    const job = await Job.findById(res.body.job._id).lean();
    expect(job.locationCoordinates.coordinates).toEqual([51.4441, 25.2537]);
    expect(job.location_label).toBe("Villaggio Mall");
  });

  test("an SOS job follows typed coordinates when the customer moved, keeps the pin for words", async () => {
    const customer = await seedCustomer();
    const sosMoved = await SOSRequest.create({
      customer_id: customer._id,
      location: { type: "Point", coordinates: [51.4672, 25.3426] },
      status: "in_call",
      claimed_by: DISPATCHER,
      claimed_at: new Date(),
      in_call_at: new Date(),
    });
    const moved = await request(adminApp)
      .post("/api/jobs")
      .set(asDispatcher())
      .send(await newJobBody({ customer_id: String(customer._id), sos_request_id: String(sosMoved._id), location: "25.4200, 51.4900", price: 120 }));
    expect(moved.status).toBe(201);
    const movedJob = await Job.findById(moved.body.job._id).lean();
    expect(movedJob.locationCoordinates.coordinates).toEqual([51.49, 25.42]);

    const sosWords = await SOSRequest.create({
      customer_id: customer._id,
      location: { type: "Point", coordinates: [51.4672, 25.3426] },
      status: "in_call",
      claimed_by: DISPATCHER,
      claimed_at: new Date(),
      in_call_at: new Date(),
    });
    const words = await request(adminApp)
      .post("/api/jobs")
      .set(asDispatcher())
      .send(await newJobBody({ customer_id: String(customer._id), sos_request_id: String(sosWords._id), location: "Al Shamal road, near the petrol station", price: 120 }));
    expect(words.status).toBe(201);
    const wordsJob = await Job.findById(words.body.job._id).lean();
    expect(wordsJob.locationCoordinates.coordinates).toEqual([51.4672, 25.3426]);
    expect(wordsJob.location_label).toBe("Al Shamal road, near the petrol station");
  });

  test("editing the place replaces the old words beside the pin", async () => {
    const res = await request(adminApp)
      .post("/api/jobs")
      .set(asDispatcher())
      .send(await newJobBody({ location: `Old Villa (${JOB_LAT}, ${JOB_LNG})`, price: 90 }));
    const id = res.body.job._id;
    const edit = await request(adminApp).put(`/api/jobs/${id}`).set(asDispatcher()).send({ location: "25.2614, 51.4630" });
    expect(edit.status).toBe(200);
    const job = await Job.findById(id).lean();
    expect(job.locationCoordinates.coordinates).toEqual([51.463, 25.2614]);
    expect(job.location_label).toBe("");
  });

  test("the preview says where the pin goes, how it was found, and what the technician reads", async () => {
    const ok = await request(adminApp)
      .post("/api/jobs/resolve-location")
      .set(asDispatcher())
      .send({ location: `25°17'07.6"N 51°31'51.8"E` });
    expect(ok.status).toBe(200);
    expect(ok.body.source).toBe("coords");
    expect(ok.body.approximate).toBe(false);
    expect(ok.body.latitude).toBeCloseTo(25.285444, 5);

    const centre = await request(adminApp)
      .post("/api/jobs/resolve-location")
      .set(asDispatcher())
      .send({ location: "https://www.google.com/maps/@25.2604477,51.4971613,17z" });
    expect(centre.body.approximate).toBe(true);

    const bad = await request(adminApp).post("/api/jobs/resolve-location").set(asDispatcher()).send({ location: "+974 5047 5279" });
    expect(bad.status).toBe(422);
  });
});

describe("the dispatcher's screen hears the technician", () => {
  test("payment and completion are sent to the admin site", async () => {
    const tech = await seedTechnician({ currentStatus: "On Job" });
    const job = await seedInProgressCompletableJob({ technician: tech, price: 100 });
    const seen = [];
    techApp.set("notifyAdminJobStatus", (payload) => seen.push(payload));
    const res = await request(techApp)
      .post(`/api/jobs/${job._id}/complete`)
      .set(bearer(technicianToken(tech._id)))
      .send({ job_reference: "QA-1128-1" });
    expect(res.status).toBe(200);
    expect(seen.some((p) => p.job_id === String(job._id) && p.status === "completed")).toBe(true);
  });
});
