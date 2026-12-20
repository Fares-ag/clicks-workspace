/**
 * Proof of the job and "covered by" (14 Dec 2026).
 *
 *  - an insurer's finished case answers the driver's signature and the
 *    technician's photos; the pictures come through the portal's API with the
 *    insurer's sign-in, to that insurer only, and never for an open case or a
 *    cleared signature;
 *  - the technician uploads arrival and end photos: only their own job, only
 *    while it is under way, at most 10, and one too large to keep inline is
 *    refused;
 *  - with INSURER_PHOTOS_REQUIRED=true an insurer's case is not completed
 *    without an arrival and an end photo; off (the default) it is;
 *  - the customer app reads insurerCover on its jobs and cover on its cars,
 *    the insurer's name only when the insurer allows it, and nothing at all
 *    for a car listed under another phone.
 * Every person, plate and company here is made up.
 */
const request = require("supertest");

const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const { adminToken, technicianToken, customerToken, bearer } = require("../helpers/tokens");
const { seedAdmin, seedSource, seedTechnician, seedCustomer, seedCustomerVehicle } = require("../helpers/seed");
const models = require("../../clicks-shared/models");
const registry = require("../../clicks-shared/services/countryRegistry");

const { Job, Insurer } = models;

const PASSWORD = "insurer-pass-1";
const LAT = 25.2854;
const LNG = 51.531;
const HOLDER_PHONE = "+974 5000 0142";
// A 1x1 PNG.
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64"
);
const SIGNATURE = `data:image/png;base64,${PNG.toString("base64")}`;

let adminApp;
let techApp;
let seq = 0;

const admin = () => bearer(adminToken("Super Admin"));
const day = (offset) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);

async function makeInsurer(body = {}) {
  seq += 1;
  const res = await request(adminApp)
    .post("/api/insurers")
    .set(admin())
    .send({ name: `Proof Insurance ${seq}`, contractStart: day(-200), contractEnd: day(400), ...body });
  expect(res.status).toBe(201);
  return res.body.insurer;
}

async function portalFor(insurer) {
  seq += 1;
  const email = `proof-${seq}@insurer.test`;
  const made = await request(adminApp)
    .post(`/api/insurers/${insurer.id}/users`)
    .set(admin())
    .send({ name: "Aisha Example", email, password: PASSWORD, role: "owner" });
  expect(made.status).toBe(201);
  const res = await request(adminApp).post("/api/insurer/auth/login").send({ email, password: PASSWORD });
  expect(res.status).toBe(200);
  return bearer(res.body.accessToken);
}

async function addCar(auth, plate, extra = {}) {
  const res = await request(adminApp)
    .post("/api/insurer/cars/import")
    .set(auth)
    .send({
      rows: [
        {
          plate,
          policyNumber: `MP-${plate.replace(/\D/g, "")}`,
          holderName: "Khalid Example",
          holderPhone: HOLDER_PHONE,
          make: "Toyota",
          model: "Land Cruiser",
          year: 2023,
          coverStart: day(-30),
          coverEnd: day(335),
          ...extra,
        },
      ],
    });
  expect(res.status).toBe(200);
  expect(res.body.rejected).toEqual([]);
}

/** An insurer's case as a job, stamped as dispatch stamps it. */
async function insurerJob(insurer, { status = "in_progress", technician, customer, ...extra } = {}) {
  const source = await seedSource("Insurance");
  return Job.create({
    clientName: "Khalid Example",
    clientMobileNumber: "+97450000142",
    customer_id: customer ? customer._id : undefined,
    issue: "Battery is flat",
    location: `${LAT},${LNG}`,
    location_label: "Al Waab Street, near gate 3",
    locationCoordinates: { type: "Point", coordinates: [LNG, LAT] },
    dateTime: new Date(),
    jobType: "Battery Replacement",
    assignedTechnician: technician ? technician._id : undefined,
    price: 150,
    payment_status: "paid",
    source: source._id,
    job_status: status,
    started_at: new Date(),
    licensePlate: "314827",
    insurer: {
      insurer_id: insurer.id,
      insurerName: insurer.name,
      caseNumber: `SAN-0000${(seq += 1)}`,
      plate: "31 4827",
      covered: true,
      requested_at: new Date(Date.now() - 40 * 60000),
    },
    ...extra,
  });
}

const sign = (jobId, at = new Date()) =>
  Job.updateOne({ _id: jobId }, { $set: { customerSignatureUrl: SIGNATURE, customerSignedAt: at, customerSignatureInvalidatedAt: null } });

