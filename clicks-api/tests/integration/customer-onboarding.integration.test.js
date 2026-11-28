const request = require("supertest");
const bcrypt = require("../../clicks-admin-api/node_modules/bcryptjs");
const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const { adminToken, bearer } = require("../helpers/tokens");
const { seedAdmin, seedCustomer, seedOtpRecord, seedSource } = require("../helpers/seed");
const {
  Customer,
  CustomerVehicle,
  CustomerOnboarding,
  OTPVerification,
  VehicleMake,
  VehicleModel,
  VehicleType,
  AdminAuditLog,
} = require("../../clicks-shared/models");
const Job = require("../../clicks-shared/models/Job");
const Admin = require("../../clicks-shared/models/Admin");
const { isPlaceholderEmail } = require("../../clicks-shared/utils/staffAccount");

/**
 * Mobile Support Specialist: creating app accounts for existing customers,
 * following them up, and the customer taking the account over in the app.
 */

const SPECIALIST_ID = "507f1f77bcf86cd799439021";
const SPECIALIST_2_ID = "507f1f77bcf86cd799439022";
const DISPATCHER_ID = "507f1f77bcf86cd799439023";
const ROLE = "Mobile Support Specialist";

let adminApp;
let techApp;
let make;
let model;
let otherMake;
let otherModel;

const asSpecialist = () => bearer(adminToken(ROLE, SPECIALIST_ID));
const asAdmin = () => bearer(adminToken("Super Admin"));
const asDispatcher = () => bearer(adminToken("Job Dispatcher", DISPATCHER_ID));

function api(method, path, auth = asSpecialist()) {
  return request(adminApp)[method](`/api/onboarding${path}`).set(auth);
}

function newCustomer(overrides = {}) {
  return {
    first_name: "Ahmed",
    last_name: "Mohamed",
    phone_number: "55512345",
    ...overrides,
  };
}

function car(overrides = {}) {
  return {
    vehicle_make: String(make._id),
    vehicle_model: String(model._id),
    year: 2021,
    vehicle_color: "White",
    plate_number: "123456",
    ...overrides,
  };
}

async function signUp(phone, body = {}) {
  await seedOtpRecord({ phone, otp: "483920", purpose: "registration", verified: true });
  return request(techApp)
    .post("/api/customers/register")
    .send({
      phone_number: phone,
      first_name: "Ahmed",
      last_name: "Mohamed",
      email: "ahmed@example.com",
      password: "my-own-password",
      otp: "483920",
      ...body,
    });
}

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
  await seedAdmin();
  await seedAdmin({ _id: SPECIALIST_ID, role: ROLE });
  await seedAdmin({ _id: SPECIALIST_2_ID, role: ROLE });
  await seedAdmin({ _id: DISPATCHER_ID, role: "Job Dispatcher" });
  make = await VehicleMake.create({ makeName: "Toyota", isActive: true });
  model = await VehicleModel.create({ makeId: make._id, modelName: "Land Cruiser", isActive: true });
  otherMake = await VehicleMake.create({ makeName: "Nissan", isActive: true });
  otherModel = await VehicleModel.create({ makeId: otherMake._id, modelName: "Patrol", isActive: true });
  await VehicleType.create({ typeName: "SUV", isActive: true });
});

describe("who may use onboarding", () => {
  test("the specialist and full admins can; dispatchers and strangers cannot", async () => {
    expect((await api("get", "/")).status).toBe(200);
    expect((await api("get", "/", asAdmin())).status).toBe(200);
    expect((await api("get", "/", asDispatcher())).status).toBe(403);
    expect((await request(adminApp).get("/api/onboarding")).status).toBe(401);
    expect((await api("post", "/", asDispatcher()).send(newCustomer())).status).toBe(403);
  });

  test("a deactivated specialist is refused", async () => {
    await Admin.updateOne({ _id: SPECIALIST_ID }, { isActive: false });
    expect((await api("get", "/")).status).toBe(403);
  });

  test("the specialist gets support tickets but nothing from dispatch, finance or settings", async () => {
    const get = (path) => request(adminApp).get(path).set(asSpecialist());
    expect((await get("/api/contact-us")).status).toBe(200);
    for (const path of [
      "/api/jobs",
      "/api/leads",
      "/api/sos",
      "/api/technicians",
      "/api/customers",
      "/api/dashboard/summary",
      "/api/data-analysis/dashboard",
      "/api/customer-subscriptions",
      "/api/admins",
    ]) {
      expect({ path, status: (await get(path)).status }).toEqual({ path, status: 403 });
    }
    // Dispatchers keep their tickets.
    expect((await request(adminApp).get("/api/contact-us").set(asDispatcher())).status).toBe(200);
  });

  test("an admin account can be given the new role", async () => {
    const created = await Admin.create({
      firstName: "Khalid",
      lastName: "Hassan",
      role: ROLE,
      email: "khalid@test.local",
      phone: "+97466000001",
      password: bcrypt.hashSync("some-pass-123", 10),
    });
    expect(created.role).toBe(ROLE);
  });
});

