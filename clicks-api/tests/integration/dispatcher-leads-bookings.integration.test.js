/**
 * Dispatcher QA, 28 Nov 2026: app bookings, leads and free inspections.
 *
 *   1. a booking's service becomes a job type, and a convert that still
 *      fails says why (400), never a raw 500;
 *   2. the booking's address and note reach the lead and then the job;
 *   3. a booking the customer cancelled closes its lead and cannot be sent;
 *   4. every booking alert to staff carries its lead id ("Open lead");
 *   7. the same lead converted twice at once makes one job;
 *   8. free inspection: the offer's lead follows the customer's confirmation,
 *      a job made from it closes the offer, a re-offer refreshes it;
 *   9. lead search, the list cache, page order and the duplicate warning;
 *  10. Edit Lead: clearing the year, the preferred time with its zone.
 */
const request = require("supertest");
const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const { adminToken, customerToken, bearer } = require("../helpers/tokens");
const {
  seedAdmin,
  seedCustomer,
  seedCustomerVehicle,
  JOB_LAT,
  JOB_LNG,
} = require("../helpers/seed");
const {
  Customer,
  FreeInspection,
  Job,
  Lead,
  ServiceRequest,
  Source,
  VehicleMake,
  VehicleModel,
  VehicleType,
} = require("../../clicks-shared/models");
const { clearOpsSettingsCache } = require("../../clicks-shared/services/opsSettings");

const DISPATCHER_ID = "507f1f77bcf86cd799439023";
const DISPATCHER_2_ID = "507f1f77bcf86cd799439024";
const SPECIALIST_ID = "507f1f77bcf86cd799439021";

let techApp;
let adminApp;
let appSource;
let seq = 0;
let alerts = [];

const asDispatcher = (id = DISPATCHER_ID) => bearer(adminToken("Job Dispatcher", id));
const asSpecialist = () => bearer(adminToken("Mobile Support Specialist", SPECIALIST_ID));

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
  clearOpsSettingsCache();
  await seedAdmin();
  await seedAdmin({ _id: DISPATCHER_ID, role: "Job Dispatcher" });
  await seedAdmin({ _id: DISPATCHER_2_ID, role: "Job Dispatcher" });
  await seedAdmin({ _id: SPECIALIST_ID, role: "Mobile Support Specialist" });
  appSource = await Source.create({ mainSourceName: "App", isActive: true, subSources: [] });
  alerts = [];
  techApp.set("notifyAdminServiceRequest", (payload) => alerts.push(payload));
});

/** A slot inside dispatch hours, `days` days ahead at `hour`:00 Qatar time. */
function slot(days = 2, hour = 10) {
  const d = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  d.setUTCHours(hour - 3, 0, 0, 0);
  return d;
}

async function newCustomer() {
  seq += 1;
  const customer = await seedCustomer({
    phone_number: `+9745520${String(1000 + seq)}`,
    email: `dq-${seq}@test.local`,
    first_name: "Ahmed",
    last_name: "Al Mansouri",
  });
  return { customer, auth: bearer(customerToken(customer._id)) };
}

function book(auth, overrides = {}) {
  return request(techApp)
    .post("/api/service-requests")
    .set(auth)
    .send({
      service_type: "Oil Change",
      timing: "scheduled",
      scheduled_for: slot().toISOString(),
      latitude: JOB_LAT,
      longitude: JOB_LNG,
      skip_vehicle: true,
      ...overrides,
    });
}

function convert(leadId, body = {}, auth = asDispatcher()) {
  return request(adminApp)
    .post(`/api/leads/${leadId}/convert`)
    .set(auth)
    .send({ price: 150, ...body });
}

async function manualLead(overrides = {}) {
  return Lead.create({
    clientName: "Walk In",
    clientMobileNumber: "+97455599001",
    inquiry: "Needs help",
    location: `${JOB_LAT}, ${JOB_LNG}`,
    preferredDateTime: slot(),
    source: appSource._id,
    status: "new",
    ...overrides,
  });
}

