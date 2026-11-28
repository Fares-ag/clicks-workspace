/**
 * The free inspection for an onboarded customer (one per customer):
 *   - the specialist offers a time; the customer sees it in the app;
 *   - the customer confirms it, which creates the booking and its lead for
 *     the job dispatcher, at no charge;
 *   - or the customer asks for another time and the specialist offers again;
 *   - a cancelled booking frees the inspection; a finished one uses it.
 */
const request = require("supertest");
const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const { adminToken, customerToken, bearer } = require("../helpers/tokens");
const {
  seedAdmin,
  seedCustomer,
  seedCustomerVehicle,
  seedOtpRecord,
  JOB_LAT,
  JOB_LNG,
} = require("../helpers/seed");
const {
  CustomerOnboarding,
  FreeInspection,
  ServiceRequest,
  Lead,
  Notification,
  Source,
  VehicleMake,
  VehicleModel,
  VehicleType,
  AdminAuditLog,
} = require("../../clicks-shared/models");
const { clearOpsSettingsCache } = require("../../clicks-shared/services/opsSettings");

const SPECIALIST_ID = "507f1f77bcf86cd799439021";
const DISPATCHER_ID = "507f1f77bcf86cd799439023";
const ROLE = "Mobile Support Specialist";

let adminApp;
let techApp;
let make;
let model;
let source;

const asSpecialist = () => bearer(adminToken(ROLE, SPECIALIST_ID));
const asAdmin = () => bearer(adminToken("Super Admin"));
const asDispatcher = () => bearer(adminToken("Job Dispatcher", DISPATCHER_ID));

function api(method, path, auth = asSpecialist()) {
  return request(adminApp)[method](`/api/onboarding${path}`).set(auth);
}

/** A slot inside working hours, `days` days ahead at `hour`:00 Qatar time. */
function slot(days = 2, hour = 10) {
  const d = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  d.setUTCHours(hour - 3, 0, 0, 0);
  return d;
}

/** A customer made by the specialist, with one car, and their app session. */
async function onboard(phone = "55512345") {
  const res = await api("post", "/").send({
    first_name: "Ahmed",
    last_name: "Mohamed",
    phone_number: phone,
    vehicles: [
      {
        vehicle_make: String(make._id),
        vehicle_model: String(model._id),
        year: 2021,
        vehicle_color: "White",
        plate_number: `P${phone.slice(-5)}`,
      },
    ],
  });
  expect(res.status).toBe(201);
  const customerId = res.body.customer.id;
  return {
    id: res.body.onboarding.id,
    customerId,
    vehicleId: res.body.vehicles[0].id,
    auth: bearer(customerToken(customerId)),
  };
}

const offer = (id, body, auth) => api("post", `/${id}/inspection`, auth).send(body);
const app = (method, path, auth) => request(techApp)[method](`/api/free-inspection${path}`).set(auth);
const confirm = (auth, body = {}) =>
  app("post", "/confirm", auth).send({ latitude: JOB_LAT, longitude: JOB_LNG, ...body });
const session = (auth) => request(techApp).get("/api/jobs/customer/session").set(auth);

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
  clearOpsSettingsCache();
  await seedAdmin();
  await seedAdmin({ _id: SPECIALIST_ID, role: ROLE });
  await seedAdmin({ _id: DISPATCHER_ID, role: "Job Dispatcher" });
  make = await VehicleMake.create({ makeName: "Toyota", isActive: true });
  model = await VehicleModel.create({ makeId: make._id, modelName: "Land Cruiser", isActive: true });
  await VehicleType.create({ typeName: "SUV", isActive: true });
  source = await Source.create({ mainSourceName: "App", isActive: true, subSources: [] });
});

