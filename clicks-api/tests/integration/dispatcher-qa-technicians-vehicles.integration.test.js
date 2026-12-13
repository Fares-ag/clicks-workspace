/**
 * Dispatcher QA, 28 Nov 2026: technicians, vehicles, vehicle insurance and
 * the Dashboard (docs/investigations/dispatcher-qa-2026-11-28.md).
 */
const request = require("supertest");
const bcrypt = require("../../clicks-admin-api/node_modules/bcryptjs");
const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const { adminToken, bearer } = require("../helpers/tokens");
const {
  seedAdmin,
  seedTechnician,
  seedCustomer,
  seedCustomerJob,
} = require("../helpers/seed");
const {
  Technician,
  Job,
  Vehicle,
  VehicleMake,
  VehicleModel,
  VehicleInsurance,
  SOSRequest,
  PlatformStats,
  TechnicianEarnings,
} = require("../../clicks-shared/models");
const AdminAuditLog = require("../../clicks-shared/models/AdminAuditLog");
const { clearPayloadCache } = require("../../clicks-shared/utils/payloadCache");
const { clearCountCache } = require("../../clicks-shared/utils/cachedCount");
const { invalidateTechnicianRoster } = require("../../clicks-shared/utils/adminLookups");

const ADMIN_ID = "507f1f77bcf86cd799439011";
const DISPATCHER_ID = "507f1f77bcf86cd799439044";

let adminApp;
let technicianController;
let dashboardController;

beforeAll(async () => {
  await connectTestDb();
  adminApp = require("../../clicks-admin-api/src/createApp").createAdminApp();
  technicianController = require("../../clicks-admin-api/src/controllers/technicianController");
  dashboardController = require("../../clicks-admin-api/src/controllers/dashboardController");
});

afterAll(async () => {
  await disconnectTestDb();
});

beforeEach(async () => {
  await clearCollections();
  clearPayloadCache();
  clearCountCache();
  invalidateTechnicianRoster();
  technicianController.clearTechnicianReadMemos();
  dashboardController.clearDashboardLiveMemos();
  await seedAdmin({ _id: ADMIN_ID, role: "Admin" });
  await seedAdmin({ _id: DISPATCHER_ID, role: "Job Dispatcher" });
});

const asAdmin = () => bearer(adminToken("Admin", ADMIN_ID));
const asDispatcher = () => bearer(adminToken("Job Dispatcher", DISPATCHER_ID));
const api = (method, path, who) => request(adminApp)[method](path).set(who());

const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");
const png = (name) => [PNG, { filename: `${name}.png`, contentType: "image/png" }];

let seq = 0;
async function seedVan(overrides = {}) {
  seq += 1;
  const make = await VehicleMake.create({ makeName: `Toyota-${seq}`, isActive: true });
  const model = await VehicleModel.create({ modelName: `Hiace-${seq}`, makeId: make._id, isActive: true });
  return Vehicle.create({
    make: make._id,
    model: model._id,
    year: 2022,
    plateNumber: `P-${Date.now()}-${seq}`,
    vinNumber: `VIN-${Date.now()}-${seq}`,
    color: "White",
    ...overrides,
  });
}

async function seedTech(overrides = {}) {
  seq += 1;
  return seedTechnician({ email: `tech-${seq}-${Date.now()}@test.local`, ...overrides });
}