describe("1. a booking's service becomes a job type", () => {
  test.each([
    ["Oil Change", "Oil Change"],
    ["Battery Change", "Battery Replacement"],
    ["Tyre Change", "Tire Change"],
    ["Car Wash - Full Polish", "Car Wash"],
    ["Car Tinting", "Car Tinting"],
    ["Breakdown Vehicle", "No Start"],
  ])("%s converts as %s, keeping the customer's words", async (service, jobType) => {
    const { auth } = await newCustomer();
    const res = await book(auth, { service_type: service });
    expect(res.status).toBe(201);

    const lead = await Lead.findOne({ service_request_id: res.body.service_request.id });
    expect(lead.serviceType).toBe(jobType);
    expect(lead.inquiry).toBe(service);

    const shown = await request(adminApp).get(`/api/leads/${lead._id}`).set(asDispatcher());
    expect(shown.body.lead.suggestedJobType).toBe(jobType);

    // Nothing typed: the lead's own type, place and time.
    const job = await convert(lead._id);
    expect(job.status).toBe(201);
    expect(job.body.job.jobType).toBe(jobType);
    expect(job.body.job.issue).toBe(service);
  });

  test("a lead from before the mapping still holds the raw name and converts", async () => {
    const lead = await manualLead({ serviceType: "Battery Change", inquiry: "Battery Change" });
    const shown = await request(adminApp).get(`/api/leads/${lead._id}`).set(asDispatcher());
    expect(shown.body.lead.suggestedJobType).toBe("Battery Replacement");

    const res = await convert(lead._id, { jobType: "Battery Change" });
    expect(res.status).toBe(201);
    expect(res.body.job.jobType).toBe("Battery Replacement");
  });

  test("a booking's service name typed on a lead is kept as its job type", async () => {
    const res = await request(adminApp)
      .post("/api/leads")
      .set(asDispatcher())
      .send({
        clientName: "From popup",
        clientMobileNumber: "55577002",
        inquiry: "Battery Change",
        serviceType: "Battery Change",
        source: String(appSource._id),
      });
    expect(res.status).toBe(201);
    expect(res.body.lead.serviceType).toBe("Battery Replacement");
    expect(res.body.lead.inquiry).toBe("Battery Change");

    const edited = await request(adminApp)
      .patch(`/api/leads/${res.body.lead.lead_id}`)
      .set(asDispatcher())
      .send({ serviceType: "Tyre Change" });
    expect(edited.body.lead.serviceType).toBe("Tire Change");
  });

  test("a type that is not a job type is refused with a reason, not a 500", async () => {
    const lead = await manualLead({ serviceType: "" });
    const none = await convert(lead._id);
    expect(none.status).toBe(400);
    expect(none.body.message).toMatch(/type of job/i);

    const wrong = await convert(lead._id, { jobType: "Free Car" });
    expect(wrong.status).toBe(400);
    expect(wrong.body.code).toBe("INVALID_JOB_TYPE");
    expect(wrong.body.message).toMatch(/"Free Car" is not a job type/);
  });

  test("a value the job cannot hold is a 400 with words, and the lead stays open", async () => {
    const lead = await manualLead({ serviceType: "Oil Change" });
    const res = await convert(lead._id, { assignedTechnician: "not-a-technician" });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/technician is not valid/i);
    const after = await Lead.findById(lead._id).lean();
    expect(after.status).toBe("new");
    expect(after.converting_at).toBeNull();
    expect(await Job.countDocuments({})).toBe(0);
  });

  test("the new job types are technician skills", () => {
    const { JOB_TYPES, TECHNICIAN_EXPERTISE } = require("../../clicks-shared/constants/jobTypes");
    for (const t of ["Oil Change", "Full Service", "Car Tinting"]) {
      expect(JOB_TYPES).toContain(t);
      expect(TECHNICIAN_EXPERTISE).toContain(t);
    }
  });
});