describe("creating an account for an existing customer", () => {
  test("creates the account, its cars and the follow-up record", async () => {
    const res = await api("post", "/").send(
      newCustomer({
        vehicles: [car()],
        note: "Battery customer since 2024",
        follow_up_at: "2026-12-01T07:00:00.000Z",
      })
    );
    expect(res.status).toBe(201);
    expect(res.body.customer).toMatchObject({
      first_name: "Ahmed",
      last_name: "Mohamed",
      phone_number: "+97455512345",
      email: "",
      claimed: false,
    });
    expect(res.body.onboarding).toMatchObject({
      status: "account_created",
      name: "Ahmed Mohamed",
      vehicles_count: 1,
    });
    expect(res.body.onboarding.assigned_to.id).toBe(SPECIALIST_ID);
    expect(res.body.vehicles[0]).toMatchObject({
      make: "Toyota",
      model: "Land Cruiser",
      year: 2021,
      color: "White",
      plate: "123456",
      type: "SUV",
    });
    expect(res.body.onboarding.notes.map((n) => n.kind).sort()).toEqual(["note", "system"]);

    const stored = await Customer.findOne({ phone_number: "+97455512345" }).select("+password");
    expect(stored.account_origin).toBe("staff");
    expect(stored.claimed_at).toBeNull();
    expect(String(stored.created_by_admin)).toBe(SPECIALIST_ID);
    expect(isPlaceholderEmail(stored.email)).toBe(true);
    expect(stored.client_id).toMatch(/^OC-\d+$/);
    // A real hash of a value nobody was given.
    expect(stored.password).toMatch(/^\$2[aby]\$/);

    const audit = await AdminAuditLog.findOne({ action: "onboarding.customer_create" }).lean();
    expect(String(audit.admin_id)).toBe(SPECIALIST_ID);
    expect(audit.admin_role).toBe(ROLE);
  });

  test("the answer never contains a password", async () => {
    const res = await api("post", "/").send(newCustomer());
    expect(JSON.stringify(res.body)).not.toMatch(/password|\$2[aby]\$/);
  });

  test("two customers without an email can both be created", async () => {
    expect((await api("post", "/").send(newCustomer())).status).toBe(201);
    const second = await api("post", "/").send(
      newCustomer({ first_name: "Khalid", last_name: "Hassan", phone_number: "55512346" })
    );
    expect(second.status).toBe(201);
  });

  test("an email is kept when one is given, and must not be someone else's", async () => {
    await seedCustomer({ email: "taken@example.com" });
    const taken = await api("post", "/").send(newCustomer({ email: "Taken@Example.com" }));
    expect(taken.status).toBe(409);
    expect(taken.body.code).toBe("EMAIL_ALREADY_REGISTERED");
    expect(await Customer.countDocuments({ phone_number: "+97455512345" })).toBe(0);

    const ok = await api("post", "/").send(newCustomer({ email: "Ahmed@Example.com" }));
    expect(ok.status).toBe(201);
    expect(ok.body.customer.email).toBe("ahmed@example.com");
  });

  test("a number that already has an account is refused, in any way of writing it", async () => {
    expect((await api("post", "/").send(newCustomer())).status).toBe(201);
    for (const phone_number of ["55512345", "+974 5551 2345", "0097455512345"]) {
      const res = await api("post", "/").send(newCustomer({ phone_number }));
      expect(res.status).toBe(409);
      expect(res.body.code).toBe("PHONE_ALREADY_REGISTERED");
      expect(res.body.onboarding_id).toBeTruthy();
    }
    expect(await Customer.countDocuments({})).toBe(1);
  });

  test("bad input is refused with a plain reason", async () => {
    const cases = [
      [newCustomer({ first_name: "" }), "NAME_REQUIRED"],
      [newCustomer({ first_name: "Ahmed123" }), "NAME_INVALID"],
      [newCustomer({ phone_number: "12" }), "PHONE_INVALID"],
      [newCustomer({ phone_number: "+447700900123" }), "PHONE_COUNTRY_NOT_ALLOWED"],
      [newCustomer({ email: "not-an-email" }), "EMAIL_INVALID"],
      [newCustomer({ follow_up_at: "soon" }), "FOLLOW_UP_INVALID"],
    ];
    for (const [body, code] of cases) {
      const res = await api("post", "/").send(body);
      expect({ code: res.body.code, status: res.status }).toEqual({ code, status: 400 });
    }
    expect(await Customer.countDocuments({})).toBe(0);
  });

  test("a mistake in one car creates nothing at all", async () => {
    const cases = [
      [car({ vehicle_model: String(otherModel._id) }), "VEHICLE_MODEL_UNKNOWN"],
      [car({ year: 1800 }), "VEHICLE_YEAR_INVALID"],
      [car({ plate_number: "  " }), "VEHICLE_PLATE_REQUIRED"],
      [car({ vehicle_make: "" }), "VEHICLE_FIELDS_REQUIRED"],
    ];
    for (const [bad, code] of cases) {
      const res = await api("post", "/").send(newCustomer({ vehicles: [car({ plate_number: "1" }), bad] }));
      expect(res.body.code).toBe(code);
      expect(res.body.message).toMatch(/^Car 2:/);
    }
    const twice = await api("post", "/").send(newCustomer({ vehicles: [car(), car()] }));
    expect(twice.status).toBe(409);
    expect(twice.body.code).toBe("PLATE_ALREADY_REGISTERED");
    expect(await Customer.countDocuments({})).toBe(0);
    expect(await CustomerVehicle.countDocuments({})).toBe(0);
    expect(await CustomerOnboarding.countDocuments({})).toBe(0);
  });

  test("a plate that is on another account is refused", async () => {
    const owner = await seedCustomer();
    await CustomerVehicle.create({
      customer_id: owner._id,
      vehicle_make: make._id,
      vehicle_model: model._id,
      vehicle_type: (await VehicleType.findOne())._id,
      year: 2020,
      vehicle_color: "Black",
      plate_number: "123456",
    });
    const res = await api("post", "/").send(newCustomer({ vehicles: [car()] }));
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("PLATE_ALREADY_REGISTERED");
  });
});