function uploadPhoto(technician, jobId, fields = {}, file = PNG, name = "photo.png", type = "image/png") {
  const req = request(techApp).post(`/api/jobs/${jobId}/photos`).set(bearer(technicianToken(technician._id)));
  for (const [k, v] of Object.entries({ stage: "arrival", ...fields })) req.field(k, String(v));
  if (file) req.attach("photo", file, { filename: name, contentType: type });
  return req;
}

const complete = (technician, jobId, ref) =>
  request(techApp)
    .post(`/api/jobs/${jobId}/complete`)
    .set(bearer(technicianToken(technician._id)))
    .send({ job_reference: ref || `B-${(seq += 1)}`, latitude: LAT, longitude: LNG });

beforeAll(async () => {
  await connectTestDb();
  process.env.INTERNAL_API_SECRET = process.env.INTERNAL_API_SECRET || "test-internal-secret";
  adminApp = require("../../clicks-admin-api/src/createApp").createAdminApp();
  ({ app: techApp } = require("../../clicks-customer-tech-api/src/createApp").createTechApp());
});

afterAll(async () => {
  await disconnectTestDb();
});

beforeEach(async () => {
  // As production stores pictures today, with no blob storage: inline in the job.
  require("../../clicks-customer-tech-api/src/services/fileUploadService").uploadFile.mockImplementation(
    async (file) => `data:${file.mimetype};base64,${file.buffer.toString("base64")}`
  );
  delete process.env.INSURER_PHOTOS_REQUIRED;
  await clearCollections();
  registry.clearCountryCache();
  await registry.seedQatarCountry();
  await seedAdmin();
});

afterEach(() => {
  delete process.env.INSURER_PHOTOS_REQUIRED;
});

describe("Proof of the job on the insurance portal", () => {
  test("a finished case answers the signature, served to its own insurer only", async () => {
    const insurer = await makeInsurer();
    const auth = await portalFor(insurer);
    const other = await portalFor(await makeInsurer());
    const job = await insurerJob(insurer, { status: "completed", completed_at: new Date() });
    await sign(job._id);

    const res = await request(adminApp).get(`/api/insurer/cases/${job._id}`).set(auth);
    expect(res.status).toBe(200);
    const proof = res.body.case.proof;
    expect(proof.signature).toMatchObject({ signed_by: "Khalid Example", place: "Al Waab Street, near gate 3" });
    expect(proof.signature.image).toBe(`/cases/${job._id}/signature`);
    expect(new Date(proof.signature.signed_at).getTime()).toBeGreaterThan(0);
    expect(proof.photos).toEqual([]);
    // The case never names the technician or carries the picture itself.
    expect(JSON.stringify(res.body)).not.toContain("base64");

    const pic = await request(adminApp).get(`/api/insurer/cases/${job._id}/signature`).set(auth);
    expect(pic.status).toBe(200);
    expect(pic.headers["content-type"]).toBe("image/png");
    expect(pic.headers["cache-control"]).toBe("private, max-age=300");
    expect(Buffer.from(pic.body).equals(PNG)).toBe(true);

    expect((await request(adminApp).get(`/api/insurer/cases/${job._id}/signature`).set(other)).status).toBe(404);
    expect((await request(adminApp).get(`/api/insurer/cases/${job._id}/signature`)).status).toBe(401);
    expect((await request(adminApp).get(`/api/insurer/cases/${job._id}`).set(other)).status).toBe(404);
  });

  test("an open case has no proof, and a cleared signature is not shown", async () => {
    const insurer = await makeInsurer();
    const auth = await portalFor(insurer);
    const open = await insurerJob(insurer, { status: "in_progress" });
    await sign(open._id);
    const res = await request(adminApp).get(`/api/insurer/cases/${open._id}`).set(auth);
    expect(res.status).toBe(200);
    expect(res.body.case.proof).toBeUndefined();
    expect((await request(adminApp).get(`/api/insurer/cases/${open._id}/signature`).set(auth)).status).toBe(404);

    const done = await insurerJob(insurer, { status: "completed", completed_at: new Date() });
    const signedAt = new Date(Date.now() - 60000);
    await Job.updateOne(
      { _id: done._id },
      { $set: { customerSignatureUrl: SIGNATURE, customerSignedAt: signedAt, customerSignatureInvalidatedAt: new Date() } }
    );
    const after = await request(adminApp).get(`/api/insurer/cases/${done._id}`).set(auth);
    expect(after.body.case.proof.signature).toBeNull();
    const pic = await request(adminApp).get(`/api/insurer/cases/${done._id}/signature`).set(auth);
    expect(pic.status).toBe(404);
    expect(pic.body.code).toBe("NO_SIGNATURE");
  });

  test("a stored picture on another host is never fetched", async () => {
    const insurer = await makeInsurer();
    const auth = await portalFor(insurer);
    const job = await insurerJob(insurer, { status: "completed", completed_at: new Date() });
    await Job.updateOne(
      { _id: job._id },
      { $set: { customerSignatureUrl: "https://example.test/sign.png", customerSignedAt: new Date() } }
    );
    const pic = await request(adminApp).get(`/api/insurer/cases/${job._id}/signature`).set(auth);
    expect(pic.status).toBe(404);
    expect(pic.body.code).toBe("NO_PICTURE");
  });
});