// ---------------------------------------------------------------------------
describe("1. who may change what on a technician", () => {
  test("a dispatcher cannot add a technician; an admin can", async () => {
    const body = { firstName: "New", lastName: "Tech", email: "new@test.local", phone: "+97455500001", password: "Secret#123" };
    expect((await api("post", "/api/technicians", asDispatcher).send(body)).status).toBe(403);
    expect((await api("post", "/api/technicians", asAdmin).send(body)).status).toBe(201);
  });

  test("a dispatcher edits name, phone and expertise, but not password, email, documents or approval", async () => {
    const tech = await seedTech({ applicationStatus: "Pending", firstName: "Omar" });
    const ok = await api("put", `/api/technicians/${tech._id}`, asDispatcher).send({
      firstName: "Omer",
      phone: "+97455500077",
      expertise: ["Battery Replacement"],
      // An older page always sends the email: unchanged, it is not a change.
      email: tech.email,
    });
    expect(ok.status).toBe(200);
    const stored = await Technician.findById(tech._id).select("+password").lean();
    expect(stored.firstName).toBe("Omer");
    expect(stored.phone).toBe("+97455500077");

    for (const body of [
      { password: "Hijack#123" },
      { email: "elsewhere@test.local" },
      { applicationStatus: "Approved" },
      { workPermitExpiration: "2027-01-01" },
    ]) {
      const res = await api("put", `/api/technicians/${tech._id}`, asDispatcher).send(body);
      expect({ body, status: res.status, code: res.body.code }).toEqual({ body, status: 403, code: "ADMIN_ONLY_FIELDS" });
    }
    const after = await Technician.findById(tech._id).select("+password").lean();
    expect(await bcrypt.compare("password123", after.password)).toBe(true);
    expect(after.email).toBe(tech.email);
    expect(after.applicationStatus).toBe("Pending");

    const upload = await request(adminApp)
      .post(`/api/technicians/${tech._id}/upload-documents`)
      .set(asDispatcher())
      .attach("workPermitFront", ...png("permit"));
    expect(upload.status).toBe(403);
    const photo = await request(adminApp)
      .put(`/api/technicians/${tech._id}`)
      .set(asDispatcher())
      .attach("profileImage", ...png("me"));
    expect(photo.status).toBe(403);
  });

  test("an admin's approval is written to the audit log", async () => {
    const tech = await seedTech({ applicationStatus: "Pending" });
    const res = await api("put", `/api/technicians/${tech._id}`, asAdmin).send({ applicationStatus: "Approved" });
    expect(res.status).toBe(200);
    expect(res.body.technician.password).toBeUndefined();
    const rows = await AdminAuditLog.find({ entity_id: tech._id }).lean();
    const approval = rows.find((r) => r.action === "technician.application_approved");
    expect(approval).toBeTruthy();
    expect(approval.changes.applicationStatus).toEqual({ from: "Pending", to: "Approved" });
    expect(String(approval.admin_id)).toBe(ADMIN_ID);
  });

  test("an admin's password change is audited without the password", async () => {
    const tech = await seedTech();
    const res = await api("put", `/api/technicians/${tech._id}`, asAdmin).send({ password: "NewPass#456" });
    expect(res.status).toBe(200);
    const stored = await Technician.findById(tech._id).select("+password").lean();
    expect(await bcrypt.compare("NewPass#456", stored.password)).toBe(true);
    const row = await AdminAuditLog.findOne({ entity_id: tech._id, action: "technician.update" }).lean();
    expect(row.changes.password).toBe("changed");
    expect(JSON.stringify(row)).not.toContain("NewPass");
  });

  test("status and vehicle are refused on PUT: they have their own routes", async () => {
    const tech = await seedTech({ currentStatus: "Offline" });
    const van = await seedVan();
    const status = await api("put", `/api/technicians/${tech._id}`, asAdmin).send({ currentStatus: "Online" });
    expect(status.status).toBe(400);
    const vehicle = await api("put", `/api/technicians/${tech._id}`, asAdmin).send({ assignedVehicle: String(van._id) });
    expect(vehicle.status).toBe(400);
    const stored = await Technician.findById(tech._id).lean();
    expect(stored.currentStatus).toBe("Offline");
    expect(stored.assignedVehicle || null).toBeNull();
  });

  test("isActive on PUT keeps the switch's job-in-progress check", async () => {
    const tech = await seedTech({ currentStatus: "On Job" });
    await seedCustomerJob({ technician: tech, jobStatus: "in_progress" });
    const res = await api("put", `/api/technicians/${tech._id}`, asDispatcher).send({ isActive: false });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("TECHNICIAN_HAS_ACTIVE_JOB");
    expect((await Technician.findById(tech._id).lean()).isActive).toBe(true);
  });
});