describe("looking a number up before adding it", () => {
  test("shows what past jobs say about the number, and nothing from another number", async () => {
    const source = await seedSource();
    const base = {
      source: source._id,
      location: "The Pearl",
      locationCoordinates: { type: "Point", coordinates: [51.55, 25.37] },
      issue: "Battery",
      jobType: "Flat tire",
    };
    await Job.create([
      {
        ...base,
        clientName: "Ahmed Mohamed",
        clientMobileNumber: "55512345",
        vehicleMake: "Toyota",
        vehicleModel: "Land Cruiser",
        vehicleYear: 2021,
        licensePlate: "123456",
        price: 300,
        job_status: "completed",
        dateTime: new Date("2026-10-01T07:00:00Z"),
      },
      {
        ...base,
        clientName: "Ahmed M.",
        clientMobileNumber: "+97455512345",
        vehicleMake: "Toyota",
        vehicleModel: "Land Cruiser",
        vehicleYear: 2021,
        licensePlate: "123456",
        price: 150,
        job_status: "completed",
        dateTime: new Date("2026-11-01T07:00:00Z"),
      },
      {
        ...base,
        clientName: "Ahmed Mohamed",
        clientMobileNumber: "97455512345",
        vehicleMake: "Nissan",
        vehicleModel: "Patrol",
        price: 999,
        job_status: "cancelled",
        dateTime: new Date("2026-09-01T07:00:00Z"),
      },
      {
        ...base,
        clientName: "Someone Else",
        clientMobileNumber: "55599999",
        price: 700,
        job_status: "completed",
        dateTime: new Date("2026-11-10T07:00:00Z"),
      },
      {
        ...base,
        clientName: "Foreign Twin",
        clientMobileNumber: "+445555512345",
        price: 800,
        job_status: "completed",
        dateTime: new Date("2026-11-11T07:00:00Z"),
      },
    ]);

    const res = await api("get", "/lookup").query({ phone: "5551 2345" });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ phone: "+97455512345", valid: true, allowed: true, account: null });
    expect(res.body.history).toMatchObject({ count: 3, completed: 2, total_spent: 450 });
    expect(res.body.history.last_job_at).toBe("2026-11-01T07:00:00.000Z");
    expect(res.body.history.names).toEqual(expect.arrayContaining(["Ahmed Mohamed", "Ahmed M."]));
    expect(res.body.history.vehicles).toHaveLength(2);
    expect(res.body.history.recent).toHaveLength(3);
  });

  test("says when the number already has an account, and whether it is waiting to be taken over", async () => {
    const created = await api("post", "/").send(newCustomer());
    const waiting = await api("get", "/lookup").query({ phone: "+97455512345" });
    expect(waiting.body.account).toMatchObject({
      origin: "staff",
      claimed: false,
      onboarding_id: created.body.onboarding.id,
    });

    const own = await seedCustomer({ phone_number: "+97455500077" });
    const self = await api("get", "/lookup").query({ phone: "55500077" });
    expect(self.body.account).toMatchObject({
      customer_id: String(own._id),
      origin: "app",
      claimed: true,
      onboarding_id: null,
    });

    const junk = await api("get", "/lookup").query({ phone: "abc" });
    expect(junk.body).toMatchObject({ valid: false, account: null });
  });
});