describe("2. the booking's address and note reach the job", () => {
  test("from the booking to the lead to the job, editable on convert", async () => {
    const { auth } = await newCustomer();
    const res = await book(auth, {
      address: "Tower 12, The Pearl",
      note: "Basement B2 slot 45 gate code 1234",
      location_source: "pin",
    });
    expect(res.status).toBe(201);
    const lead = await Lead.findOne({ service_request_id: res.body.service_request.id });
    expect(lead.location_label).toBe("Tower 12, The Pearl");
    expect(lead.customer_note).toBe("Basement B2 slot 45 gate code 1234");
    expect(lead.internalNotes).toBe("");

    const shown = await request(adminApp).get(`/api/leads/${lead._id}`).set(asDispatcher());
    expect(shown.body.lead).toMatchObject({
      location_label: "Tower 12, The Pearl",
      customer_note: "Basement B2 slot 45 gate code 1234",
    });

    const converted = await convert(lead._id);
    expect(converted.status).toBe(201);
    const job = await Job.findById(converted.body.job._id).lean();
    expect(job.location_label).toBe("Tower 12, The Pearl");
    expect(job.customer_note).toBe("Basement B2 slot 45 gate code 1234");
    expect(job.locationCoordinates.coordinates).toEqual([JOB_LNG, JOB_LAT]);
  });

  test("what the dispatcher changes on the convert form wins, and the lead keeps it", async () => {
    const lead = await manualLead({
      serviceType: "Towing",
      location_label: "Old text",
      customer_note: "Old note",
    });
    const res = await convert(lead._id, {
      location_label: "Al Sadd, behind Royal Plaza",
      customer_note: "Call on arrival",
    });
    expect(res.status).toBe(201);
    const job = await Job.findById(res.body.job._id).lean();
    expect(job.location_label).toBe("Al Sadd, behind Royal Plaza");
    expect(job.customer_note).toBe("Call on arrival");
    const after = await Lead.findById(lead._id).lean();
    expect(after.customer_note).toBe("Call on arrival");
  });

  test("Edit Lead saves the address and the note", async () => {
    const lead = await manualLead();
    const res = await request(adminApp)
      .patch(`/api/leads/${lead._id}`)
      .set(asDispatcher())
      .send({ location_label: "  Villa 3,   Al Waab ", customer_note: "Gate code 77" });
    expect(res.status).toBe(200);
    expect(res.body.lead).toMatchObject({ location_label: "Villa 3, Al Waab", customer_note: "Gate code 77" });
  });
});

describe("3. a booking the customer cancelled", () => {
  test("closes its lead, which can then not be sent to a technician", async () => {
    const { auth } = await newCustomer();
    const res = await book(auth, { service_type: "Car Tinting" });
    const id = res.body.service_request.id;

    const cancel = await request(techApp).post(`/api/service-requests/${id}/cancel`).set(auth).send({});
    expect(cancel.status).toBe(200);

    const lead = await Lead.findOne({ service_request_id: id }).lean();
    expect(lead.status).toBe("lost");
    expect(lead.lost_reason).toBe("Customer cancelled the booking");
    expect(lead.lost_at).toBeTruthy();

    const converted = await convert(lead._id);
    expect(converted.status).toBe(409);
    expect(converted.body.code).toBe("SERVICE_REQUEST_CLOSED");
    expect(converted.body.message).toMatch(/customer cancelled this booking/i);
    expect(await Job.countDocuments({})).toBe(0);
    expect((await Lead.findById(lead._id).lean()).converting_at).toBeNull();
  });

  test("a completed booking, or one that already has a job, is refused too", async () => {
    const { auth } = await newCustomer();
    const res = await book(auth);
    const id = res.body.service_request.id;
    const lead = await Lead.findOne({ service_request_id: id });

    await ServiceRequest.updateOne({ _id: id }, { $set: { status: "completed" } });
    expect((await convert(lead._id)).status).toBe(409);

    const otherJob = await Job.create({
      clientName: "x",
      clientMobileNumber: "+97455500000",
      issue: "x",
      location: `${JOB_LAT}, ${JOB_LNG}`,
      dateTime: new Date(),
      jobType: "Towing",
      source: appSource._id,
    });
    await ServiceRequest.updateOne(
      { _id: id },
      { $set: { status: "assigned", job_id: otherJob._id } }
    );
    const again = await convert(lead._id);
    expect(again.status).toBe(409);
    expect(again.body.code).toBe("SERVICE_REQUEST_HAS_JOB");
    expect(again.body.job_id).toBe(String(otherJob._id));
  });
});