// ---------------------------------------------------------------------------
describe("2-3. adding and editing a technician keeps the files and dates", () => {
  test("Add Technician saves the photo, four documents and both expiry dates, logs nothing, returns no hash", async () => {
    const logs = jest.spyOn(console, "log");
    const res = await request(adminApp)
      .post("/api/technicians")
      .set(asAdmin())
      .field("firstName", "Khalid")
      .field("lastName", "Nasser")
      .field("email", "khalid@test.local")
      .field("phone", "+97455511122")
      .field("password", "Plain#Secret1")
      .field("expertise", "Battery Replacement")
      .field("workPermitExpiry", "2027-03-15")
      .field("licenseExpiry", "2028-06-30")
      .attach("profileImage", ...png("photo"))
      .attach("workPermitFront", ...png("wpf"))
      .attach("workPermitBack", ...png("wpb"))
      .attach("licenseFront", ...png("dlf"))
      .attach("licenseBack", ...png("dlb"));
    const logged = JSON.stringify(logs.mock.calls);
    logs.mockRestore();
    expect(res.status).toBe(201);
    expect(res.body.technician.password).toBeUndefined();
    expect(logged).not.toContain("Plain#Secret1");
    expect(logged).not.toContain("Bearer");

    const stored = await Technician.findOne({ email: "khalid@test.local" })
      .select("+workPermitFront +workPermitBack +drivingLicenseFront +drivingLicenseBack")
      .lean();
    for (const field of ["profilePicture", "workPermitFront", "workPermitBack", "drivingLicenseFront", "drivingLicenseBack"]) {
      expect({ field, saved: String(stored[field] || "").startsWith("data:image/png;base64,") }).toEqual({ field, saved: true });
    }
    expect(stored.workPermitExpiration.toISOString().slice(0, 10)).toBe("2027-03-15");
    expect(stored.drivingLicenseExpiration.toISOString().slice(0, 10)).toBe("2028-06-30");
    expect(stored.search_name).toBe("khalid nasser");
  });

  test("Edit Technician's file names are accepted and the new photo is saved", async () => {
    const tech = await seedTech();
    const res = await request(adminApp)
      .put(`/api/technicians/${tech._id}`)
      .set(asAdmin())
      .field("firstName", "Renamed")
      .attach("profileImage", ...png("photo"))
      .attach("drivingLicenseFront", ...png("dlf"))
      .attach("drivingLicenseBack", ...png("dlb"));
    expect(res.status).toBe(200);
    const stored = await Technician.findById(tech._id).select("+drivingLicenseFront +drivingLicenseBack").lean();
    expect(stored.firstName).toBe("Renamed");
    expect(stored.profilePicture).toMatch(/^data:image\/png;base64,/);
    expect(stored.drivingLicenseFront).toMatch(/^data:image\/png;base64,/);
    expect(stored.drivingLicenseBack).toMatch(/^data:image\/png;base64,/);
  });

  test("refused uploads are a readable 400, not a 500", async () => {
    const tech = await seedTech();
    const put = () => request(adminApp).put(`/api/technicians/${tech._id}`).set(asAdmin());

    const unexpected = await put().attach("passport", ...png("x"));
    expect(unexpected.status).toBe(400);
    expect(unexpected.body.code).toBe("UNEXPECTED_FILE_FIELD");
    expect(unexpected.body.message).toMatch(/passport/);

    const wrongType = await put().attach("workPermitFront", Buffer.from("hello"), {
      filename: "notes.txt",
      contentType: "text/plain",
    });
    expect(wrongType.status).toBe(400);
    expect(wrongType.body.code).toBe("UNSUPPORTED_FILE_TYPE");

    const pdf = await put().attach("workPermitFront", Buffer.from("%PDF-1.4"), {
      filename: "permit.pdf",
      contentType: "application/pdf",
    });
    expect(pdf.status).toBe(400);
    expect(pdf.body.code).toBe("FILE_STORAGE_UNAVAILABLE");

    const big = await put().attach("workPermitFront", Buffer.alloc(3 * 1024 * 1024, 1), {
      filename: "big.png",
      contentType: "image/png",
    });
    expect(big.status).toBe(400);
    expect(big.body.code).toBe("PICTURE_TOO_LARGE");

    const huge = await put().attach("workPermitFront", Buffer.alloc(6 * 1024 * 1024, 1), {
      filename: "huge.png",
      contentType: "image/png",
    });
    expect(huge.status).toBe(400);
    expect(huge.body.code).toBe("FILE_TOO_LARGE");
  });
});

