/**
 * Booking a service from the app, beyond "service + time":
 *   - only services on the list, switched on, and "now" only where allowed;
 *   - a chosen place, a note and photos travel with the booking to staff;
 *   - a limit per time slot, and the times that are full;
 *   - the customer can move a booking; staff can decline one and say why;
 *   - a reminder before a scheduled booking, and a second alert to staff
 *     when a booking has waited too long.
 */
const request = require("supertest");
const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const { seedCustomer, seedAdmin, JOB_LAT, JOB_LNG } = require("../helpers/seed");
const { adminToken, customerToken, bearer } = require("../helpers/tokens");
const {
  ServiceRequest,
  Lead,
  Notification,
  Source,
} = require("../../clicks-shared/models");
const { clearOpsSettingsCache } = require("../../clicks-shared/services/opsSettings");
const {
  runServiceBookingSweep,
} = require("../../clicks-shared/services/serviceBookingSweeper");

let techApp;
let adminApp;
let seq = 0;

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
  await Source.create({ mainSourceName: "App", isActive: true, subSources: [] });
});

const admin = () => bearer(adminToken("Super Admin"));

async function newCustomer() {
  seq += 1;
  const customer = await seedCustomer({
    phone_number: `+9745510${String(1000 + seq)}`,
    email: `booking-${seq}@test.local`,
  });
  return { customer, auth: bearer(customerToken(customer._id)) };
}

/** A slot inside dispatch hours, `days` days ahead at `hour`:00 Qatar time. */
function slot(days = 2, hour = 10) {
  const d = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  d.setUTCHours(hour - 3, 0, 0, 0);
  return d;
}