describe("the specialist offers the free inspection", () => {
  test("an offer is stored, shown on the customer's page and sent to the customer", async () => {
    const c = await onboard();
    const before = await api("get", `/${c.id}`);
    expect(before.body.inspection).toBeNull();
    expect(before.body.onboarding.inspection_status).toBe("none");

    const time = slot();
    const res = await offer(c.id, {
      scheduled_for: time.toISOString(),
      customer_vehicle_id: c.vehicleId,
      note: "We will check the battery, tyres and fluids.",
    });
    expect(res.status).toBe(201);
    expect(res.body.inspection).toMatchObject({
      status: "proposed",
      proposal_count: 1,
      staff_note: "We will check the battery, tyres and fluids.",
      can_offer: true,
      can_withdraw: true,
      booking: null,
    });
    expect(new Date(res.body.inspection.proposed_for).getTime()).toBe(time.getTime());
    expect(res.body.inspection.vehicle).toMatchObject({ make: "Toyota", model: "Land Cruiser" });
    expect(res.body.onboarding.inspection_status).toBe("proposed");
    expect(res.body.onboarding.notes[0].text).toMatch(/Free inspection offered for/);

    // Nothing reaches dispatch until the customer confirms.
    expect(await ServiceRequest.countDocuments({})).toBe(0);
    expect(await Lead.countDocuments({})).toBe(0);

    const inbox = await Notification.find({ customer_id: c.customerId }).lean();
    expect(inbox).toHaveLength(1);
    expect(inbox[0]).toMatchObject({ event: "inspectionProposed", type: "inspection_proposed" });
    expect(inbox[0].data.kind).toBe("free_inspection");

    const audit = await AdminAuditLog.findOne({ action: "onboarding.inspection_offer" }).lean();
    expect(audit).toBeTruthy();
  });

  test("a full admin can offer it; a dispatcher cannot", async () => {
    const c = await onboard();
    expect((await offer(c.id, { scheduled_for: slot().toISOString() }, asDispatcher())).status).toBe(403);
    expect((await offer(c.id, { scheduled_for: slot().toISOString() }, asAdmin())).status).toBe(201);
  });

  test("the time must be given, in the future and inside working hours", async () => {
    const c = await onboard();
    const missing = await offer(c.id, {});
    expect(missing.status).toBe(400);
    expect(missing.body.code).toBe("SCHEDULED_FOR_REQUIRED");

    const past = await offer(c.id, { scheduled_for: new Date(Date.now() - 3600_000).toISOString() });
    expect(past.status).toBe(400);
    expect(past.body.code).toBe("SCHEDULED_FOR_PAST");

    const night = await offer(c.id, { scheduled_for: slot(2, 2).toISOString() });
    expect(night.status).toBe(400);
    expect(night.body.code).toBe("DISPATCH_WINDOW");
    expect(night.body.message).toMatch(/working hours/);

    expect(await FreeInspection.countDocuments({})).toBe(0);
  });

  test("a car from another account is refused", async () => {
    const c = await onboard();
    const stranger = await seedCustomer({ email: "stranger@test.local" });
    const theirs = await seedCustomerVehicle(stranger);
    const res = await offer(c.id, {
      scheduled_for: slot().toISOString(),
      customer_vehicle_id: String(theirs._id),
    });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("VEHICLE_NOT_FOUND");
  });

  test("a time slot that is already full is refused", async () => {
    await request(adminApp)
      .put("/api/ops-settings")
      .set(asAdmin())
      .send({ service_booking: { slot_capacity: 1 } });
    clearOpsSettingsCache();
    const time = slot();
    const other = await seedCustomer({ email: "busy@test.local" });
    await ServiceRequest.create({
      customer_id: other._id,
      service_type: "Battery Change",
      timing: "scheduled",
      scheduled_for: time,
      location: { type: "Point", coordinates: [JOB_LNG, JOB_LAT] },
    });
    const c = await onboard();
    const res = await offer(c.id, { scheduled_for: time.toISOString() });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("SLOT_FULL");
  });

  test("changing the time of an open offer tells the customer again", async () => {
    const c = await onboard();
    await offer(c.id, { scheduled_for: slot(2).toISOString() });
    const later = slot(3, 16);
    const res = await offer(c.id, { scheduled_for: later.toISOString() });
    expect(res.status).toBe(201);
    expect(res.body.inspection).toMatchObject({ status: "proposed", proposal_count: 2 });
    expect(new Date(res.body.inspection.proposed_for).getTime()).toBe(later.getTime());
    expect(res.body.inspection.events[0].kind).toBe("time_changed");
    expect(await FreeInspection.countDocuments({})).toBe(1);
    expect(await Notification.countDocuments({ customer_id: c.customerId })).toBe(2);
  });

  test("an offer can be withdrawn while the customer has not confirmed", async () => {
    const c = await onboard();
    expect((await api("post", `/${c.id}/inspection/withdraw`).send({})).status).toBe(409);

    await offer(c.id, { scheduled_for: slot().toISOString() });
    const res = await api("post", `/${c.id}/inspection/withdraw`).send({ reason: "Customer is travelling" });
    expect(res.status).toBe(200);
    expect(res.body.inspection).toMatchObject({
      status: "cancelled",
      cancel_reason: "Customer is travelling",
      can_offer: true,
      can_withdraw: false,
    });
    expect(res.body.onboarding.inspection_status).toBe("cancelled");

    // Gone from the app, and it cannot be confirmed any more.
    expect((await app("get", "/", c.auth)).body.free_inspection).toBeNull();
    const late = await confirm(c.auth);
    expect(late.status).toBe(409);
    expect(late.body.code).toBe("INSPECTION_NOT_PENDING");

    // It was not used: it can be offered again.
    expect((await offer(c.id, { scheduled_for: slot(4).toISOString() })).status).toBe(201);
  });
});