// ---------------------------------------------------------------------------
describe("5-7, 12, 17. what a technician's page is sent", () => {
  test("documents reach admins only; the push token and hash reach nobody", async () => {
    const tech = await seedTech({
      fcm_token: "tok-secret",
      workPermitFront: "data:image/png;base64,AAAA",
      workPermitExpiration: new Date("2027-01-01"),
    });
    const admin = (await api("get", `/api/technicians/${tech._id}`, asAdmin)).body.technician;
    const dispatcher = (await api("get", `/api/technicians/${tech._id}`, asDispatcher)).body.technician;
    expect(admin.workPermitFront).toBe("data:image/png;base64,AAAA");
    expect(admin.documentsOnFile).toEqual({
      workPermitFront: true,
      workPermitBack: false,
      drivingLicenseFront: false,
      drivingLicenseBack: false,
    });
    expect(dispatcher.workPermitFront).toBeUndefined();
    expect(dispatcher.documentsOnFile.workPermitFront).toBe(true);
    expect(dispatcher.workPermitExpiration).toBeTruthy();
    for (const t of [admin, dispatcher]) {
      expect(t.fcm_token).toBeUndefined();
      expect(t.password).toBeUndefined();
    }
  });

  test("stats: totals are real for admins, and dispatchers get counts only", async () => {
    const tech = await seedTech();
    const a = await seedCustomerJob({ technician: tech, jobStatus: "completed", price: 150 });
    await seedCustomerJob({ technician: tech, jobStatus: "completed", price: 250 });
    await Job.updateOne(
      { _id: a._id },
      { $set: { finance_status: "audited", finance_cost_total: 40, finance_net_profit: 110 } }
    );
    await TechnicianEarnings.create({ technician_id: tech._id, cash_balance: 150 });

    const admin = (await api("get", `/api/technicians/${tech._id}/stats`, asAdmin)).body.stats;
    expect(admin.totalCompletedJobs).toBe(2);
    expect(admin.totalPrice).toBe("QR 400");
    expect(admin.totalCost).toBe("QR 40");
    expect(admin.totalProfit).toBe("QR 110");
    expect(admin.financeAuditedJobs).toBe(1);
    expect(admin.cashBalance).toBe(150);

    const dispatcher = (await api("get", `/api/technicians/${tech._id}/stats`, asDispatcher)).body.stats;
    expect(dispatcher).toEqual({ totalCompletedJobs: 2, ongoingJobs: 0, assignedVehicles: 0 });

    await Technician.updateOne({ _id: tech._id }, { $set: { performance: { totalEarnings: 9, cashBalance: 9, completedJobs: 2 } } });
    const perf = (await api("get", `/api/technicians/${tech._id}/performance`, asDispatcher)).body.performance;
    expect(perf.completedJobs).toBe(2);
    expect(perf.totalEarnings).toBeUndefined();
    expect(perf.cashBalance).toBeUndefined();
  });

  test("recent jobs carry their real status; cost and profit only for admins", async () => {
    const tech = await seedTech();
    await seedCustomerJob({ technician: tech, jobStatus: "cancelled" });
    await seedCustomerJob({ technician: tech, jobStatus: "on_hold" });
    const admin = (await api("get", `/api/technicians/${tech._id}/recent-jobs`, asAdmin)).body.jobs;
    expect(admin.map((j) => j.status).sort()).toEqual(["Cancelled", "On hold"]);
    expect(admin[0]).toHaveProperty("financeAudited", false);
    const dispatcher = (await api("get", `/api/technicians/${tech._id}/recent-jobs`, asDispatcher)).body.jobs;
    expect(dispatcher[0].cost).toBeUndefined();
    expect(dispatcher[0].profit).toBeUndefined();
    expect(dispatcher[0].price).toMatch(/^QR /);
  });
});