describe("the customer takes the account over in the app", () => {
  test("a code is sent to a staff-made number, and signing up claims that same account", async () => {
    const created = await api("post", "/").send(newCustomer({ vehicles: [car()] }));
    const customerId = created.body.customer.id;

    const otp = await request(techApp).post("/api/customers/otp/send").send({ phone_number: "55512345" });
    expect(otp.status).toBe(200);
    expect(await OTPVerification.countDocuments({ phone: "+97455512345", purpose: "registration" })).toBe(1);

    const res = await signUp("+97455512345", { first_name: "Ahmad", last_name: "Al Mohamed" });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ claimed: true, restored: false });

    expect(await Customer.countDocuments({})).toBe(1);
    const stored = await Customer.findById(customerId);
    expect(stored).toMatchObject({
      first_name: "Ahmad",
      last_name: "Al Mohamed",
      email: "ahmed@example.com",
      account_origin: "staff",
    });
    expect(stored.claimed_at).toBeInstanceOf(Date);
    // The car staff added is still on the account.
    expect(await CustomerVehicle.countDocuments({ customer_id: customerId })).toBe(1);

    const login = await request(techApp)
      .post("/api/customers/login")
      .send({ phone_number: "55512345", password: "my-own-password" });
    expect(login.status).toBe(200);
    expect(login.body.customer.id).toBe(customerId);

    const after = await api("get", `/${created.body.onboarding.id}`);
    expect(after.body.onboarding).toMatchObject({ status: "signed_in", name: "Ahmad Al Mohamed" });
    expect(after.body.onboarding.signed_in_at).toBeTruthy();
    expect(after.body.customer.claimed).toBe(true);
  });

  test("nobody can sign in to the account before it is claimed", async () => {
    await api("post", "/").send(newCustomer());
    for (const password of ["", "password", "12345678"]) {
      const res = await request(techApp)
        .post("/api/customers/login")
        .send({ phone_number: "55512345", password });
      expect(res.status).toBe(401);
    }
  });

  test("signing up still needs the code sent to the phone", async () => {
    await api("post", "/").send(newCustomer());
    const res = await request(techApp).post("/api/customers/register").send({
      phone_number: "+97455512345",
      first_name: "Thief",
      last_name: "Person",
      email: "thief@example.com",
      password: "thief-password",
      otp: "000000",
    });
    expect(res.status).toBeGreaterThanOrEqual(400);
    const stored = await Customer.findOne({ phone_number: "+97455512345" });
    expect(stored.first_name).toBe("Ahmed");
    expect(stored.claimed_at).toBeNull();
  });

  test("a claimed account cannot be claimed a second time", async () => {
    await api("post", "/").send(newCustomer());
    expect((await signUp("+97455512345")).status).toBe(201);

    const again = await request(techApp).post("/api/customers/otp/send").send({ phone_number: "55512345" });
    expect(again.status).toBe(409);
    expect(again.body.code).toBe("PHONE_ALREADY_REGISTERED");
    const second = await signUp("+97455512345", { email: "other@example.com", password: "another-password" });
    expect(second.status).toBe(409);
    const login = await request(techApp)
      .post("/api/customers/login")
      .send({ phone_number: "55512345", password: "my-own-password" });
    expect(login.status).toBe(200);
  });

  test("claiming with an email that belongs to someone else is refused", async () => {
    await seedCustomer({ email: "taken@example.com" });
    await api("post", "/").send(newCustomer());
    const res = await signUp("+97455512345", { email: "taken@example.com" });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("EMAIL_ALREADY_REGISTERED");
    expect((await Customer.findOne({ phone_number: "+97455512345" })).claimed_at).toBeNull();
  });

  test("Forgot password also takes the account over, and the app never sees the placeholder email", async () => {
    const created = await api("post", "/").send(newCustomer());
    await seedOtpRecord({ phone: "+97455512345", otp: "483920", purpose: "password_reset", verified: true });
    const reset = await request(techApp).post("/api/customers/reset-password").send({
      phone_number: "55512345",
      otp: "483920",
      new_password: "chosen-password",
      confirm_password: "chosen-password",
    });
    expect(reset.status).toBe(200);

    const login = await request(techApp)
      .post("/api/customers/login")
      .send({ phone_number: "55512345", password: "chosen-password" });
    expect(login.status).toBe(200);
    expect(login.body.customer.email).toBe("");
    const profile = await request(techApp)
      .get("/api/customers/profile")
      .set(bearer(login.body.token));
    expect(profile.body.email).toBe("");

    const after = await api("get", `/${created.body.onboarding.id}`);
    expect(after.body.onboarding.status).toBe("signed_in");
  });

  test("ordinary sign-up is unchanged", async () => {
    const fresh = await signUp("+97455577777");
    expect(fresh.status).toBe(201);
    expect(fresh.body.claimed).toBeUndefined();
    const stored = await Customer.findOne({ phone_number: "+97455577777" });
    expect(stored.account_origin).toBe("app");
    expect(await CustomerOnboarding.countDocuments({})).toBe(0);

    const taken = await request(techApp).post("/api/customers/otp/send").send({ phone_number: "55577777" });
    expect(taken.status).toBe(409);
  });
});

