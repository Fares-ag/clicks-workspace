// Admin speed, 3 Dec 2026. A technician's photo is saved inside their record
// (140-320 KB each on production). It used to ride on every answer that named
// a technician: the roster, the live map, each row of the job list (3 MB for
// 40 rows), every job page. Now no list or job answer carries a photo; the
// website asks for all photos once, from GET /api/technicians/avatars.
const request = require("supertest");
const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const { seedAdmin, seedCustomer, seedTechnician, seedCustomerJob } = require("../helpers/seed");
const { adminToken, bearer } = require("../helpers/tokens");
const { Technician, Vehicle, VehicleMake, VehicleModel } = require("../../clicks-shared/models");
const { clearPayloadCache } = require("../../clicks-shared/utils/payloadCache");
const { clearCountCache } = require("../../clicks-shared/utils/cachedCount");
const { invalidateTechnicianRoster } = require("../../clicks-shared/utils/adminLookups");
const { clearTechnicianAvatars } = require("../../clicks-shared/utils/technicianAvatars");

const photo = (letter, size = 200000) => `data:image/jpeg;base64,${letter.repeat(size)}`;
const PHOTO_A = photo("A");
const PHOTO_B = photo("B");
// The smallest picture there is: one transparent dot.
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64"
);
const LINK = "https://files.example.test/technicians/one.jpg";

let adminApp;
const admin = (role = "Super Admin") => bearer(adminToken(role));
const get = (path, role) => request(adminApp).get(path).set(admin(role));

beforeAll(async () => {
  await connectTestDb();
  adminApp = require("../../clicks-admin-api/src/createApp").createAdminApp();
});

afterAll(async () => {
  await disconnectTestDb();
});

beforeEach(async () => {
  await clearCollections();
  clearPayloadCache();
  clearCountCache();
  invalidateTechnicianRoster();
  clearTechnicianAvatars();
  require("../../clicks-admin-api/src/controllers/technicianController").clearLiveMapMemo?.();
  await seedAdmin();
});

const uniqueTech = (n, overrides = {}) =>
  seedTechnician({ email: `avatar-${n}@test.local`, phone: `+9745550000${n}`, ...overrides });

describe("GET /api/technicians/avatars", () => {
  test("gives every photo by technician id; a technician without one is left out", async () => {
    const withPhoto = await uniqueTech(1, { profilePicture: PHOTO_A });
    const withLink = await uniqueTech(2, { profilePicture: LINK });
    const without = await uniqueTech(3);

    const res = await get("/api/technicians/avatars");
    expect(res.status).toBe(200);
    expect(res.body.avatars[String(withPhoto._id)]).toBe(PHOTO_A);
    expect(res.body.avatars[String(withLink._id)]).toBe(LINK);
    expect(res.body.avatars).not.toHaveProperty(String(without._id));
    expect(Object.keys(res.body.avatars)).toHaveLength(2);
  });

  test("asked again with the mark it was given, the answer is an empty 304", async () => {
    await uniqueTech(1, { profilePicture: PHOTO_A });
    const first = await get("/api/technicians/avatars");
    expect(first.headers.etag).toBeTruthy();
    expect(first.headers["cache-control"]).toBe("private, no-cache");

    const again = await get("/api/technicians/avatars").set("If-None-Match", first.headers.etag);
    expect(again.status).toBe(304);
    expect(again.text || "").toBe("");
  });

  test("a photo the office changes shows at once, with a new mark", async () => {
    const tech = await uniqueTech(1, { profilePicture: PHOTO_A });
    const first = await get("/api/technicians/avatars");
    expect(first.body.avatars[String(tech._id)]).toBe(PHOTO_A);

    const saved = await request(adminApp)
      .put(`/api/technicians/${tech._id}`)
      .set(admin())
      .field("firstName", "Renamed")
      .attach("profileImage", PNG, { filename: "photo.png", contentType: "image/png" });
    expect(saved.status).toBe(200);

    const second = await get("/api/technicians/avatars").set("If-None-Match", first.headers.etag);
    expect(second.status).toBe(200);
    expect(second.body.avatars[String(tech._id)]).toBe(`data:image/png;base64,${PNG.toString("base64")}`);
    expect(second.headers.etag).not.toBe(first.headers.etag);
  });

  test("only the photo that changed is read again", async () => {
    const one = await uniqueTech(1, { profilePicture: PHOTO_A });
    const two = await uniqueTech(2, { profilePicture: PHOTO_A });
    await get("/api/technicians/avatars");

    const find = jest.spyOn(Technician.collection, "find");
    try {
      const { invalidateTechnicianAvatars } = require("../../clicks-shared/utils/technicianAvatars");
      // Nothing changed: no photo is read.
      invalidateTechnicianAvatars();
      await get("/api/technicians/avatars");
      expect(find).not.toHaveBeenCalled();

      await Technician.updateOne({ _id: two._id }, { $set: { profilePicture: PHOTO_B } });
      invalidateTechnicianAvatars();
      const res = await get("/api/technicians/avatars");
      expect(find).toHaveBeenCalledTimes(1);
      expect(find.mock.calls[0][0]._id.$in.map(String)).toEqual([String(two._id)]);
      expect(res.body.avatars[String(one._id)]).toBe(PHOTO_A);
      expect(res.body.avatars[String(two._id)]).toBe(PHOTO_B);
    } finally {
      find.mockRestore();
    }
  });

  test("needs a signed-in office user", async () => {
    const res = await request(adminApp).get("/api/technicians/avatars");
    expect(res.status).toBe(401);
  });
});