// ---------------------------------------------------------------------------
describe("9-11. the technician list", () => {
  const search = async (term) =>
    (await api("get", `/api/technicians?search=${encodeURIComponent(term)}`, asDispatcher)).body.technicians.map(
      (t) => `${t.firstName} ${t.lastName}`
    );

  test("a renamed technician is found by the new name, surname and email", async () => {
    const tech = await seedTech({ firstName: "Omar", lastName: "Haddad", email: "omar.h@test.local", phone: "+97455123456" });
    await api("put", `/api/technicians/${tech._id}`, asAdmin).send({ firstName: "Umar", lastName: "Saleh" }).expect(200);
    expect((await Technician.findById(tech._id).lean()).search_name).toBe("umar saleh");

    technicianController.clearTechnicianReadMemos();
    expect(await search("Umar")).toEqual(["Umar Saleh"]);
    expect(await search("Saleh")).toEqual(["Umar Saleh"]);
    expect(await search("umar sa")).toEqual(["Umar Saleh"]);
    expect(await search("omar.h@")).toEqual(["Umar Saleh"]);
    expect(await search("5512")).toEqual(["Umar Saleh"]);
    // The old surname is gone ("Omar" still matches: it is in the email).
    expect(await search("Haddad")).toEqual([]);
  });

  test("an edit through findByIdAndUpdate elsewhere keeps the search name too", async () => {
    const tech = await seedTech({ firstName: "Faisal", lastName: "Ali" });
    await Technician.findByIdAndUpdate(tech._id, { lastName: "Karim" });
    expect((await Technician.findById(tech._id).lean()).search_name).toBe("faisal karim");
  });

  test("the status-filtered list is fresh, not a 30 s copy", async () => {
    const tech = await seedTech({ currentStatus: "Offline" });
    const online = async () =>
      (await api("get", "/api/technicians?currentStatus=Online", asDispatcher)).body.technicians.length;
    expect(await online()).toBe(0);
    // Written by the tech API, which does not tell this process.
    await Technician.collection.updateOne({ _id: tech._id }, { $set: { currentStatus: "Online" } });
    await new Promise((r) => setTimeout(r, 2100));
    expect(await online()).toBe(1);
  });

  test("after Assign Vehicle the list shows the new vehicle", async () => {
    const tech = await seedTech();
    const van = await seedVan();
    const row = async () =>
      (await api("get", "/api/technicians", asDispatcher)).body.technicians.find((t) => String(t._id) === String(tech._id));
    expect((await row()).assignedVehicle).toBeNull();
    await api("patch", `/api/technicians/${tech._id}/assign-vehicle`, asDispatcher).send({ vehicleId: String(van._id) }).expect(200);
    expect((await row()).assignedVehicle.plateNumber).toBe(van.plateNumber);
  });
});