describe("following up", () => {
  async function addOne(overrides = {}) {
    const res = await api("post", "/").send(newCustomer(overrides));
    expect(res.status).toBe(201);
    return res.body.onboarding.id;
  }

  test("status, follow-up date, notes and invites are recorded with who did them", async () => {
    const id = await addOne();

    const invited = await api("post", `/${id}/invite`).send({ channel: "whatsapp" });
    expect(invited.body.onboarding).toMatchObject({ status: "invited", invite_count: 1 });
    expect(invited.body.onboarding.invited_at).toBeTruthy();

    const note = await api("post", `/${id}/notes`).send({ kind: "call", text: "No answer, try after 5pm" });
    expect(note.status).toBe(201);
    expect(note.body.onboarding.notes[0]).toMatchObject({
      kind: "call",
      text: "No answer, try after 5pm",
      by_name: "Admin Tester",
    });
    expect(note.body.onboarding.last_contact_at).toBeTruthy();

    const moved = await api("patch", `/${id}`).send({
      status: "unreachable",
      follow_up_at: "2026-12-05T14:00:00.000Z",
    });
    expect(moved.body.onboarding).toMatchObject({
      status: "unreachable",
      follow_up_at: "2026-12-05T14:00:00.000Z",
    });

    const cleared = await api("patch", `/${id}`).send({ follow_up_at: null });
    expect(cleared.body.onboarding.follow_up_at).toBeNull();

    expect((await api("post", `/${id}/notes`).send({ text: "  " })).body.code).toBe("NOTE_REQUIRED");
    expect((await api("post", `/${id}/invite`).send({ channel: "pigeon" })).body.code).toBe("CHANNEL_INVALID");
  });

  test("Signed in cannot be set by hand, and nothing moves a customer back out of it", async () => {
    const id = await addOne();
    const byHand = await api("patch", `/${id}`).send({ status: "signed_in" });
    expect(byHand.status).toBe(400);
    expect(byHand.body.code).toBe("STATUS_INVALID");

    expect((await signUp("+97455512345")).status).toBe(201);
    expect((await api("patch", `/${id}`).send({ status: "unreachable" })).body.code).toBe("ALREADY_SIGNED_IN");
    expect((await api("post", `/${id}/invite`).send({ channel: "call" })).body.code).toBe("ALREADY_SIGNED_IN");
  });

  test("name, email and cars can be corrected before the customer has signed up", async () => {
    const id = await addOne();
    const fixed = await api("patch", `/${id}`).send({ last_name: "Mohammed", email: "a.m@example.com" });
    expect(fixed.body.customer).toMatchObject({ last_name: "Mohammed", email: "a.m@example.com" });
    expect(fixed.body.onboarding.name).toBe("Ahmed Mohammed");

    const withCar = await api("post", `/${id}/vehicles`).send(car());
    expect(withCar.status).toBe(201);
    expect(withCar.body.vehicles).toHaveLength(1);
    const gone = await api("delete", `/${id}/vehicles/${withCar.body.vehicles[0].id}`);
    expect(gone.body.vehicles).toHaveLength(0);

  });

  // Owner, 27 Nov 2026: a car needs its plate; the colour may be left out.
  test("a car is saved without a colour, and refused without a plate", async () => {
    const id = await addOne();
    const noColour = await api("post", `/${id}/vehicles`).send(car({ vehicle_color: "" }));
    expect(noColour.status).toBe(201);
    expect(noColour.body.vehicles).toHaveLength(1);
    expect(noColour.body.vehicles[0].plate).toBe("123456");

    const noPlate = await api("post", `/${id}/vehicles`).send(car({ plate_number: "" }));
    expect(noPlate.status).toBe(400);
    expect(noPlate.body.code).toBe("VEHICLE_PLATE_REQUIRED");
    expect((await api("get", `/${id}`)).body.vehicles).toHaveLength(1);
  });

  // Owner, 27 Nov 2026: correcting the number changes the account's number,
  // and the old number has no account any more.
  describe("correcting the mobile number", () => {
    const OLD = "+97455512345";
    const NEW = "+97466612345";

    test("the same account moves to the new number and the old one is free", async () => {
      const id = await addOne();
      const before = await Customer.findOne({ phone_number: OLD });

      // Typed the way staff type it: local digits with a space.
      const moved = await api("patch", `/${id}`).send({ phone_number: "6661 2345" });
      expect(moved.status).toBe(200);
      expect(moved.body.customer.phone_number).toBe(NEW);
      expect(moved.body.onboarding.phone_number).toBe(NEW);
      expect(moved.body.onboarding.notes.map((n) => n.text)).toContain(
        `Mobile number changed from ${OLD} to ${NEW}.`
      );

      expect(await Customer.countDocuments({})).toBe(1);
      expect(await Customer.findOne({ phone_number: OLD })).toBeNull();
      expect(String((await Customer.findOne({ phone_number: NEW }))._id)).toBe(String(before._id));

      // The old number is an ordinary free number again; the new one is taken.
      const oldLookup = await api("get", "/lookup").query({ phone: OLD });
      expect(oldLookup.body.account).toBeFalsy();
      const newLookup = await api("get", "/lookup").query({ phone: NEW });
      expect(newLookup.body.account).toBeTruthy();
      const found = await api("get", "/").query({ search: "66612345" });
      expect(found.body.items.map((i) => i.id)).toEqual([id]);

      // The customer takes the account over with the new number.
      expect((await signUp(NEW)).status).toBe(201);
      expect((await api("get", `/${id}`)).body.onboarding.status).toBe("signed_in");
    });

    test("a number that is not valid, or that has another account, is refused", async () => {
      const id = await addOne();
      const other = await api("post", "/").send(newCustomer({ phone_number: NEW, email: "" }));
      expect(other.status).toBe(201);

      const taken = await api("patch", `/${id}`).send({ phone_number: NEW });
      expect(taken.status).toBe(409);
      expect(taken.body.code).toBe("PHONE_ALREADY_REGISTERED");
      const bad = await api("patch", `/${id}`).send({ phone_number: "12" });
      expect(bad.status).toBe(400);
      expect(bad.body.code).toBe("PHONE_INVALID");
      expect((await api("get", `/${id}`)).body.customer.phone_number).toBe(OLD);

      // Saving the form with the number unchanged changes nothing.
      const same = await api("patch", `/${id}`).send({ phone_number: "5551 2345" });
      expect(same.status).toBe(200);
      expect(same.body.onboarding.notes.some((n) => n.text.startsWith("Mobile number changed"))).toBe(false);
    });

    test("for a customer already in the app: signed out, and codes for the old number die", async () => {
      const id = await addOne();
      expect((await signUp(OLD)).status).toBe(201);
      const before = await Customer.findOne({ phone_number: OLD }).select("+token_version");
      await seedOtpRecord({ phone: OLD, otp: "111222", purpose: "login" });

      const moved = await api("patch", `/${id}`).send({ phone_number: NEW });
      expect(moved.status).toBe(200);
      expect(moved.body.customer).toMatchObject({ phone_number: NEW, claimed: true });
      expect(moved.body.onboarding.status).toBe("signed_in");

      const after = await Customer.findById(before._id).select("+token_version");
      expect(after.phone_number).toBe(NEW);
      expect(after.token_version).toBe((before.token_version || 0) + 1);
      const OTPVerification = require("../../clicks-shared/models/OTPVerification");
      expect(await OTPVerification.countDocuments({ phone: OLD })).toBe(0);
    });
  });

  // Owner, 27 Nov 2026: the specialist's page keeps the same controls after
  // the customer has signed in to the app.
  test("after the customer signs in, staff can still correct the name and email", async () => {
    const id = await addOne();
    expect((await signUp("+97455512345")).status).toBe(201);

    const fixed = await api("patch", `/${id}`).send({ first_name: "Hamad", email: "hamad@example.com" });
    expect(fixed.status).toBe(200);
    expect(fixed.body.customer).toMatchObject({ first_name: "Hamad", email: "hamad@example.com", claimed: true });
    expect(fixed.body.onboarding.status).toBe("signed_in");
    const stored = await Customer.findOne({ phone_number: "+97455512345" });
    expect(stored.first_name).toBe("Hamad");
    expect(stored.email).toBe("hamad@example.com");

    // The account is the customer's, so the change is written where the team sees it.
    const notes = fixed.body.onboarding.notes.map((n) => n.text);
    expect(notes.some((t) => /^Name changed from .* to Hamad /.test(t))).toBe(true);
    expect(notes.some((t) => t.includes("hamad@example.com"))).toBe(true);

    // An email the customer is using can be replaced but not taken away.
    const emptied = await api("patch", `/${id}`).send({ email: "" });
    expect(emptied.status).toBe(400);
    expect(emptied.body.code).toBe("EMAIL_IN_USE");
    expect((await Customer.findOne({ phone_number: "+97455512345" })).email).toBe("hamad@example.com");

    // Saving the form unchanged is not a change.
    const same = await api("patch", `/${id}`).send({ first_name: "Hamad", email: "hamad@example.com" });
    expect(same.status).toBe(200);
    expect(same.body.onboarding.notes).toHaveLength(fixed.body.onboarding.notes.length);
  });

  test("after the customer signs in, staff can still add and remove cars", async () => {
    const id = await addOne();
    expect((await signUp("+97455512345")).status).toBe(201);

    const withCar = await api("post", `/${id}/vehicles`).send(car());
    expect(withCar.status).toBe(201);
    expect(withCar.body.vehicles).toHaveLength(1);
    expect(withCar.body.onboarding.notes.some((n) => n.text.startsWith("Car added"))).toBe(true);

    const gone = await api("delete", `/${id}/vehicles/${withCar.body.vehicles[0].id}`);
    expect(gone.status).toBe(200);
    expect(gone.body.vehicles).toHaveLength(0);
    expect(gone.body.onboarding.notes.some((n) => n.text.startsWith("Car removed"))).toBe(true);
  });

  test("a call-back date set after sign-in is kept and counts as due", async () => {
    const id = await addOne();
    expect((await signUp("+97455512345")).status).toBe(201);
    // Signing in clears whatever date was set to chase the sign-up.
    expect((await api("get", `/${id}`)).body.onboarding.follow_up_at).toBeNull();

    const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const saved = await api("patch", `/${id}`).send({ follow_up_at: yesterday });
    expect(saved.status).toBe(200);
    expect(saved.body.onboarding.follow_up_at).toBe(yesterday);
    expect(saved.body.onboarding.status).toBe("signed_in");

    const due = await api("get", "/").query({ due: 1 });
    expect(due.body.items.map((i) => i.id)).toEqual([id]);
    expect((await api("get", "/summary")).body.follow_ups_due).toBe(1);

    const cleared = await api("patch", `/${id}`).send({ follow_up_at: null });
    expect(cleared.body.onboarding.follow_up_at).toBeNull();
    expect((await api("get", "/").query({ due: 1 })).body.items).toHaveLength(0);
  });

  test("a customer can be handed to another specialist but not to a dispatcher", async () => {
    const id = await addOne();
    const ok = await api("patch", `/${id}`).send({ assigned_to: SPECIALIST_2_ID });
    expect(ok.body.onboarding.assigned_to.id).toBe(SPECIALIST_2_ID);
    const no = await api("patch", `/${id}`).send({ assigned_to: DISPATCHER_ID });
    expect(no.body.code).toBe("ASSIGNEE_INVALID");

    const team = await api("get", "/staff");
    const ids = team.body.staff.map((s) => s.id);
    expect(ids).toEqual(expect.arrayContaining([SPECIALIST_ID, SPECIALIST_2_ID]));
    expect(ids).not.toContain(DISPATCHER_ID);
  });

  test("the list filters by status, search, follow-ups due and owner, and counts each tab", async () => {
    const first = await addOne({ vehicles: [car()] });
    const second = await addOne({ first_name: "Khalid", last_name: "Hassan", phone_number: "55598765" });
    await addOne({ first_name: "Sara", last_name: "Ali", phone_number: "55500011" });

    await api("post", `/${first}/invite`).send({ channel: "whatsapp" });
    await api("patch", `/${first}`).send({ follow_up_at: new Date(Date.now() - 3600 * 1000).toISOString() });
    await api("patch", `/${second}`).send({
      follow_up_at: new Date(Date.now() + 5 * 24 * 3600 * 1000).toISOString(),
      assigned_to: SPECIALIST_2_ID,
    });
    expect((await signUp("+97455500011", { email: "sara@example.com" })).status).toBe(201);

    const all = await api("get", "/");
    expect(all.body.total).toBe(3);
    expect(all.body.counts).toMatchObject({
      all: 3,
      due: 1,
      account_created: 1,
      invited: 1,
      signed_in: 1,
      unreachable: 0,
      not_interested: 0,
    });
    expect(all.body.items.find((i) => i.id === first).vehicles_count).toBe(1);

    const invited = await api("get", "/").query({ status: "invited" });
    expect(invited.body.items.map((i) => i.id)).toEqual([first]);

    const due = await api("get", "/").query({ due: 1 });
    expect(due.body.items.map((i) => i.id)).toEqual([first]);

    const mine = await api("get", "/").query({ mine: 1 });
    expect(mine.body.counts.all).toBe(2);

    for (const search of ["5559", "+974 5559 8765", "khalid", "Hassan"]) {
      const found = await api("get", "/").query({ search });
      expect({ search, ids: found.body.items.map((i) => i.id) }).toEqual({ search, ids: [second] });
    }
    expect((await api("get", "/").query({ search: "nobody" })).body.total).toBe(0);
  });

  test("a specialist sees their own figures and a full admin sees the team", async () => {
    await addOne();
    await addOne({ phone_number: "55500011", first_name: "Sara", last_name: "Ali" });
    const other = bearer(adminToken(ROLE, SPECIALIST_2_ID));
    await api("post", "/", other).send(newCustomer({ phone_number: "55598765" }));
    expect((await signUp("+97455500011", { email: "sara@example.com" })).status).toBe(201);

    const own = await api("get", "/summary");
    expect(own.body).toMatchObject({
      scope: "mine",
      added: 2,
      added_today: 2,
      signed_in: 1,
      signed_in_rate: 50,
      waiting: 1,
    });
    expect(own.body.by_staff).toHaveLength(1);

    const team = await api("get", "/summary", asAdmin());
    expect(team.body).toMatchObject({ scope: "team", added: 3, signed_in: 1 });
    expect(team.body.by_staff.map((s) => s.added).sort()).toEqual([1, 2]);
  });

  test("the vehicle list for the form comes with the onboarding permission", async () => {
    const catalog = await api("get", "/catalog");
    expect(catalog.body.makes.map((m) => m.name)).toEqual(["Nissan", "Toyota"]);
    expect(catalog.body.types.map((t) => t.name)).toEqual(["SUV"]);
    const models = await api("get", "/catalog/models").query({ make: String(make._id) });
    expect(models.body.models.map((m) => m.name)).toEqual(["Land Cruiser"]);
  });

  test("the Clients page shows no placeholder email for a staff-made account", async () => {
    await addOne();
    const res = await request(adminApp).get("/api/customers").set(asAdmin());
    expect(res.body.customers[0].email).toBe("");
  });
});