describe("the customer sees the offer in the app", () => {
  test("the offer is on the Home session and on its own endpoint", async () => {
    const c = await onboard();
    expect((await session(c.auth)).body.free_inspection).toBeNull();

    const time = slot();
    await offer(c.id, {
      scheduled_for: time.toISOString(),
      customer_vehicle_id: c.vehicleId,
      note: "Bring the car keys.",
    });

    const home = await session(c.auth);
    expect(home.status).toBe(200);
    expect(home.body.free_inspection).toMatchObject({
      status: "proposed",
      service_type: "Free Inspection",
      note: "Bring the car keys.",
      time_passed: false,
    });
    expect(new Date(home.body.free_inspection.proposed_for).getTime()).toBe(time.getTime());
    expect(home.body.free_inspection.vehicle).toMatchObject({ make: "Toyota", model: "Land Cruiser" });
    // An offer is not a booking yet.
    expect(home.body.upcoming_bookings).toHaveLength(0);
    expect(home.body.has_active_session).toBe(false);

    const direct = await app("get", "/", c.auth);
    expect(direct.body.free_inspection.id).toBe(home.body.free_inspection.id);
  });

  test("an account the customer took over in the app finds the offer waiting", async () => {
    const c = await onboard();
    await offer(c.id, { scheduled_for: slot().toISOString() });

    await seedOtpRecord({ phone: "+97455512345", otp: "483920", purpose: "registration", verified: true });
    const signUp = await request(techApp).post("/api/customers/register").send({
      phone_number: "+97455512345",
      first_name: "Ahmed",
      last_name: "Mohamed",
      email: "ahmed@example.com",
      password: "my-own-password",
      otp: "483920",
    });
    expect(signUp.status).toBe(201);
    const login = await request(techApp)
      .post("/api/customers/login")
      .send({ phone_number: "55512345", password: "my-own-password" });
    expect(login.status).toBe(200);
    const token = login.body.token || login.body.accessToken || login.body.access_token;
    expect(token).toBeTruthy();

    const home = await session(bearer(token));
    expect(home.status).toBe(200);
    expect(home.body.free_inspection).toMatchObject({ status: "proposed" });
  });

  test("another customer sees nothing and cannot confirm it", async () => {
    const c = await onboard();
    await offer(c.id, { scheduled_for: slot().toISOString() });
    const other = await seedCustomer({ email: "other@test.local" });
    const otherAuth = bearer(customerToken(other._id));
    expect((await app("get", "/", otherAuth)).body.free_inspection).toBeNull();
    const res = await confirm(otherAuth);
    expect(res.status).toBe(404);
    expect(res.body.code).toBe("INSPECTION_NOT_FOUND");
    expect((await request(techApp).get("/api/free-inspection")).status).toBe(401);
  });
});