// ---------------------------------------------------------------------------
describe("4, 11. a vehicle has one technician", () => {
  const sides = async (van, ...techs) => ({
    vehicle: String((await Vehicle.findById(van._id).lean()).assignedTechnician || ""),
    techs: await Promise.all(
      techs.map(async (t) => String((await Technician.findById(t._id).lean()).assignedVehicle || ""))
    ),
  });

  test("moved on the vehicle page, it leaves the first technician (the QA case)", async () => {
    const khalid = await seedTech({ firstName: "Khalid" });
    const omar = await seedTech({ firstName: "Omar" });
    const van = await seedVan();
    await api("patch", `/api/technicians/${khalid._id}/assign-vehicle`, asDispatcher).send({ vehicleId: String(van._id) }).expect(200);

    const res = await api("put", `/api/vehicles/${van._id}`, asDispatcher).send({ assignedTechnician: String(omar._id) });
    expect(res.status).toBe(200);
    expect(await sides(van, khalid, omar)).toEqual({ vehicle: String(omar._id), techs: ["", String(van._id)] });
    expect(res.body.vehicle.assignedTechnician.firstName).toBe("Omar");
  });

  test("the vehicle page can clear the technician, on both sides", async () => {
    const tech = await seedTech();
    const van = await seedVan();
    await api("patch", `/api/technicians/${tech._id}/assign-vehicle`, asDispatcher).send({ vehicleId: String(van._id) }).expect(200);
    await api("put", `/api/vehicles/${van._id}`, asDispatcher).send({ assignedTechnician: "" }).expect(200);
    expect(await sides(van, tech)).toEqual({ vehicle: "", techs: [""] });
  });

  test("Unassign clears both sides", async () => {
    const tech = await seedTech();
    const van = await seedVan();
    await api("patch", `/api/technicians/${tech._id}/assign-vehicle`, asDispatcher).send({ vehicleId: String(van._id) }).expect(200);
    await api("patch", `/api/vehicles/${van._id}/unassign-technician`, asDispatcher).expect(200);
    expect(await sides(van, tech)).toEqual({ vehicle: "", techs: [""] });
  });

  test("a technician moved to another van frees the first one", async () => {
    const tech = await seedTech();
    const first = await seedVan();
    const second = await seedVan();
    await api("patch", `/api/technicians/${tech._id}/assign-vehicle`, asDispatcher).send({ vehicleId: String(first._id) }).expect(200);
    await api("patch", `/api/technicians/${tech._id}/assign-vehicle`, asDispatcher).send({ vehicleId: String(second._id) }).expect(200);
    expect((await Vehicle.findById(first._id).lean()).assignedTechnician || null).toBeNull();
    expect(String((await Vehicle.findById(second._id).lean()).assignedTechnician)).toBe(String(tech._id));
  });

  test("a van held by someone else asks first, then moves in one step", async () => {
    const khalid = await seedTech({ firstName: "Khalid", lastName: "A" });
    const omar = await seedTech({ firstName: "Omar" });
    const van = await seedVan();
    await api("patch", `/api/technicians/${khalid._id}/assign-vehicle`, asDispatcher).send({ vehicleId: String(van._id) }).expect(200);
    const asked = await api("patch", `/api/technicians/${omar._id}/assign-vehicle`, asDispatcher).send({ vehicleId: String(van._id) });
    expect(asked.status).toBe(409);
    expect(asked.body.assignedTo).toBe("Khalid A");
    await api("patch", `/api/technicians/${omar._id}/assign-vehicle`, asDispatcher)
      .send({ vehicleId: String(van._id), reassign: true })
      .expect(200);
    expect(await sides(van, khalid, omar)).toEqual({ vehicle: String(omar._id), techs: ["", String(van._id)] });
  });

  test("two dispatchers assigning the same van at once: one wins, the other is refused", async () => {
    const a = await seedTech();
    const b = await seedTech();
    const van = await seedVan();
    const results = await Promise.all(
      [a, b].map((t) =>
        api("patch", `/api/technicians/${t._id}/assign-vehicle`, asDispatcher).send({ vehicleId: String(van._id) })
      )
    );
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    const holders = await Technician.find({ assignedVehicle: van._id }).lean();
    expect(holders).toHaveLength(1);
    expect(String((await Vehicle.findById(van._id).lean()).assignedTechnician)).toBe(String(holders[0]._id));
  });

  /**
   * An assignment writes two records, one after the other. This stops the
   * first request just before its first or its second write, so what a
   * second request does in that gap is tested on purpose, not left to how
   * busy the machine is.
   */
  function heldBeforeWrite(which) {
    let release;
    let reached;
    const gate = new Promise((resolve) => (release = resolve));
    const halfWay = new Promise((resolve) => (reached = resolve));
    let writes = 0;
    const spies = [Vehicle, Technician].map((model) => {
      const real = model.findOneAndUpdate.bind(model);
      return jest.spyOn(model, "findOneAndUpdate").mockImplementation((...args) => {
        writes += 1;
        if (writes !== which) return real(...args);
        reached();
        return { lean: () => gate.then(() => real(...args).lean()) };
      });
    });
    return { halfWay, release, restore: () => spies.forEach((spy) => spy.mockRestore()) };
  }

  test("a second assignment arriving half-way through the first is refused, and the first stands", async () => {
    const a = await seedTech();
    const b = await seedTech();
    const van = await seedVan();
    const held = heldBeforeWrite(2);
    try {
      const first = api("patch", `/api/technicians/${a._id}/assign-vehicle`, asDispatcher)
        .send({ vehicleId: String(van._id) })
        .then((res) => res);
      await held.halfWay;
      const second = await api("patch", `/api/technicians/${b._id}/assign-vehicle`, asDispatcher).send({ vehicleId: String(van._id) });
      held.release();
      expect(second.status).toBe(409);
      expect((await first).status).toBe(200);
    } finally {
      held.release();
      held.restore();
    }
    expect(await sides(van, a, b)).toEqual({ vehicle: String(a._id), techs: [String(van._id), ""] });
  });

  test("the one who loses the van keeps the van they had", async () => {
    const a = await seedTech();
    const b = await seedTech();
    const old = await seedVan();
    const van = await seedVan();
    await api("patch", `/api/technicians/${a._id}/assign-vehicle`, asDispatcher).send({ vehicleId: String(old._id) }).expect(200);
    // The first request has looked (the van is free) and is stopped before it writes anything; the second takes the van.
    const held = heldBeforeWrite(1);
    try {
      const first = api("patch", `/api/technicians/${a._id}/assign-vehicle`, asDispatcher)
        .send({ vehicleId: String(van._id) })
        .then((res) => res);
      await held.halfWay;
      await api("patch", `/api/technicians/${b._id}/assign-vehicle`, asDispatcher).send({ vehicleId: String(van._id) }).expect(200);
      held.release();
      const lost = await first;
      expect(lost.status).toBe(409);
      expect(lost.body.code).toBe("VEHICLE_CHANGED");
    } finally {
      held.release();
      held.restore();
    }
    expect(await sides(van, a, b)).toEqual({ vehicle: String(b._id), techs: [String(old._id), String(van._id)] });
    expect(await sides(old, a)).toEqual({ vehicle: String(a._id), techs: [String(old._id)] });
  });
});