describe("no list or job answer carries a photo", () => {
  test("job list, job page, technicians list, live map, roster, vehicles, performance", async () => {
    const tech = await uniqueTech(1, {
      profilePicture: PHOTO_A,
      homeHeroUrl: PHOTO_B,
      currentLocation: { type: "Point", coordinates: [51.53, 25.28] },
      lastLocationAt: new Date(),
      lastHeartbeatAt: new Date(),
    });
    const customer = await seedCustomer();
    const job = await seedCustomerJob({ customer, technician: tech, jobStatus: "accepted" });
    const make = await VehicleMake.create({ makeName: "Toyota", isActive: true });
    const model = await VehicleModel.create({ modelName: "Hiace", makeId: make._id, isActive: true });
    const van = await Vehicle.create({
      make: make._id,
      model: model._id,
      year: 2022,
      plateNumber: "AV-1",
      vinNumber: "VIN-AV-1",
      color: "White",
      assignedTechnician: tech._id,
    });
    await Technician.updateOne({ _id: tech._id }, { $set: { assignedVehicle: van._id } });

    const paths = [
      "/api/jobs?page=1&limit=40",
      `/api/jobs/${job._id}`,
      "/api/technicians?page=1&limit=50",
      "/api/technicians/live-map",
      "/api/technicians/assignment-roster",
      "/api/vehicles?page=1&limit=20",
      `/api/vehicles/${van._id}`,
      "/api/performance",
    ];
    for (const path of paths) {
      const res = await get(path);
      expect({ path, status: res.status }).toEqual({ path, status: 200 });
      expect({ path, photo: /data:image/.test(JSON.stringify(res.body)) }).toEqual({ path, photo: false });
      expect({ path, bytes: JSON.stringify(res.body).length < 50000 }).toEqual({ path, bytes: true });
    }

    const list = await get("/api/jobs?page=1&limit=40");
    const row = list.body.jobs.find((j) => String(j._id) === String(job._id));
    expect(String(row.assignedTechnician._id)).toBe(String(tech._id));
    expect(row.assignedTechnician.firstName).toBe("Test");
  });
});

describe("GET /api/technicians/:id", () => {
  test("the technician's own page still has the photo and the home picture", async () => {
    const tech = await uniqueTech(1, {
      profilePicture: PHOTO_A,
      homeHeroUrl: PHOTO_B,
      drivingLicenseFront: photo("C", 1000),
    });
    const res = await get(`/api/technicians/${tech._id}`);
    expect(res.status).toBe(200);
    const body = res.body.technician || res.body;
    expect(body.profilePicture).toBe(PHOTO_A);
    expect(body.homeHeroUrl).toBe(PHOTO_B);
    expect(body.firstName).toBe("Test");
    expect(body).not.toHaveProperty("password");
    // A full admin sees the scans, as before.
    expect(body.drivingLicenseFront).toBe(photo("C", 1000));
  });

  test("an unknown technician is still a 404", async () => {
    const res = await get("/api/technicians/507f1f77bcf86cd799439099");
    expect(res.status).toBe(404);
  });
});