describe("the customer confirms", () => {
  test("confirming creates the booking and a free lead for dispatch", async () => {
    const c = await onboard();
    const time = slot();
    await offer(c.id, {
      scheduled_for: time.toISOString(),
      customer_vehicle_id: c.vehicleId,
      note: "We will check the battery.",
    });

    const res = await confirm(c.auth, { address: "Villa 12, Al Waab", location_source: "pin" });
    expect(res.status).toBe(201);
    expect(res.body.service_request).toMatchObject({
      status: "pending",
      service_type: "Free Inspection",
      timing: "scheduled",
      customer_vehicle_id: c.vehicleId,
    });
    expect(res.body.service_request.location).toMatchObject({ address: "Villa 12, Al Waab", source: "pin" });

    const booking = await ServiceRequest.findOne({ customer_id: c.customerId }).lean();
    expect(booking.scheduled_for.getTime()).toBe(time.getTime());
    expect(booking.membership_cover).toBe("none");

    const lead = await Lead.findOne({ service_request_id: booking._id }).lean();
    expect(lead).toMatchObject({
      status: "new",
      inquiry: "Free Inspection",
      // The job type the dispatcher's form starts from.
      serviceType: "Inspection",
      proposedPrice: 0,
      clientMobileNumber: "+97455512345",
      vehicleMake: "Toyota",
    });
    expect(lead.internalNotes).toMatch(/^FREE INSPECTION/);
    expect(lead.internalNotes).toMatch(/No charge/);
    // The address has its own field, which convert copies to the job.
    expect(lead.location_label).toBe("Villa 12, Al Waab");
    expect(lead.preferredDateTime.getTime()).toBe(time.getTime());

    // The card is gone; the booking shows as upcoming like any other.
    const home = await session(c.auth);
    expect(home.body.free_inspection).toBeNull();
    expect(home.body.upcoming_bookings).toHaveLength(1);
    expect(home.body.upcoming_bookings[0].service_type).toBe("Free Inspection");

    const page = await api("get", `/${c.id}`);
    expect(page.body.inspection).toMatchObject({
      status: "confirmed",
      can_offer: false,
      can_withdraw: false,
    });
    expect(page.body.inspection.booking).toMatchObject({
      stage: "waiting_for_dispatch",
      lead_status: "new",
      address: "Villa 12, Al Waab",
    });
    expect(page.body.onboarding.inspection_status).toBe("confirmed");
    expect(page.body.onboarding.notes[0].text).toMatch(/Customer confirmed the free inspection/);
  });

  test("confirming twice gives the same booking, not a second one", async () => {
    const c = await onboard();
    await offer(c.id, { scheduled_for: slot().toISOString() });
    const first = await confirm(c.auth);
    const second = await confirm(c.auth);
    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    expect(second.body.service_request.id).toBe(first.body.service_request.id);
    expect(await ServiceRequest.countDocuments({})).toBe(1);
    expect(await Lead.countDocuments({})).toBe(1);
  });

  test("two confirmations at the same instant create one booking", async () => {
    const c = await onboard();
    await offer(c.id, { scheduled_for: slot().toISOString() });
    const results = await Promise.all([confirm(c.auth), confirm(c.auth)]);
    expect(results.map((r) => r.status).sort()).not.toContain(500);
    expect(await ServiceRequest.countDocuments({})).toBe(1);
    expect(await Lead.countDocuments({})).toBe(1);
  });

  test("the place is required, and the customer may choose another of their cars", async () => {
    const c = await onboard();
    await offer(c.id, { scheduled_for: slot().toISOString(), customer_vehicle_id: c.vehicleId });

    const noPlace = await app("post", "/confirm", c.auth).send({});
    expect(noPlace.status).toBe(400);
    expect(noPlace.body.code).toBe("SERVICE_LOCATION_REQUIRED");

    const stranger = await seedCustomer({ email: "stranger@test.local" });
    const theirs = await seedCustomerVehicle(stranger);
    const wrongCar = await confirm(c.auth, { customer_vehicle_id: String(theirs._id) });
    expect(wrongCar.status).toBe(404);
    expect(wrongCar.body.code).toBe("SERVICE_VEHICLE_NOT_FOUND");
    expect(await ServiceRequest.countDocuments({})).toBe(0);
    // A refused confirmation leaves the offer open.
    expect((await app("get", "/", c.auth)).body.free_inspection.status).toBe("proposed");
  });

  test("a time that has passed cannot be confirmed, only changed", async () => {
    const c = await onboard();
    await offer(c.id, { scheduled_for: slot().toISOString() });
    await FreeInspection.updateOne(
      { customer_id: c.customerId },
      { $set: { proposed_for: new Date(Date.now() - 2 * 3600_000) } }
    );
    expect((await app("get", "/", c.auth)).body.free_inspection.time_passed).toBe(true);

    const res = await confirm(c.auth);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("INSPECTION_TIME_PASSED");
    expect(await ServiceRequest.countDocuments({})).toBe(0);

    const ask = await app("post", "/request-time", c.auth).send({ preferred_for: slot(3).toISOString() });
    expect(ask.status).toBe(200);
    expect((await api("get", `/${c.id}`)).body.inspection.status).toBe("time_requested");
  });

  test("the dispatcher converts the lead into a job at no charge", async () => {
    const c = await onboard();
    await offer(c.id, { scheduled_for: slot().toISOString(), customer_vehicle_id: c.vehicleId });
    await confirm(c.auth);
    const lead = await Lead.findOne({ customer_id: c.customerId }).lean();

    const res = await request(adminApp)
      .post(`/api/leads/${lead._id}/convert`)
      .set(asDispatcher())
      .send({});
    expect(res.status).toBe(201);
    // Nothing typed by the dispatcher: the lead carries the type and the price.
    expect(res.body.job.jobType).toBe("Inspection");
    expect(res.body.job.issue).toBe("Free Inspection");
    expect(res.body.job.price).toBe(0);
    expect(String(res.body.job.service_request_id?._id || res.body.job.service_request_id)).toBe(
      String(lead.service_request_id)
    );

    const page = await api("get", `/${c.id}`);
    expect(page.body.inspection.status).toBe("confirmed");
    expect(page.body.inspection.booking).toMatchObject({ stage: "job_created", lead_status: "converted" });
  });
});