describe("Technician photos", () => {
  test("arrival and end photos are kept and shown to the insurer once the case is finished", async () => {
    const insurer = await makeInsurer();
    const auth = await portalFor(insurer);
    const other = await portalFor(await makeInsurer());
    const technician = await seedTechnician();
    const job = await insurerJob(insurer, { technician, status: "arrived" });

    const takenAt = new Date(Date.now() - 5 * 60000).toISOString();
    const first = await uploadPhoto(technician, job._id, { stage: "arrival", taken_at: takenAt, lat: LAT, lng: LNG });
    expect(first.status).toBe(201);
    expect(first.body.photo).toMatchObject({ stage: "arrival", lat: LAT, lng: LNG, mimetype: "image/png" });
    expect(new Date(first.body.photo.taken_at).toISOString()).toBe(takenAt);
    expect(first.body.photo.url).toBeUndefined();

    const end = await uploadPhoto(technician, job._id, { stage: "end" });
    expect(end.status).toBe(201);
    expect(end.body.photos).toHaveLength(2);

    // The photo list is never part of an ordinary read of the job.
    const plain = await Job.findById(job._id).lean();
    expect(plain.job_photos).toBeUndefined();

    // Not shown while the case is open.
    const open = await request(adminApp).get(`/api/insurer/cases/${job._id}`).set(auth);
    expect(open.body.case.proof).toBeUndefined();
    const photoId = first.body.photo.id;
    expect((await request(adminApp).get(`/api/insurer/cases/${job._id}/photos/${photoId}`).set(auth)).status).toBe(404);

    await Job.updateOne({ _id: job._id }, { $set: { job_status: "completed", completed_at: new Date() } });
    const res = await request(adminApp).get(`/api/insurer/cases/${job._id}`).set(auth);
    const photos = res.body.case.proof.photos;
    expect(photos.map((p) => p.stage)).toEqual(["arrival", "end"]);
    expect(photos[0]).toMatchObject({ stage_text: "On arrival", point: { lat: LAT, lng: LNG } });
    expect(photos[0].image).toBe(`/cases/${job._id}/photos/${photoId}`);
    expect(JSON.stringify(photos)).not.toMatch(/by_technician|base64/);

    const pic = await request(adminApp).get(`/api/insurer/cases/${job._id}/photos/${photoId}`).set(auth);
    expect(pic.status).toBe(200);
    expect(pic.headers["content-type"]).toBe("image/png");
    expect(Buffer.from(pic.body).equals(PNG)).toBe(true);
    expect((await request(adminApp).get(`/api/insurer/cases/${job._id}/photos/${photoId}`).set(other)).status).toBe(404);
    const unknown = "507f1f77bcf86cd799439099";
    expect((await request(adminApp).get(`/api/insurer/cases/${job._id}/photos/${unknown}`).set(auth)).status).toBe(404);
  });

  test("only the job's own technician, a known stage, while under way, and an image", async () => {
    const insurer = await makeInsurer();
    const technician = await seedTechnician();
    const stranger = await seedTechnician({ email: "stranger@test.local", phone: "+97455599001" });
    const job = await insurerJob(insurer, { technician, status: "arrived" });

    expect((await uploadPhoto(stranger, job._id)).status).toBe(403);
    const badStage = await uploadPhoto(technician, job._id, { stage: "middle" });
    expect(badStage.status).toBe(400);
    expect(badStage.body.code).toBe("BAD_STAGE");
    const noFile = await uploadPhoto(technician, job._id, {}, null);
    expect(noFile.status).toBe(400);
    expect(noFile.body.code).toBe("PHOTO_REQUIRED");
    const pdf = await uploadPhoto(technician, job._id, {}, Buffer.from("%PDF-1.4"), "a.pdf", "application/pdf");
    expect(pdf.status).toBe(400);

    const accepted = await insurerJob(insurer, { technician, status: "accepted" });
    const early = await uploadPhoto(technician, accepted._id, { stage: "arrival" });
    expect(early.status).toBe(400);
    expect(early.body.code).toBe("PHOTO_NOT_NOW");
    const enRoute = await insurerJob(insurer, { technician, status: "en_route" });
    expect((await uploadPhoto(technician, enRoute._id, { stage: "end" })).body.code).toBe("PHOTO_NOT_NOW");
    expect((await uploadPhoto(technician, enRoute._id, { stage: "arrival" })).status).toBe(201);
  });

  test("at most 10 photos, and one too large to keep inline is refused clearly", async () => {
    const insurer = await makeInsurer();
    const technician = await seedTechnician();
    const job = await insurerJob(insurer, { technician, status: "in_progress" });

    const big = Buffer.alloc(500 * 1024, 7);
    const tooBig = await uploadPhoto(technician, job._id, { stage: "end" }, big, "big.jpg", "image/jpeg");
    expect(tooBig.status).toBe(413);
    expect(tooBig.body.code).toBe("PHOTO_TOO_LARGE");
    expect(tooBig.body.error).toMatch(/too large/i);

    for (let i = 0; i < 10; i += 1) {
      const res = await uploadPhoto(technician, job._id, { stage: i % 2 ? "end" : "arrival" });
      expect(res.status).toBe(201);
    }
    const eleventh = await uploadPhoto(technician, job._id, { stage: "end" });
    expect(eleventh.status).toBe(400);
    expect(eleventh.body.code).toBe("PHOTO_LIMIT");
    const row = await Job.findById(job._id).select("+job_photos").lean();
    expect(row.job_photos).toHaveLength(10);
  });
});