function qatarDay(date) {
  return new Date(date.getTime() + 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function scheduled(overrides = {}) {
  return {
    service_type: "Battery Change",
    timing: "scheduled",
    scheduled_for: slot().toISOString(),
    latitude: JOB_LAT,
    longitude: JOB_LNG,
    skip_vehicle: true,
    ...overrides,
  };
}

const book = (auth, body) => request(techApp).post("/api/service-requests").set(auth).send(body);

async function setBooking(value) {
  const res = await request(adminApp)
    .put("/api/ops-settings")
    .set(admin())
    .send({ service_booking: value });
  clearOpsSettingsCache();
  return res;
}

describe("which services can be booked", () => {
  test("a name that is not on the list is refused; case and spaces are forgiven", async () => {
    const { auth } = await newCustomer();
    const unknown = await book(auth, scheduled({ service_type: "Free Car" }));
    expect(unknown.status).toBe(400);
    expect(unknown.body.code).toBe("SERVICE_NOT_AVAILABLE");

    const ok = await book(auth, scheduled({ service_type: "  battery change " }));
    expect(ok.status).toBe(201);
    expect(ok.body.service_request.service_type).toBe("Battery Change");
  });

  test('a service that needs a booked time cannot be asked for "now"', async () => {
    const { auth } = await newCustomer();
    const now = await book(auth, scheduled({ service_type: "Car Tinting", timing: "immediate" }));
    expect(now.status).toBe(400);
    expect(now.body.code).toBe("SERVICE_SCHEDULE_ONLY");

    const later = await book(auth, scheduled({ service_type: "Car Tinting" }));
    expect(later.status).toBe(201);
  });

  test("an admin can switch a service off, and the app is told", async () => {
    const { auth } = await newCustomer();
    const saved = await setBooking({
      services: [{ type: "Oil Change", enabled: false }],
    });
    expect(saved.status).toBe(200);

    const res = await book(auth, scheduled({ service_type: "Oil Change" }));
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("SERVICE_NOT_AVAILABLE");

    const config = await request(techApp).get("/api/config/public");
    const services = config.body.service_booking.services;
    expect(services).toHaveLength(11);
    expect(services.find((s) => s.type === "Punctured Tyre Repair")).toMatchObject({
      enabled: true,
      allow_now: true,
    });
    expect(services.find((s) => s.type === "Oil Change").enabled).toBe(false);
    expect(services.find((s) => s.type === "Battery Change").enabled).toBe(true);
  });

  test("settings are checked before they are saved", async () => {
    const bad = await setBooking({ services: [{ type: "Free Car", enabled: true }] });
    expect(bad.status).toBe(400);
    expect(bad.body.code).toBe("INVALID_SERVICE_BOOKING");

    const tooMany = await setBooking({ slot_capacity: 500 });
    expect(tooMany.status).toBe(400);
  });
});

describe("where, and what the customer told us", () => {
  test("the address and note reach the booking, the lead and the admin list", async () => {
    const { auth } = await newCustomer();
    const res = await book(
      auth,
      scheduled({
        address: "Villa 12, Street 840, Al Waab",
        note: "Call at the gate.   Tire size 265/65 R17",
        location_source: "pin",
      })
    );
    expect(res.status).toBe(201);
    const sr = res.body.service_request;
    expect(sr.location.address).toBe("Villa 12, Street 840, Al Waab");
    expect(sr.location.source).toBe("pin");
    expect(sr.note).toBe("Call at the gate. Tire size 265/65 R17");

    // Their own fields on the lead (copied to the job on convert), no longer
    // only lines in the internal notes (dispatcher QA, 28 Nov).
    const lead = await Lead.findOne({ service_request_id: sr.id });
    expect(lead.location_label).toBe("Villa 12, Street 840, Al Waab");
    expect(lead.customer_note).toBe("Call at the gate. Tire size 265/65 R17");

    const list = await request(adminApp).get("/api/service-requests").set(admin());
    expect(list.status).toBe(200);
    const row = list.body.requests[0];
    expect(row.location.address).toBe("Villa 12, Street 840, Al Waab");
    expect(row.location.map_url).toContain(`${JOB_LAT},${JOB_LNG}`);
    expect(row.note).toContain("Tire size");
  });

  test("photos are off until BOOKING_PHOTOS_ENABLED is set, and the app is told", async () => {
    const before = process.env.BOOKING_PHOTOS_ENABLED;
    delete process.env.BOOKING_PHOTOS_ENABLED;
    try {
      const { auth } = await newCustomer();
      const res = await book(auth, scheduled());
      const id = res.body.service_request.id;
      const png = Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
        "base64"
      );
      const refused = await request(techApp)
        .post(`/api/service-requests/${id}/photos`)
        .set(auth)
        .attach("photo", png, { filename: "tire.png", contentType: "image/png" });
      expect(refused.status).toBe(403);
      expect(refused.body.code).toBe("PHOTOS_DISABLED");

      const off = await request(techApp).get("/api/config/public");
      expect(off.body.service_booking.photos).toBe(false);

      process.env.BOOKING_PHOTOS_ENABLED = "true";
      const on = await request(techApp).get("/api/config/public");
      expect(on.body.service_booking.photos).toBe(true);

      const one = await request(adminApp).get(`/api/service-requests/${id}`).set(admin());
      expect(one.body.request.photos).toHaveLength(0);
    } finally {
      if (before === undefined) delete process.env.BOOKING_PHOTOS_ENABLED;
      else process.env.BOOKING_PHOTOS_ENABLED = before;
    }
  });

  test("photos: up to four, only by the customer who booked", async () => {
    process.env.BOOKING_PHOTOS_ENABLED = "true";
    const { auth } = await newCustomer();
    const other = await newCustomer();
    const res = await book(auth, scheduled());
    const id = res.body.service_request.id;
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
      "base64"
    );
    const upload = (who) =>
      request(techApp)
        .post(`/api/service-requests/${id}/photos`)
        .set(who)
        .attach("photo", png, { filename: "tire.png", contentType: "image/png" });

    expect((await upload(other.auth)).status).toBe(403);
    for (let i = 1; i <= 4; i += 1) {
      const ok = await upload(auth);
      expect(ok.status).toBe(201);
      expect(ok.body.photos).toHaveLength(i);
    }
    const fifth = await upload(auth);
    expect(fifth.status).toBe(400);
    expect(fifth.body.code).toBe("PHOTO_LIMIT");

    const list = await request(adminApp).get("/api/service-requests").set(admin());
    expect(list.body.requests[0].photo_count).toBe(4);
    expect(list.body.requests[0].photos).toBeUndefined();
    const one = await request(adminApp).get(`/api/service-requests/${id}`).set(admin());
    expect(one.body.request.photos).toHaveLength(4);
    delete process.env.BOOKING_PHOTOS_ENABLED;
  });
});