// ---------------------------------------------------------------------------
describe("4, 17. vehicle routes", () => {
  test("PUT writes only vehicle fields: never the market", async () => {
    const van = await seedVan();
    const res = await api("put", `/api/vehicles/${van._id}`, asDispatcher).send({ color: "Red", countryCode: "EG", isActive: false });
    expect(res.status).toBe(200);
    const stored = await Vehicle.findById(van._id).lean();
    expect(stored.color).toBe("Red");
    expect(stored.countryCode).toBe("QA");
    expect(stored.isActive).toBe(true);
  });

  test("a duplicate plate or VIN is a 409 with the reason", async () => {
    const van = await seedVan();
    const make = await VehicleMake.create({ makeName: "Nissan-dup", isActive: true });
    const model = await VehicleModel.create({ modelName: "Urvan-dup", makeId: make._id, isActive: true });
    const base = { make: String(make._id), model: String(model._id), year: "2023", color: "White" };
    const plate = await api("post", "/api/vehicles", asDispatcher).send({ ...base, plateNumber: van.plateNumber, vinNumber: "VIN-NEW-1" });
    expect(plate.status).toBe(409);
    expect(plate.body.message).toBe("Plate number already exists");
    const vin = await api("post", "/api/vehicles", asDispatcher).send({ ...base, plateNumber: "NEW-PLATE", vinNumber: van.vinNumber });
    expect(vin.status).toBe(409);
    expect(vin.body.message).toBe("VIN number already exists");
  });

  test("the switch takes the wanted state, and the list shows it at once", async () => {
    const van = await seedVan();
    const list = async () => (await api("get", "/api/vehicles", asDispatcher)).body.vehicles[0].isActive;
    expect(await list()).toBe(true);
    for (let i = 0; i < 2; i += 1) {
      await api("patch", `/api/vehicles/${van._id}/toggle-active`, asDispatcher).send({ isActive: false }).expect(200);
    }
    expect((await Vehicle.findById(van._id).lean()).isActive).toBe(false);
    expect(await list()).toBe(false);
  });

  test("a vehicle's technician is a summary, not the whole record", async () => {
    const tech = await seedTech({ fcm_token: "tok-vehicle" });
    const van = await seedVan();
    await api("patch", `/api/technicians/${tech._id}/assign-vehicle`, asDispatcher).send({ vehicleId: String(van._id) }).expect(200);
    const shown = (await api("get", `/api/vehicles/${van._id}`, asDispatcher)).body.vehicle.assignedTechnician;
    expect(shown.firstName).toBe(tech.firstName);
    expect(shown.fcm_token).toBeUndefined();
    expect(shown.currentLocation).toBeUndefined();
    expect(shown.expertise).toBeUndefined();
  });

  test("a search with a bracket is not a 500", async () => {
    await seedVan();
    expect((await api("get", "/api/vehicles?search=(", asDispatcher)).status).toBe(200);
  });
});