describe("4. every booking alert carries its lead", () => {
  test("new booking, new time, and the unanswered re-alert", async () => {
    const { auth } = await newCustomer();
    const res = await book(auth);
    const id = res.body.service_request.id;
    const lead = await Lead.findOne({ service_request_id: id });

    expect(alerts).toHaveLength(1);
    expect(alerts[0].lead_id).toBe(String(lead._id));

    const moved = await request(techApp)
      .post(`/api/service-requests/${id}/reschedule`)
      .set(auth)
      .send({ scheduled_for: slot(3, 11).toISOString() });
    expect(moved.status).toBe(200);
    expect(alerts[1]).toMatchObject({ rescheduled: true, lead_id: String(lead._id) });

    // The booking sweeper builds its alert the same way (src/index.js).
    const {
      populateForResponse,
      mapServiceRequest,
    } = require("../../clicks-customer-tech-api/src/controllers/serviceRequestController");
    const swept = mapServiceRequest(await populateForResponse(id));
    expect(swept.lead_id).toBe(String(lead._id));
  });
});

describe("7. the same lead converted twice at once", () => {
  test("makes one job; the other dispatcher is told", async () => {
    const lead = await manualLead({ serviceType: "Towing" });
    const results = await Promise.all([
      convert(lead._id, {}, asDispatcher(DISPATCHER_ID)),
      convert(lead._id, {}, asDispatcher(DISPATCHER_2_ID)),
    ]);
    const statuses = results.map((r) => r.status).sort();
    expect(statuses[0]).toBe(201);
    expect([400, 409]).toContain(statuses[1]);
    expect(await Job.countDocuments({})).toBe(1);
    const after = await Lead.findById(lead._id).lean();
    expect(after.status).toBe("converted");
    expect(after.converting_at).toBeNull();
  });

  test("a lead another dispatcher is converting is refused; a stale claim is not", async () => {
    const lead = await manualLead({ serviceType: "Towing" });
    await Lead.updateOne({ _id: lead._id }, { $set: { converting_at: new Date() } });
    const busy = await convert(lead._id);
    expect(busy.status).toBe(409);
    expect(busy.body.code).toBe("LEAD_CONVERTING");

    await Lead.updateOne(
      { _id: lead._id },
      { $set: { converting_at: new Date(Date.now() - 10 * 60 * 1000) } }
    );
    expect((await convert(lead._id)).status).toBe(201);
  });

  test("a convert that fails gives the lead back", async () => {
    const lead = await manualLead({ serviceType: "Towing" });
    const bad = await convert(lead._id, { location: "+97455555555" });
    expect(bad.status).toBeGreaterThanOrEqual(400);
    expect(bad.status).toBeLessThan(500);
    expect((await Lead.findById(lead._id).lean()).converting_at).toBeNull();
    expect((await convert(lead._id)).status).toBe(201);
  });
});