describe("a limit per time slot", () => {
  test("a full time is refused and listed; cancelling frees it", async () => {
    await setBooking({ slot_capacity: 1 });
    const first = await newCustomer();
    const second = await newCustomer();
    const when = slot(3, 11);

    const a = await book(first.auth, scheduled({ scheduled_for: when.toISOString() }));
    expect(a.status).toBe(201);
    const b = await book(second.auth, scheduled({ scheduled_for: when.toISOString() }));
    expect(b.status).toBe(409);
    expect(b.body.code).toBe("SLOT_FULL");

    const slots = await request(techApp)
      .get(`/api/service-requests/slots?date=${qatarDay(when)}`)
      .set(second.auth);
    expect(slots.body.capacity).toBe(1);
    expect(slots.body.full).toEqual([when.toISOString()]);

    await request(techApp)
      .post(`/api/service-requests/${a.body.service_request.id}/cancel`)
      .set(first.auth)
      .send({});
    const again = await book(second.auth, scheduled({ scheduled_for: when.toISOString() }));
    expect(again.status).toBe(201);
  });

  test("with no limit set, nothing is ever full", async () => {
    const first = await newCustomer();
    const second = await newCustomer();
    const when = slot(3, 12).toISOString();
    expect((await book(first.auth, scheduled({ scheduled_for: when }))).status).toBe(201);
    expect((await book(second.auth, scheduled({ scheduled_for: when }))).status).toBe(201);
    const slots = await request(techApp)
      .get(`/api/service-requests/slots?date=${qatarDay(new Date(when))}`)
      .set(second.auth);
    expect(slots.body.full).toEqual([]);
  });
});

describe("changing the time", () => {
  test("the customer moves a booking; the lead follows and the reminder resets", async () => {
    const { auth } = await newCustomer();
    const res = await book(auth, scheduled());
    const id = res.body.service_request.id;
    await ServiceRequest.updateOne({ _id: id }, { $set: { reminder_sent_at: new Date() } });

    const when = slot(4, 15);
    const moved = await request(techApp)
      .post(`/api/service-requests/${id}/reschedule`)
      .set(auth)
      .send({ scheduled_for: when.toISOString() });
    expect(moved.status).toBe(200);
    expect(new Date(moved.body.service_request.scheduled_for).getTime()).toBe(when.getTime());

    const sr = await ServiceRequest.findById(id);
    expect(sr.reminder_sent_at).toBeNull();
    expect(sr.rescheduled_at).toBeTruthy();
    const lead = await Lead.findOne({ service_request_id: id });
    expect(new Date(lead.preferredDateTime).getTime()).toBe(when.getTime());
  });

  test("not someone else's booking, not into a full time, not once a job exists", async () => {
    await setBooking({ slot_capacity: 1 });
    const mine = await newCustomer();
    const other = await newCustomer();
    const taken = slot(5, 9);
    await book(other.auth, scheduled({ scheduled_for: taken.toISOString() }));
    const res = await book(mine.auth, scheduled());
    const id = res.body.service_request.id;
    const move = (who, when) =>
      request(techApp)
        .post(`/api/service-requests/${id}/reschedule`)
        .set(who)
        .send({ scheduled_for: when.toISOString() });

    expect((await move(other.auth, slot(6, 9))).status).toBe(403);

    const full = await move(mine.auth, taken);
    expect(full.status).toBe(409);
    expect(full.body.code).toBe("SLOT_FULL");

    const outside = await move(mine.auth, slot(6, 2));
    expect(outside.status).toBe(400);
    expect(outside.body.code).toBe("DISPATCH_WINDOW");

    await ServiceRequest.updateOne(
      { _id: id },
      { $set: { status: "assigned", job_id: "507f1f77bcf86cd799439099" } }
    );
    const late = await move(mine.auth, slot(6, 9));
    expect(late.status).toBe(409);
    expect(late.body.code).toBe("SERVICE_REQUEST_HAS_JOB");
  });
});