describe("the customer asks for another time", () => {
  test("offering the time they asked for keeps the car and the note of the offer", async () => {
    const c = await onboard();
    await offer(c.id, {
      scheduled_for: slot(2).toISOString(),
      customer_vehicle_id: c.vehicleId,
      note: "Bring the car keys.",
    });
    const preferred = slot(3, 17);
    await app("post", "/request-time", c.auth).send({ preferred_for: preferred.toISOString() });

    // Only "use the time they asked for": no car, no note in the request.
    expect((await offer(c.id, { use_requested: true })).status).toBe(201);
    const card = (await app("get", "/", c.auth)).body.free_inspection;
    expect(card).toMatchObject({ status: "proposed", note: "Bring the car keys." });
    expect(card.vehicle).toMatchObject({ id: c.vehicleId, make: "Toyota", model: "Land Cruiser" });
    expect(new Date(card.proposed_for).getTime()).toBe(preferred.getTime());

    // Naming no car on purpose ("the customer chooses") still clears it.
    await app("post", "/request-time", c.auth).send({ preferred_for: slot(4, 10).toISOString() });
    expect(
      (await offer(c.id, { use_requested: true, customer_vehicle_id: "", note: "" })).status
    ).toBe(201);
    const cleared = (await app("get", "/", c.auth)).body.free_inspection;
    expect(cleared.vehicle).toBeNull();
    expect(cleared.note).toBe("");
  });

  test("the preferred time reaches the specialist, who offers it back", async () => {
    const c = await onboard();
    await offer(c.id, { scheduled_for: slot(2).toISOString() });

    const preferred = slot(3, 17);
    const ask = await app("post", "/request-time", c.auth).send({
      preferred_for: preferred.toISOString(),
      note: "After work please",
    });
    expect(ask.status).toBe(200);
    expect(ask.body.free_inspection).toMatchObject({
      status: "time_requested",
      requested_note: "After work please",
    });
    expect(await ServiceRequest.countDocuments({})).toBe(0);

    const page = await api("get", `/${c.id}`);
    expect(page.body.inspection).toMatchObject({
      status: "time_requested",
      requested_note: "After work please",
      can_offer: true,
    });
    expect(new Date(page.body.inspection.requested_for).getTime()).toBe(preferred.getTime());
    expect(page.body.onboarding.notes[0].text).toMatch(/Customer asked for another time/);
    expect(page.body.onboarding.notes[0].text).toMatch(/After work please/);

    // The list can show exactly these customers.
    const list = await api("get", "/?inspection=time_requested");
    expect(list.body.items.map((i) => i.id)).toEqual([c.id]);
    expect(list.body.inspection_counts).toMatchObject({ time_requested: 1, proposed: 0 });
    expect((await api("get", "/summary")).body.inspections.time_requested).toBe(1);

    // It cannot be confirmed while the specialist has not answered.
    expect((await confirm(c.auth)).status).toBe(409);

    const back = await offer(c.id, { use_requested: true });
    expect(back.status).toBe(201);
    expect(back.body.inspection).toMatchObject({ status: "proposed", requested_for: null });
    expect(new Date(back.body.inspection.proposed_for).getTime()).toBe(preferred.getTime());

    const done = await confirm(c.auth);
    expect(done.status).toBe(201);
    expect(new Date(done.body.service_request.scheduled_for).getTime()).toBe(preferred.getTime());
  });

  test("the preferred time follows the same rules as a booking", async () => {
    const c = await onboard();
    await offer(c.id, { scheduled_for: slot().toISOString() });
    const night = await app("post", "/request-time", c.auth).send({ preferred_for: slot(2, 3).toISOString() });
    expect(night.status).toBe(400);
    expect(night.body.code).toBe("DISPATCH_WINDOW");
    const none = await app("post", "/request-time", c.auth).send({});
    expect(none.status).toBe(400);
    expect((await api("get", `/${c.id}`)).body.inspection.status).toBe("proposed");
  });

  test("without an open offer there is nothing to answer", async () => {
    const c = await onboard();
    const res = await app("post", "/request-time", c.auth).send({ preferred_for: slot().toISOString() });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("INSPECTION_NOT_PENDING");
    expect((await offer(c.id, { use_requested: true })).status).toBe(409);
  });
});