describe("Photos at completion (INSURER_PHOTOS_REQUIRED)", () => {
  test("off by default: an insurer's case completes without photos", async () => {
    const insurer = await makeInsurer();
    const technician = await seedTechnician();
    const job = await insurerJob(insurer, { technician, status: "in_progress" });
    await sign(job._id);
    const res = await complete(technician, job._id);
    expect(res.status).toBe(200);
    expect(res.body.job_status).toBe("completed");
  });

  test("on: refused until there is an arrival and an end photo; other jobs are not affected", async () => {
    process.env.INSURER_PHOTOS_REQUIRED = "true";
    const insurer = await makeInsurer();
    const technician = await seedTechnician();
    const job = await insurerJob(insurer, { technician, status: "in_progress" });
    await sign(job._id);

    const none = await complete(technician, job._id, "B-100");
    expect(none.status).toBe(400);
    expect(none.body.code).toBe("PHOTOS_REQUIRED");
    expect(none.body.missing).toEqual(["arrival", "end"]);

    expect((await uploadPhoto(technician, job._id, { stage: "arrival" })).status).toBe(201);
    const half = await complete(technician, job._id, "B-100");
    expect(half.status).toBe(400);
    expect(half.body.missing).toEqual(["end"]);

    expect((await uploadPhoto(technician, job._id, { stage: "end" })).status).toBe(201);
    const done = await complete(technician, job._id, "B-100");
    expect(done.status).toBe(200);
    expect((await Job.findById(job._id).lean()).job_status).toBe("completed");

    // A job that is not an insurer's case needs no photos.
    const plain = await insurerJob(insurer, { technician, status: "in_progress", insurer: undefined });
    await Job.updateOne({ _id: plain._id }, { $unset: { insurer: 1 } });
    await sign(plain._id);
    expect((await complete(technician, plain._id, "B-101")).status).toBe(200);
  });
});