describe("saving a technician", () => {
  test("the answer to an edit carries no photo, and the photo is kept", async () => {
    const tech = await uniqueTech(1, { profilePicture: PHOTO_A, homeHeroUrl: PHOTO_B });
    const res = await request(adminApp)
      .put(`/api/technicians/${tech._id}`)
      .set(admin())
      .send({ firstName: "Renamed" });
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).not.toMatch(/data:image/);
    const stored = await Technician.findById(tech._id).lean();
    expect(stored.firstName).toBe("Renamed");
    expect(stored.profilePicture).toBe(PHOTO_A);
    expect(stored.homeHeroUrl).toBe(PHOTO_B);
  });
});

describe("a status change", () => {
  test("does not read the pictures, and leaves them as they were", async () => {
    const { setTechnicianStatus } = require("../../clicks-shared/services/technicianOnlineHours");
    const tech = await uniqueTech(1, { profilePicture: PHOTO_A, homeHeroUrl: PHOTO_B, currentStatus: "Online" });

    const changed = await setTechnicianStatus(tech._id, "On Job");
    expect(changed.currentStatus).toBe("On Job");
    expect(changed.profilePicture).toBeUndefined();
    await setTechnicianStatus(tech._id, "Offline");

    const stored = await Technician.findById(tech._id).lean();
    expect(stored.currentStatus).toBe("Offline");
    expect(stored.profilePicture).toBe(PHOTO_A);
    expect(stored.homeHeroUrl).toBe(PHOTO_B);
  });
});

describe("the technician page opens first, its files fill in after", () => {
  const seedWithFiles = () =>
    uniqueTech(1, {
      profilePicture: PHOTO_A,
      homeHeroUrl: PHOTO_B,
      drivingLicenseFront: photo("C", 1000),
      workPermitBack: photo("D", 1000),
    });

  test("?files=0 gives the record with no file, and says which files are on record", async () => {
    const tech = await seedWithFiles();
    const res = await get(`/api/technicians/${tech._id}?files=0`);
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).not.toMatch(/data:image/);
    expect(res.body.technician.firstName).toBe("Test");
    expect(res.body.technician.documentsOnFile).toEqual({
      workPermitFront: false,
      workPermitBack: true,
      drivingLicenseFront: true,
      drivingLicenseBack: false,
    });
    expect(res.body.technician.picturesOnFile).toEqual({ profilePicture: true, homeHeroUrl: true });
  });

  test("/files gives a full admin the pictures and the scans", async () => {
    const tech = await seedWithFiles();
    const res = await get(`/api/technicians/${tech._id}/files`);
    expect(res.status).toBe(200);
    expect(res.body.files.profilePicture).toBe(PHOTO_A);
    expect(res.body.files.homeHeroUrl).toBe(PHOTO_B);
    expect(res.body.files.drivingLicenseFront).toBe(photo("C", 1000));
    expect(res.body.files.workPermitBack).toBe(photo("D", 1000));
    expect(res.body.files.workPermitFront).toBeUndefined();
  });

  test("/files gives a dispatcher the pictures but never a scan", async () => {
    const tech = await seedWithFiles();
    await seedAdmin({ _id: "507f1f77bcf86cd799439012", role: "Job Dispatcher" });
    const res = await request(adminApp)
      .get(`/api/technicians/${tech._id}/files`)
      .set(bearer(adminToken("Job Dispatcher", "507f1f77bcf86cd799439012")));
    expect(res.status).toBe(200);
    expect(res.body.files.profilePicture).toBe(PHOTO_A);
    expect(Object.keys(res.body.files).sort()).toEqual(["homeHeroUrl", "profilePicture"]);

    const page = await request(adminApp)
      .get(`/api/technicians/${tech._id}?files=0`)
      .set(bearer(adminToken("Job Dispatcher", "507f1f77bcf86cd799439012")));
    expect(page.status).toBe(200);
    expect(page.body.technician.documentsOnFile.drivingLicenseFront).toBe(true);
    expect(page.body.technician).not.toHaveProperty("drivingLicenseFront");
  });

  test("/files of an unknown technician is a 404", async () => {
    const res = await get("/api/technicians/507f1f77bcf86cd799439099/files");
    expect(res.status).toBe(404);
  });
});