describe("8. free inspection", () => {
  let make;
  let model;

  beforeEach(async () => {
    make = await VehicleMake.create({ makeName: "Toyota", isActive: true });
    model = await VehicleModel.create({ makeId: make._id, modelName: "Land Cruiser", isActive: true });
    await VehicleType.create({ typeName: "SUV", isActive: true });
  });

  const api = (method, path, auth = asSpecialist()) =>
    request(adminApp)[method](`/api/onboarding${path}`).set(auth);
  const appCall = (method, path, auth) =>
    request(techApp)[method](`/api/free-inspection${path}`).set(auth);

  async function onboard(phone = "55512399") {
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

  const offer = (c, body) => api("post", `/${c.id}/inspection`).send(body);

  async function openOfferLead(c) {
    const doc = await FreeInspection.findOne({ customer_id: c.customerId }).lean();
    const res = await request(adminApp)
      .post(`/api/service-requests/offers/${doc._id}/open-lead`)
      .set(asDispatcher());
    expect(res.status).toBe(200);
    return res.body.lead;
  }

  test("(a) the customer's confirmation brings the offer's lead up to date", async () => {
    const c = await onboard();
    await offer(c, { scheduled_for: slot().toISOString(), customer_vehicle_id: c.vehicleId });
    const opened = await openOfferLead(c);
    expect(opened.location).toBe("");
    expect(opened.internalNotes).toMatch(/has not confirmed in the app yet/);
    await Lead.updateOne({ _id: opened.lead_id }, { $set: { internalNotes: `${opened.internalNotes} | Called, prefers mornings` } });

    // The customer picks their other car and says where.
    const customer = await Customer.findById(c.customerId);
    const other = await seedCustomerVehicle(customer, { plate_number: "OTHER1" });
    const res = await appCall("post", "/confirm", c.auth).send({
      latitude: JOB_LAT,
      longitude: JOB_LNG,
      address: "Tower 12, The Pearl",
      location_source: "pin",
      customer_vehicle_id: String(other._id),
    });
    expect(res.status).toBe(201);
    expect(alerts[0].lead_id).toBe(opened.lead_id);

    expect(await Lead.countDocuments({})).toBe(1);
    const lead = await Lead.findById(opened.lead_id).lean();
    expect(lead.location).toBe(`${JOB_LAT}, ${JOB_LNG}`);
    expect(lead.location_label).toBe("Tower 12, The Pearl");
    expect(String(lead.customer_vehicle_id)).toBe(String(other._id));
    expect(lead.licensePlate).toBe("OTHER1");
    expect(String(lead.service_request_id)).toBe(res.body.service_request.id);
    expect(lead.internalNotes).not.toMatch(/has not confirmed/);
    expect(lead.internalNotes).toMatch(/^FREE INSPECTION for a customer brought into the app/);
    expect(lead.internalNotes).toMatch(/Called, prefers mornings/);
  });

  test("(b) a job made from the offer's lead closes the offer", async () => {
    const c = await onboard("55512398");
    const time = slot();
    await offer(c, { scheduled_for: time.toISOString(), customer_vehicle_id: c.vehicleId });
    const opened = await openOfferLead(c);

    const converted = await convert(opened.lead_id, {
      location: `${JOB_LAT}, ${JOB_LNG}`,
      dateTime: time.toISOString(),
      price: 0,
    });
    expect(converted.status).toBe(201);
    expect(converted.body.job.jobType).toBe("Inspection");

    const doc = await FreeInspection.findOne({ customer_id: c.customerId }).lean();
    expect(doc.status).toBe("confirmed");
    expect(String(doc.job_id)).toBe(String(converted.body.job._id));

    // The app no longer offers it, and confirming cannot make a booking.
    expect((await appCall("get", "/", c.auth)).body.free_inspection).toBeNull();
    const late = await appCall("post", "/confirm", c.auth).send({ latitude: JOB_LAT, longitude: JOB_LNG });
    expect(late.status).toBe(409);
    expect(late.body.code).toBe("INSPECTION_ALREADY_BOOKED");
    expect(await ServiceRequest.countDocuments({})).toBe(0);

    const inbox = await request(adminApp).get("/api/service-requests").set(asDispatcher());
    expect(inbox.body.awaiting_customer).toBe(0);

    const page = await api("get", `/${c.id}`);
    expect(page.body.inspection).toMatchObject({ status: "confirmed", can_offer: false });
    expect(page.body.inspection.booking).toMatchObject({
      stage: "job_created",
      by_dispatch: true,
      lead_status: "converted",
    });

    // The job is cancelled: the inspection was not used.
    await Job.updateOne({ _id: converted.body.job._id }, { $set: { job_status: "cancelled", cancelled_at: new Date() } });
    const after = await api("get", `/${c.id}`);
    expect(after.body.inspection).toMatchObject({ status: "cancelled", can_offer: true });
  });

  test("(b) a finished job uses the inspection", async () => {
    const c = await onboard("55512397");
    await offer(c, { scheduled_for: slot().toISOString() });
    const opened = await openOfferLead(c);
    const converted = await convert(opened.lead_id, {
      location: `${JOB_LAT}, ${JOB_LNG}`,
      dateTime: slot().toISOString(),
      price: 0,
    });
    await Job.updateOne({ _id: converted.body.job._id }, { $set: { job_status: "completed", completed_at: new Date() } });
    const page = await api("get", `/${c.id}`);
    expect(page.body.inspection.status).toBe("completed");
  });

  test("(c) a new time refreshes the open lead; after a withdraw a fresh lead is made", async () => {
    const c = await onboard("55512396");
    await offer(c, { scheduled_for: slot(2, 10).toISOString() });
    const first = await openOfferLead(c);

    const later = slot(3, 15);
    expect((await offer(c, { scheduled_for: later.toISOString(), customer_vehicle_id: c.vehicleId })).status).toBeLessThan(300);
    const refreshed = await Lead.findById(first.lead_id).lean();
    expect(new Date(refreshed.preferredDateTime).getTime()).toBe(later.getTime());
    expect(String(refreshed.customer_vehicle_id)).toBe(c.vehicleId);
    expect(String((await FreeInspection.findOne({ customer_id: c.customerId })).lead_id)).toBe(first.lead_id);
    const again = await openOfferLead(c);
    expect(again.lead_id).toBe(first.lead_id);

    // Withdrawn: the lead closes, and cannot send anyone by mistake.
    expect((await api("post", `/${c.id}/inspection/withdraw`).send({ reason: "Travelling" })).status).toBe(200);
    const closed = await Lead.findById(first.lead_id).lean();
    expect(closed.status).toBe("lost");
    expect(closed.lost_reason).toMatch(/withdrawn/i);

    // Offered again: "Open lead" gives a new lead with the new time.
    const third = slot(4, 9);
    expect((await offer(c, { scheduled_for: third.toISOString() })).status).toBeLessThan(300);
    const fresh = await openOfferLead(c);
    expect(fresh.lead_id).not.toBe(first.lead_id);
    expect(fresh.status).toBe("new");
    expect(new Date(fresh.preferredDateTime).getTime()).toBe(third.getTime());
    expect((await Lead.findById(first.lead_id).lean()).free_inspection_id).toBeUndefined();
  });
});

describe("9. the Leads list", () => {
  const list = (query = "") =>
    request(adminApp).get(`/api/leads${query}`).set(asDispatcher());

  test("search: phone with +974 and spaces, surname, inquiry, lead number", async () => {
    const lead = await manualLead({
      clientName: "Ahmed Al Mansouri",
      clientMobileNumber: "+97455512345",
      inquiry: "Car won't start near City Center",
    });
    await manualLead({ clientName: "Other Person", clientMobileNumber: "+97466612345", inquiry: "Towing" });

    for (const term of ["+974 5551", "00974 5551 2345", "5551", "Mansouri", "ahmed", "city center", `#${String(lead._id).slice(-8).toUpperCase()}`]) {
      const res = await list(`?search=${encodeURIComponent(term)}`);
      expect(res.status).toBe(200);
      expect(res.body.leads.map((l) => l.lead_id)).toEqual([String(lead._id)]);
    }
    expect((await list("?search=(car")).status).toBe(200);
  });

  test("the job list finds a job by the number it shows (#last 6) and by +974", async () => {
    const job = await Job.create({
      clientName: "Numbered Job",
      clientMobileNumber: "+97455512345",
      issue: "x",
      location: `${JOB_LAT}, ${JOB_LNG}`,
      locationCoordinates: { type: "Point", coordinates: [JOB_LNG, JOB_LAT] },
      dateTime: new Date(),
      jobType: "Towing",
      source: appSource._id,
    });
    await Job.create({
      clientName: "Other Job",
      clientMobileNumber: "+97466612345",
      issue: "y",
      location: `${JOB_LAT}, ${JOB_LNG}`,
      locationCoordinates: { type: "Point", coordinates: [JOB_LNG, JOB_LAT] },
      dateTime: new Date(),
      jobType: "Towing",
      source: appSource._id,
    });
    const shown = `#${String(job._id).slice(-6)}`;
    for (const term of [shown, shown.toUpperCase(), "+974 5551"]) {
      const res = await request(adminApp)
        .get(`/api/jobs?search=${encodeURIComponent(term)}`)
        .set(asDispatcher());
      expect(res.status).toBe(200);
      const rows = res.body.jobs || res.body.data || [];
      expect(rows.map((j) => String(j._id || j.job_id))).toEqual([String(job._id)]);
    }
  });

  test("a new, converted or lost lead shows at once, not after the cache", async () => {
    const first = await list();
    expect(first.body.leads).toHaveLength(0);

    const created = await request(adminApp)
      .post("/api/leads")
      .set(asDispatcher())
      .send({
        clientName: "New Caller",
        clientMobileNumber: "55577001",
        inquiry: "Jump start",
        source: String(appSource._id),
      });
    expect(created.status).toBe(201);
    const second = await list();
    expect(second.body.leads.map((l) => l.clientName)).toEqual(["New Caller"]);
    expect(second.body.pagination.total).toBe(1);

    // A booking from the app (the customer API writes that lead).
    const { auth } = await newCustomer();
    await book(auth);
    expect((await list()).body.leads).toHaveLength(2);

    await request(adminApp)
      .post(`/api/leads/${created.body.lead.lead_id}/lost`)
      .set(asDispatcher())
      .send({ lost_reason: "No answer" });
    const third = await list("?status=open");
    expect(third.body.leads.map((l) => l.clientName)).not.toContain("New Caller");
  });

  test("leads made in the same instant keep one order across pages", async () => {
    const at = new Date("2026-11-20T08:00:00Z");
    const docs = await Lead.insertMany(
      Array.from({ length: 5 }, (_, i) => ({
        clientName: `Same ${i}`,
        clientMobileNumber: `+9745550000${i}`,
        inquiry: "x",
        source: appSource._id,
        createdAt: at,
        updatedAt: at,
      }))
    );
    const seen = [];
    for (const page of [1, 2, 3]) {
      const res = await list(`?page=${page}&limit=2`);
      seen.push(...res.body.leads.map((l) => l.lead_id));
    }
    expect(new Set(seen).size).toBe(5);
    expect(seen).toEqual(docs.map((d) => String(d._id)).sort().reverse());
  });

  test("the same caller logged twice: a warning with the open lead, not a refusal", async () => {
    const first = await manualLead({ clientMobileNumber: "+97455512345", clientName: "Caller" });
    const res = await request(adminApp)
      .post("/api/leads")
      .set(asDispatcher())
      .send({
        clientName: "Caller again",
        clientMobileNumber: "+974 5551 2345",
        inquiry: "Same car again",
        source: String(appSource._id),
      });
    expect(res.status).toBe(201);
    expect(res.body.possible_duplicate).toMatchObject({ lead_id: String(first._id), clientName: "Caller" });

    const fresh = await request(adminApp)
      .post("/api/leads")
      .set(asDispatcher())
      .send({ clientName: "Someone", clientMobileNumber: "66677788", inquiry: "x", source: String(appSource._id) });
    expect(fresh.body.possible_duplicate).toBeNull();
  });
});

describe("10. Edit Lead", () => {
  test("only what is sent changes; a foreign number is kept as typed", async () => {
    const lead = await manualLead({ clientMobileNumber: "+447700900123", vehicleYear: 2019 });
    const res = await request(adminApp)
      .patch(`/api/leads/${lead._id}`)
      .set(asDispatcher())
      .send({ internalNotes: "Called back" });
    expect(res.status).toBe(200);
    expect(res.body.lead.clientMobileNumber).toBe("+447700900123");
    expect(res.body.lead.vehicleYear).toBe(2019);

    const egypt = await request(adminApp)
      .patch(`/api/leads/${lead._id}`)
      .set(asDispatcher())
      .send({ clientMobileNumber: "+201012345678" });
    expect(egypt.body.lead.clientMobileNumber).toBe("+201012345678");
  });

  test("the vehicle year can be cleared; a bad year is refused", async () => {
    const lead = await manualLead({ vehicleYear: 2019 });
    const cleared = await request(adminApp)
      .patch(`/api/leads/${lead._id}`)
      .set(asDispatcher())
      .send({ vehicleYear: null });
    expect(cleared.status).toBe(200);
    expect(cleared.body.lead.vehicleYear).toBeNull();

    const bad = await request(adminApp)
      .patch(`/api/leads/${lead._id}`)
      .set(asDispatcher())
      .send({ vehicleYear: "soon" });
    expect(bad.status).toBe(400);
  });

  test("the preferred time sent with the Qatar zone is stored as that instant", async () => {
    const lead = await manualLead();
    const res = await request(adminApp)
      .patch(`/api/leads/${lead._id}`)
      .set(asDispatcher())
      .send({ preferredDateTime: "2026-12-01T10:00:00+03:00", timing: "scheduled" });
    expect(res.status).toBe(200);
    expect(new Date(res.body.lead.preferredDateTime).toISOString()).toBe("2026-12-01T07:00:00.000Z");

    const cleared = await request(adminApp)
      .patch(`/api/leads/${lead._id}`)
      .set(asDispatcher())
      .send({ preferredDateTime: "" });
    expect(cleared.body.lead.preferredDateTime).toBeNull();
  });
});