// ---------------------------------------------------------------------------
describe("16. vehicle insurance", () => {
  test("dispatchers are refused; the list is capped and the search escaped", async () => {
    const make = await VehicleMake.create({ makeName: "Kia-ins", isActive: true });
    const model = await VehicleModel.create({ modelName: "Rio-ins", makeId: make._id, isActive: true });
    await VehicleInsurance.insertMany(
      Array.from({ length: 105 }, (_, i) => ({
        make: make._id,
        model: model._id,
        year: 2020,
        color: "Blue",
        plateNumber: `INS-${i}`,
        vinNumber: `INSVIN-${i}`,
        clientName: `Client ${i}`,
        phoneNumber: `+9745550${String(i).padStart(4, "0")}`,
        subscriptionType: "Full Coverage",
        startDate: new Date(),
        endDate: new Date(),
        status: "Active",
        countryCode: "QA",
      }))
    );
    expect((await api("get", "/api/vehicle-insurance", asDispatcher)).status).toBe(403);
    const all = await api("get", "/api/vehicle-insurance?limit=0", asAdmin);
    expect(all.status).toBe(200);
    expect(all.body.insurances.length).toBeLessThanOrEqual(10);
    const capped = await api("get", "/api/vehicle-insurance?limit=5000", asAdmin);
    expect(capped.body.insurances).toHaveLength(100);
    expect((await api("get", "/api/vehicle-insurance?search=(", asAdmin)).status).toBe(200);
  });
});

// ---------------------------------------------------------------------------
describe("5, 14. the Dashboard", () => {
  test("money reaches admins only", async () => {
    const admin = (await api("get", "/api/dashboard/summary", asAdmin)).body;
    const dispatcher = (await api("get", "/api/dashboard/summary", asDispatcher)).body;
    expect(admin.earnings).toBeDefined();
    expect(admin.trends).toHaveProperty("earningsPct");
    expect(dispatcher.earnings).toBeUndefined();
    expect(dispatcher.trends).not.toHaveProperty("earningsPct");
    expect(dispatcher.currency).toBe("QAR");
    expect(dispatcher.jobs).toBeDefined();
  });

  test("a new SOS shows within a couple of seconds", async () => {
    const customer = await seedCustomer();
    const open = async () => (await api("get", "/api/dashboard/summary", asDispatcher)).body.sos.open;
    const badge = async () => (await api("get", "/api/dashboard/nav-badges", asDispatcher)).body.sos;
    expect(await open()).toBe(0);
    expect(await badge()).toBe(0);
    await SOSRequest.create({
      customer_id: customer._id,
      location: { type: "Point", coordinates: [51.53, 25.28] },
      status: "pending",
    });
    await new Promise((r) => setTimeout(r, 1100));
    expect(await open()).toBe(1);
    expect(await badge()).toBe(1);
  });

  test("applicants are not counted as active technicians; technician-made jobs say so", async () => {
    await seedTech({ applicationStatus: "Approved" });
    await seedTech({ applicationStatus: "Pending" });
    const tech = await seedTech();
    const job = await seedCustomerJob({ technician: tech, jobStatus: "pending" });
    await Job.updateOne(
      { _id: job._id },
      { $set: { created_by_technician: tech._id, createdByTechnicianName: "Test Technician" } }
    );
    const summary = (await api("get", "/api/dashboard/summary", asDispatcher)).body;
    expect(summary.technicians.active).toBe(2);
    expect(summary.jobs.pendingList[0].createdByTechnicianName).toBe("Test Technician");
    expect(String(summary.jobs.pendingList[0].created_by_technician)).toBe(String(tech._id));
  });

  test("the completion chart counts days on Qatar time", async () => {
    const tech = await seedTech();
    const job = await seedCustomerJob({ technician: tech, jobStatus: "completed" });
    // 22:30 UTC on the 1st is 01:30 on the 2nd in Qatar.
    const now = new Date();
    const at = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 3, 22, 30));
    await Job.updateOne({ _id: job._id }, { $set: { completed_at: at } });
    const qatarDay = new Date(at.getTime() + 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const res = await api("get", "/api/dashboard/job-completion?timeframe=7days", asDispatcher);
    expect(res.body.data).toEqual([{ date: qatarDay, jobs: 1 }]);
  });

  test("the background figures are refreshed every tick, not every other one", async () => {
    const { refreshDashboardStats, STATS_KEY } = require("../../clicks-admin-api/src/services/statsRefresher");
    // The last tick claimed the work 58 s ago (ticks are never exactly 60 s apart).
    await PlatformStats.create({ key: STATS_KEY, computed_at: new Date(Date.now() - 58000), value: { old: true } });
    const doc = await refreshDashboardStats();
    expect(doc.value.old).toBeUndefined();
    expect(doc.value.earnings).toBeDefined();
    // Straight after, it is fresh and the next caller does not run it again.
    const again = await refreshDashboardStats();
    expect(String(again.computed_at)).toBe(String(doc.computed_at));
  });
});