describe("staff decline a booking", () => {
  test("the booking closes, the lead is lost, and the customer is told why", async () => {
    const { customer, auth } = await newCustomer();
    const res = await book(auth, scheduled());
    const id = res.body.service_request.id;

    const declined = await request(adminApp)
      .post(`/api/service-requests/${id}/decline`)
      .set(admin())
      .send({ reason: "No technician in your area that day" });
    expect(declined.status).toBe(200);

    const sr = await ServiceRequest.findById(id);
    expect(sr.status).toBe("cancelled");
    expect(sr.cancel_reason).toContain("No technician in your area");
    expect(sr.declined_by).toBeTruthy();
    const lead = await Lead.findOne({ service_request_id: id });
    expect(lead.status).toBe("lost");

    const inbox = await Notification.findOne({
      customer_id: customer._id,
      type: "booking_declined",
    });
    expect(inbox).toBeTruthy();
    expect(inbox.body).toContain("No technician in your area that day");

    const active = await request(techApp).get("/api/service-requests/active").set(auth);
    expect(active.body.has_active_service_request).toBe(false);

    // A second click does not close or notify twice.
    const twice = await request(adminApp)
      .post(`/api/service-requests/${id}/decline`)
      .set(admin())
      .send({});
    expect(twice.status).toBe(400);
    expect(
      await Notification.countDocuments({ customer_id: customer._id, type: "booking_declined" })
    ).toBe(1);
  });

  test("a booking that already has a job is not declined", async () => {
    const { auth } = await newCustomer();
    const res = await book(auth, scheduled());
    const id = res.body.service_request.id;
    await ServiceRequest.updateOne(
      { _id: id },
      { $set: { status: "assigned", job_id: "507f1f77bcf86cd799439099" } }
    );
    const declined = await request(adminApp)
      .post(`/api/service-requests/${id}/decline`)
      .set(admin())
      .send({ reason: "x" });
    expect(declined.status).toBe(409);
    expect(declined.body.code).toBe("SERVICE_REQUEST_HAS_JOB");
  });
});

describe("reminders and unanswered alerts", () => {
  /** Put a booking's "booked at" in the past without touching anything else. */
  const backdate = (id, minutes) =>
    ServiceRequest.collection.updateOne(
      { _id: id },
      { $set: { createdAt: new Date(Date.now() - minutes * 60 * 1000) } }
    );

  test("one reminder before a scheduled booking, and never twice", async () => {
    const { customer, auth } = await newCustomer();
    const res = await book(auth, scheduled());
    const sr = await ServiceRequest.findById(res.body.service_request.id);
    // 40 minutes before the booked time, booked two days earlier.
    const now = new Date(sr.scheduled_for.getTime() - 40 * 60 * 1000);

    const first = await runServiceBookingSweep({ now });
    expect(first.reminded).toBe(1);
    const second = await runServiceBookingSweep({ now });
    expect(second.reminded).toBe(0);

    const rows = await Notification.find({ customer_id: customer._id, type: "booking_reminder" });
    expect(rows).toHaveLength(1);
    expect(rows[0].body).toContain("Battery Change");
  });

  test("no reminder for a booking made inside the reminder window", async () => {
    const { customer, auth } = await newCustomer();
    const res = await book(auth, scheduled());
    const sr = await ServiceRequest.findById(res.body.service_request.id);
    // Booked 50 minutes before its time: a reminder would say nothing new.
    await backdate(sr._id, 0);
    await ServiceRequest.collection.updateOne(
      { _id: sr._id },
      { $set: { createdAt: new Date(sr.scheduled_for.getTime() - 50 * 60 * 1000) } }
    );
    const now = new Date(sr.scheduled_for.getTime() - 40 * 60 * 1000);
    const out = await runServiceBookingSweep({ now });
    expect(out.reminded).toBe(0);
    expect(
      await Notification.countDocuments({ customer_id: customer._id, type: "booking_reminder" })
    ).toBe(0);
  });

  test("staff are alerted once when a booking has waited too long", async () => {
    const { auth } = await newCustomer();
    const res = await book(auth, scheduled());
    const id = res.body.service_request.id;
    const alerts = [];
    const alertAdmins = async (sr, minutes) => alerts.push([String(sr._id), minutes]);

    await runServiceBookingSweep({ alertAdmins });
    expect(alerts).toHaveLength(0); // just booked

    await backdate((await ServiceRequest.findById(id))._id, 14);
    await runServiceBookingSweep({ alertAdmins });
    await runServiceBookingSweep({ alertAdmins });
    expect(alerts).toEqual([[id, 14]]);

    const list = await request(adminApp).get("/api/service-requests").set(admin());
    expect(list.body.requests[0].unanswered).toBe(true);
    expect(list.body.requests[0].waiting_minutes).toBeGreaterThanOrEqual(14);
  });

  test("both can be switched off in settings", async () => {
    await setBooking({ unanswered_minutes: 0, reminder_minutes: 0 });
    const { auth } = await newCustomer();
    const res = await book(auth, scheduled());
    const sr = await ServiceRequest.findById(res.body.service_request.id);
    await backdate(sr._id, 60);
    const alerts = [];
    const out = await runServiceBookingSweep({
      now: new Date(sr.scheduled_for.getTime() - 40 * 60 * 1000),
      alertAdmins: async () => alerts.push(1),
    });
    expect(out.reminded).toBe(0);
    expect(alerts).toHaveLength(0);
  });
});
