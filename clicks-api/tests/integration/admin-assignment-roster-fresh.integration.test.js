const request = require("supertest");
const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const { adminToken, bearer } = require("../helpers/tokens");
const { seedAdmin, seedTechnician } = require("../helpers/seed");
const { Technician, Vehicle, VehicleMake, VehicleModel } = require("../../clicks-shared/models");
const {
  getSlimTechnicianRoster,
  invalidateTechnicianRoster,
} = require("../../clicks-shared/utils/adminLookups");
const { clearPayloadCache } = require("../../clicks-shared/utils/payloadCache");

let adminApp;

beforeAll(async () => {
  await connectTestDb();
  adminApp = require("../../clicks-admin-api/src/createApp").createAdminApp();
});

afterAll(async () => {
  await disconnectTestDb();
});

beforeEach(async () => {
  await clearCollections();
  invalidateTechnicianRoster();
  clearPayloadCache();
  await seedAdmin();
  await pastMemo();
});

const auth = () => bearer(adminToken("Super Admin"));
// What the "Assigned Technician" field on the website's job form is given.
const roster = async () =>
  (await request(adminApp).get("/api/technicians/assignment-roster").set(auth())).body.technicians;
// What the admin phone app's job form is given.
const list = async () =>
  (await request(adminApp).get("/api/technicians?limit=100").set(auth())).body.technicians;
const statusOf = (rows, tech) =>
  rows.find((t) => String(t._id) === String(tech._id))?.currentStatus;

// Longer than the endpoint's 2 s burst memo.
function pastMemo() {
  return new Promise((r) => setTimeout(r, 2200));
}

let n = 0;
const another = (overrides = {}) => {
  n += 1;
  return seedTechnician({
    email: `roster-${Date.now()}-${n}@test.local`,
    phone: `+9745551${String(1000 + n)}`,
    ...overrides,
  });
};

describe("The technician list a job form is given follows the database", () => {
  test("a technician the tech API switches Online can be picked on the next read", async () => {
    const tech = await another({ currentStatus: "Offline" });
    // Fill every cache the two lists used to answer from.
    await getSlimTechnicianRoster();
    expect(statusOf(await roster(), tech)).toBe("Offline");
    expect(statusOf(await list(), tech)).toBe("Offline");

    // The tech API is another process: it writes MongoDB and tells nobody here.
    await Technician.updateOne({ _id: tech._id }, { currentStatus: "Online" });
    await pastMemo();

    expect(statusOf(await roster(), tech)).toBe("Online");
    expect(statusOf(await list(), tech)).toBe("Online");
  });

  test("a technician who has gone Offline is no longer shown as Online", async () => {
    const tech = await another({ currentStatus: "Online" });
    await getSlimTechnicianRoster();
    expect(statusOf(await roster(), tech)).toBe("Online");
    expect(statusOf(await list(), tech)).toBe("Online");

    await Technician.updateOne({ _id: tech._id }, { currentStatus: "Offline" });
    await pastMemo();

    expect(statusOf(await roster(), tech)).toBe("Offline");
    expect(statusOf(await list(), tech)).toBe("Offline");
  });

  test("On Job is carried through, and an approval made elsewhere shows", async () => {
    const tech = await another({ currentStatus: "Online", applicationStatus: "Pending" });
    await getSlimTechnicianRoster();
    await roster();
    await list();

    await Technician.updateOne(
      { _id: tech._id },
      { currentStatus: "On Job", applicationStatus: "Approved" }
    );
    await pastMemo();

    const fromRoster = (await roster()).find((t) => String(t._id) === String(tech._id));
    expect(fromRoster.currentStatus).toBe("On Job");
    expect(fromRoster.applicationStatus).toBe("Approved");
    const fromList = (await list()).find((t) => String(t._id) === String(tech._id));
    expect(fromList.currentStatus).toBe("On Job");
    expect(fromList.applicationStatus).toBe("Approved");
  });

  test("a technician who registered after the roster was loaded is in the form list", async () => {
    await another({ firstName: "Early" });
    await getSlimTechnicianRoster();
    await roster();

    const late = await another({ firstName: "Late", currentStatus: "Online" });
    await pastMemo();

    expect(statusOf(await roster(), late)).toBe("Online");
  });

  test("a deactivated technician is left out; the rest come sorted by name", async () => {
    await another({ firstName: "Zaid", lastName: "A" });
    await another({ firstName: "Adam", lastName: "B" });
    const off = await another({ firstName: "Mona", lastName: "C" });
    await roster();

    await Technician.updateOne({ _id: off._id }, { isActive: false });
    await pastMemo();

    expect((await roster()).map((t) => t.firstName)).toEqual(["Adam", "Zaid"]);
  });

  test("each row keeps the fields the forms read, with the vehicle filled in", async () => {
    const make = await VehicleMake.create({ makeName: "Toyota", isActive: true });
    const model = await VehicleModel.create({ modelName: "Hilux", makeId: make._id, isActive: true });
    const vehicle = await Vehicle.create({
      make: make._id,
      model: model._id,
      year: 2024,
      plateNumber: "123456",
      vinNumber: "VIN-ROSTER-1",
      color: "White",
    });
    const withVan = await another({
      firstName: "Van",
      expertise: ["Towing", "Jump Start"],
      assignedVehicle: vehicle._id,
    });
    const onFoot = await another({ firstName: "Walk" });
    await pastMemo();

    const rows = await roster();
    const van = rows.find((t) => String(t._id) === String(withVan._id));
    expect(Object.keys(van).sort()).toEqual(
      ["_id", "applicationStatus", "assignedVehicle", "currentStatus", "expertise", "firstName", "lastName"].sort()
    );
    expect(van.expertise).toEqual(["Towing", "Jump Start"]);
    expect(van.assignedVehicle.plateNumber).toBe("123456");
    expect(van.assignedVehicle.make.makeName).toBe("Toyota");
    expect(van.assignedVehicle.model.modelName).toBe("Hilux");
    expect(rows.find((t) => String(t._id) === String(onFoot._id)).assignedVehicle).toBeNull();
  });

  test("an admin's own switch shows at once, without waiting out the memo", async () => {
    const tech = await another({ currentStatus: "Offline" });
    expect((await roster()).map((t) => String(t._id))).toContain(String(tech._id));

    const res = await request(adminApp)
      .patch(`/api/technicians/${tech._id}/toggle-active`)
      .set(auth())
      .send({ isActive: false });
    expect(res.status).toBe(200);

    expect((await roster()).map((t) => String(t._id))).not.toContain(String(tech._id));
  });
});