describe("Covered by, for the customer app", () => {
  test("the insurer's name is set on the admin site and the jobs carry insurerCover", async () => {
    const insurer = await makeInsurer();
    expect(insurer.showNameInApp).toBe(true);
    const customer = await seedCustomer({ phone_number: "+97450000142" });
    const job = await insurerJob(insurer, { customer, status: "en_route" });
    const auth = bearer(customerToken(customer._id));

    const history = await request(techApp).get("/api/jobs/customer/history").set(auth);
    expect(history.status).toBe(200);
    const row = history.body.jobs.find((j) => String(j._id) === String(job._id));
    expect(row.insurerCover).toEqual({ covered: true, name: insurer.name, reason: "", reason_text: "" });
    expect(row.insurer).toBeUndefined();

    const list = await request(techApp).get("/api/jobs").set(auth);
    expect(list.body.jobs[0].insurerCover.name).toBe(insurer.name);

    const one = await request(techApp).get(`/api/jobs/${job._id}`).set(auth);
    expect(one.status).toBe(200);
    expect(one.body.job.insurerCover).toMatchObject({ covered: true, name: insurer.name });

    const session = await request(techApp).get("/api/jobs/customer/session").set(auth);
    expect(session.status).toBe(200);
    expect(session.body.live_job.insurerCover.covered).toBe(true);

    const active = await request(techApp).get("/api/jobs/customer/active").set(auth);
    expect(active.body.active_job.insurerCover.covered).toBe(true);

    // The insurer chooses not to be named: the app says "your insurance".
    const patched = await request(adminApp).patch(`/api/insurers/${insurer.id}`).set(admin()).send({ showNameInApp: false });
    expect(patched.status).toBe(200);
    expect(patched.body.insurer.showNameInApp).toBe(false);
    const unnamed = await request(techApp).get(`/api/jobs/${job._id}`).set(auth);
    expect(unnamed.body.job.insurerCover.name).toBeNull();

    // A visit that is not covered says why.
    await Job.updateOne({ _id: job._id }, { $set: { "insurer.covered": false, "insurer.reason": "limit_used", job_status: "completed", completed_at: new Date() } });
    const receipt = await request(techApp).get(`/api/receipts/job/${job._id}`).set(auth);
    expect(receipt.status).toBe(200);
    expect(receipt.body.insurerCover).toEqual({
      covered: false,
      name: null,
      reason: "limit_used",
      reason_text: "Every covered visit has been used",
    });
  });

  test("a car shows its cover only to the customer whose phone the insurer listed", async () => {
    const insurer = await makeInsurer();
    const auth = await portalFor(insurer);
    await addCar(auth, "31 4827");
    await addCar(auth, "55 1234", { holderPhone: "+974 5999 0001", vin: "JTMHV05J604123456" });

    const owner = await seedCustomer({ phone_number: "+97450000142" });
    const mine = await seedCustomerVehicle(owner, { plate_number: "314827" });
    const plain = await seedCustomerVehicle(owner, { plate_number: "11 1111" });
    const res = await request(techApp).get("/api/vehicles").set(bearer(customerToken(owner._id)));
    expect(res.status).toBe(200);
    const byId = new Map(res.body.vehicles.map((v) => [String(v._id), v]));
    expect(byId.get(String(mine._id)).cover).toMatchObject({ covered: true, name: insurer.name });
    expect(new Date(byId.get(String(mine._id)).cover.until).toISOString().slice(0, 10)).toBe(day(335));
    expect(byId.get(String(plain._id)).cover).toBeUndefined();
    // Everything the list sent before is still there.
    expect(byId.get(String(mine._id)).vehicle_make).toBeTruthy();

    // Someone else types the same plate: nothing about its insurer.
    const stranger = await seedCustomer({ phone_number: "+97455500777", email: "stranger@test.local" });
    await seedCustomerVehicle(stranger, { plate_number: "31-4827" });
    const theirs = await request(techApp).get("/api/vehicles").set(bearer(customerToken(stranger._id)));
    expect(theirs.status).toBe(200);
    expect(theirs.body.vehicles[0].cover).toBeUndefined();
    expect(JSON.stringify(theirs.body)).not.toContain(insurer.name);

    // Found by VIN, with the insurer's name off.
    await Insurer.updateOne({ _id: insurer.id }, { $set: { showNameInApp: false } });
    const vinOwner = await seedCustomer({ phone_number: "59990001", email: "vin@test.local" });
    await seedCustomerVehicle(vinOwner, { plate_number: "", vin_number: "jtmhv05j604123456" });
    const byVin = await request(techApp).get("/api/vehicles").set(bearer(customerToken(vinOwner._id)));
    expect(byVin.body.vehicles[0].cover).toMatchObject({ covered: true, name: null });

    // A car taken off cover shows nothing.
    await models.CoveredVehicle.updateOne({ plateKey: "314827" }, { $set: { status: "cancelled" } });
    const after = await request(techApp).get("/api/vehicles").set(bearer(customerToken(owner._id)));
    expect(after.body.vehicles.every((v) => v.cover === undefined)).toBe(true);
  });
});