describe("one free inspection per customer", () => {
  test("a confirmed inspection cannot be offered or withdrawn again", async () => {
    const c = await onboard();
    await offer(c.id, { scheduled_for: slot().toISOString() });
    await confirm(c.auth);

    const again = await offer(c.id, { scheduled_for: slot(5).toISOString() });
    expect(again.status).toBe(409);
    expect(again.body.code).toBe("INSPECTION_ALREADY_BOOKED");
    const withdraw = await api("post", `/${c.id}/inspection/withdraw`).send({});
    expect(withdraw.status).toBe(409);
    expect(await FreeInspection.countDocuments({})).toBe(1);
  });

  test("a booking the customer cancels frees the inspection to be offered again", async () => {
    const c = await onboard();
    await offer(c.id, { scheduled_for: slot().toISOString() });
    const booked = await confirm(c.auth);
    const cancel = await request(techApp)
      .post(`/api/service-requests/${booked.body.service_request.id}/cancel`)
      .set(c.auth)
      .send({});
    expect(cancel.status).toBe(200);

    const page = await api("get", `/${c.id}`);
    expect(page.body.inspection).toMatchObject({ status: "cancelled", can_offer: true });
    expect(page.body.onboarding.inspection_status).toBe("cancelled");
    expect((await api("get", "/?inspection=cancelled")).body.items).toHaveLength(1);

    const again = await offer(c.id, { scheduled_for: slot(5).toISOString() });
    expect(again.status).toBe(201);
    expect(again.body.inspection).toMatchObject({ status: "proposed", booking: null });
    expect((await confirm(c.auth)).status).toBe(201);
    expect(await ServiceRequest.countDocuments({ status: "pending" })).toBe(1);
  });

  test("a finished inspection is used: it cannot be offered a second time", async () => {
    const c = await onboard();
    await offer(c.id, { scheduled_for: slot().toISOString() });
    const booked = await confirm(c.auth);
    await ServiceRequest.updateOne(
      { _id: booked.body.service_request.id },
      { $set: { status: "completed", completed_at: new Date() } }
    );

    const list = await api("get", "/");
    expect(list.body.items[0].inspection_status).toBe("completed");
    expect(list.body.inspection_counts.completed).toBe(1);

    const page = await api("get", `/${c.id}`);
    expect(page.body.inspection).toMatchObject({ status: "completed", can_offer: false });
    expect(page.body.inspection.booking.stage).toBe("done");

    const again = await offer(c.id, { scheduled_for: slot(5).toISOString() });
    expect(again.status).toBe(409);
    expect(again.body.code).toBe("INSPECTION_ALREADY_USED");
  });

  test("Inspection is a job type and a skill a technician can be given", async () => {
    const { JOB_TYPES, TECHNICIAN_EXPERTISE } = require("../../clicks-shared/constants/jobTypes");
    const Technician = require("../../clicks-shared/models/Technician");
    const Job = require("../../clicks-shared/models/Job");
    expect(JOB_TYPES).toContain("Inspection");
    expect(TECHNICIAN_EXPERTISE).toContain("Inspection");
    expect(new Technician({ expertise: ["Inspection"] }).validateSync(["expertise"])).toBeUndefined();
    expect(new Job({ jobType: "Inspection" }).validateSync(["jobType"])).toBeUndefined();
    expect(new Job({ jobType: "Free Inspection" }).validateSync(["jobType"])).toBeTruthy();

    // The leads list can be filtered to them.
    const c = await onboard();
    await offer(c.id, { scheduled_for: slot().toISOString() });
    await confirm(c.auth);
    const filtered = await request(adminApp)
      .get("/api/leads?serviceType=Inspection")
      .set(asDispatcher());
    expect(filtered.status).toBe(200);
    const rows = filtered.body.leads || filtered.body.items || [];
    expect(rows).toHaveLength(1);
    expect(rows[0].inquiry).toBe("Free Inspection");
  });

  test("the lead source is the app, as for every booking made there", async () => {
    const c = await onboard();
    await offer(c.id, { scheduled_for: slot().toISOString() });
    await confirm(c.auth);
    const lead = await Lead.findOne({ customer_id: c.customerId }).lean();
    expect(String(lead.source)).toBe(String(source._id));
    expect(lead.subSource).toBe("mobile");
    const record = await CustomerOnboarding.findOne({ customer_id: c.customerId }).lean();
    expect(record.inspection_status).toBe("confirmed");
  });
});

describe("offers waiting for the customer show in Service Requests", () => {
  const inbox = (query = "", auth = asDispatcher()) =>
    request(adminApp).get(`/api/service-requests${query}`).set(auth);

  test("an offer the customer has not confirmed is listed, then replaced by the booking", async () => {
    const c = await onboard();
    const time = slot();
    await offer(c.id, { scheduled_for: time.toISOString(), customer_vehicle_id: c.vehicleId, note: "Battery and tyres" });

    const res = await inbox();
    expect(res.status).toBe(200);
    expect(res.body.awaiting_customer).toBe(1);
    expect(res.body.requests).toHaveLength(1);
    const row = res.body.requests[0];
    expect(row).toMatchObject({
      kind: "free_inspection_offer",
      status: "awaiting_customer",
      service_type: "Free Inspection",
      timing: "scheduled",
      service_request_id: null,
      onboarding_id: c.id,
      customer_id: c.customerId,
      customer: { name: "Ahmed Mohamed", phone: expect.stringContaining("55512345") },
      vehicle: { make: "Toyota", model: "Land Cruiser" },
      note: "Battery and tyres",
      time_passed: false,
    });
    expect(new Date(row.scheduled_for).getTime()).toBe(time.getTime());
    // Still not a booking.
    expect(await ServiceRequest.countDocuments({})).toBe(0);

    // Its own filter; not under "pending" (bookings only) or "Now".
    expect((await inbox("?status=awaiting_customer")).body.requests).toHaveLength(1);
    expect((await inbox("?status=pending")).body.requests).toHaveLength(0);
    expect((await inbox("?timing=immediate")).body.requests).toHaveLength(0);
    // The page's search finds it by name, phone or service.
    expect((await inbox("?search=Ahmed")).body.requests).toHaveLength(1);
    expect((await inbox("?search=inspection")).body.requests).toHaveLength(1);
    expect((await inbox("?search=Nobody")).body.requests).toHaveLength(0);

    // Confirmed: the offer row gives way to the real booking with its lead.
    expect((await confirm(c.auth)).status).toBe(201);
    const after = await inbox();
    expect(after.body.awaiting_customer).toBe(0);
    expect(after.body.requests).toHaveLength(1);
    expect(after.body.requests[0]).toMatchObject({ status: "pending", service_type: "Free Inspection" });
    expect(after.body.requests[0].kind).toBeUndefined();
    expect(after.body.requests[0].lead_id).toBeTruthy();
  });

  test("a customer asking for another time shows as such, with the time they asked for", async () => {
    const c = await onboard();
    await offer(c.id, { scheduled_for: slot(2).toISOString() });
    const preferred = slot(3, 17);
    await app("post", "/request-time", c.auth).send({ preferred_for: preferred.toISOString(), note: "After work" });

    const row = (await inbox("?status=awaiting_customer")).body.requests[0];
    expect(row).toMatchObject({ status: "time_requested", requested_note: "After work" });
    expect(new Date(row.requested_for).getTime()).toBe(preferred.getTime());
  });

  test("dispatch can open a lead from the offer before the customer confirms, then convert it", async () => {
    const c = await onboard();
    await offer(c.id, { scheduled_for: slot().toISOString(), customer_vehicle_id: c.vehicleId });
    const row = (await inbox()).body.requests[0];
    expect(row.free_inspection_id).toBeTruthy();

    const opened = await request(adminApp)
      .post(`/api/service-requests/offers/${row.free_inspection_id}/open-lead`)
      .set(asDispatcher());
    expect(opened.status).toBe(200);
    const leadId = opened.body.lead?.lead_id || opened.body.lead?._id;
    expect(leadId).toBeTruthy();
    expect(opened.body.lead).toMatchObject({
      inquiry: "Free Inspection",
      serviceType: "Inspection",
      proposedPrice: 0,
      customer_id: c.customerId,
    });
    expect(opened.body.lead.service_request_id).toBeFalsy();

    const listed = (await inbox()).body.requests[0];
    expect(listed.lead_id).toBe(String(leadId));

    const again = await request(adminApp)
      .post(`/api/service-requests/offers/${row.free_inspection_id}/open-lead`)
      .set(asDispatcher());
    expect(again.status).toBe(200);
    expect(again.body.lead.lead_id || again.body.lead._id).toBe(String(leadId));

    const converted = await request(adminApp)
      .post(`/api/leads/${leadId}/convert`)
      .set(asDispatcher())
      .send({
        location: `${JOB_LAT}, ${JOB_LNG}`,
        dateTime: slot().toISOString(),
        jobType: "Inspection",
        price: 0,
        issue: "Free Inspection",
      });
    expect(converted.status).toBe(201);
    expect(converted.body.job?._id || converted.body.job?.job_id).toBeTruthy();
  });

  test("confirming after dispatch opened the offer reuses that lead", async () => {
    const c = await onboard();
    await offer(c.id, { scheduled_for: slot().toISOString(), customer_vehicle_id: c.vehicleId });
    const row = (await inbox()).body.requests[0];
    const opened = await request(adminApp)
      .post(`/api/service-requests/offers/${row.free_inspection_id}/open-lead`)
      .set(asDispatcher());
    const leadId = opened.body.lead.lead_id || opened.body.lead._id;

    expect((await confirm(c.auth)).status).toBe(201);
    expect(await Lead.countDocuments({})).toBe(1);
    const after = await inbox();
    expect(after.body.requests[0].lead_id).toBe(String(leadId));
    expect(after.body.requests[0].status).toBe("pending");
  });

  test("a withdrawn offer leaves the list", async () => {
    const c = await onboard();
    await offer(c.id, { scheduled_for: slot().toISOString() });
    expect((await inbox()).body.awaiting_customer).toBe(1);
    expect((await api("post", `/${c.id}/inspection/withdraw`).send({ reason: "Wrong day" })).status).toBe(200);
    expect((await inbox()).body.awaiting_customer).toBe(0);
  });

  test("offers come on the first page only, ahead of the bookings", async () => {
    const c = await onboard();
    await offer(c.id, { scheduled_for: slot().toISOString() });
    expect((await inbox("?page=2")).body.requests).toHaveLength(0);
    expect((await inbox("?page=1")).body.requests[0].kind).toBe("free_inspection_offer");
  });
});
