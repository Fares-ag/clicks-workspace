// Sign up with only a phone number and the code (26 Dec 2026): someone stuck
// on the road can send an SOS first and give a name later.
const request = require("supertest");
const { OTPVerification, Customer } = require("../../clicks-shared/models");
const CustomerOnboarding = require("../../clicks-shared/models/CustomerOnboarding");
const { placeholderEmail } = require("../../clicks-shared/utils/staffAccount");
const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const { seedCustomer, seedCustomerJob, seedAdmin } = require("../helpers/seed");
const { bearer, adminToken } = require("../helpers/tokens");

let techApp;
let adminApp;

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
  delete process.env.CUSTOMER_CODE_SIGN_IN;
  delete process.env.CUSTOMER_QUICK_SIGN_UP;
});

afterEach(() => {
  delete process.env.CUSTOMER_CODE_SIGN_IN;
  delete process.env.CUSTOMER_QUICK_SIGN_UP;
});

const post = (path, body) => request(techApp).post(`/api/customers${path}`).send(body);
const profile = (token) => request(techApp).get("/api/customers/profile").set(bearer(token));
const save = (token, body) =>
  request(techApp).put("/api/customers/profile").set(bearer(token)).send(body);

async function quick(phone, extra = {}) {
  expect((await post("/otp/send", { phone_number: phone })).status).toBe(200);
  const { otp } = await OTPVerification.findOne({ phone, purpose: "registration" });
  return post("/register/quick", { phone_number: phone, otp, ...extra });
}

describe("Sign up with a number and a code", () => {
  test("one step makes the account and signs the customer in", async () => {
    const phone = "+97455560001";
    const res = await quick(phone);
    expect(res.status).toBe(201);
    expect(res.body.token).toBeTruthy();
    expect(res.body.customer).toMatchObject({
      phone_number: phone,
      first_name: "",
      last_name: "",
      email: "",
      name_pending: true,
    });

    const mine = await profile(res.body.token);
    expect(mine.status).toBe(200);
    expect(mine.body).toMatchObject({ first_name: "", email: "", name_pending: true });

    // The office has something to read and call.
    const row = await Customer.findOne({ phone_number: phone });
    expect(`${row.first_name} ${row.last_name}`).toBe("Customer 0001");
    expect(row.client_id).toMatch(/^OC-/);
    expect(row.countryCode).toBe("QA");
    // The stand-in email stays on the server, also inside other answers.
    expect(row.email).toMatch(/@onboarding\.invalid$/);
    expect(JSON.stringify(row)).not.toContain("onboarding.invalid");
  });

  test("the code works once, and a wrong one makes nothing", async () => {
    const phone = "+97455560002";
    await post("/otp/send", { phone_number: phone });
    const { otp } = await OTPVerification.findOne({ phone, purpose: "registration" });
    const wrong = otp === "111111" ? "222222" : "111111";
    const bad = await post("/register/quick", { phone_number: phone, otp: wrong });
    expect(bad.status).toBe(400);
    expect(bad.body.code).toBe("OTP_INVALID");
    expect(await Customer.countDocuments()).toBe(0);

    expect((await post("/register/quick", { phone_number: phone, otp: { $gt: "" } })).status).toBe(400);
    expect((await post("/register/quick", { phone_number: phone, otp })).status).toBe(201);
    expect((await post("/register/quick", { phone_number: phone, otp })).status).toBe(400);
    expect(await Customer.countDocuments()).toBe(1);
  });

  test("two taps at once make one account", async () => {
    const phone = "+97455560003";
    await post("/otp/send", { phone_number: phone });
    const { otp } = await OTPVerification.findOne({ phone, purpose: "registration" });
    const body = { phone_number: phone, otp };
    const both = await Promise.all([post("/register/quick", body), post("/register/quick", body)]);
    expect(both.filter((r) => r.status === 201)).toHaveLength(1);
    expect(both.every((r) => [201, 400, 409].includes(r.status))).toBe(true);
    expect(await Customer.countDocuments()).toBe(1);
  });

  test("signing in again later is the sign-in code", async () => {
    const phone = "+97455560004";
    await quick(phone);
    // The sign-up code is not for a number that has an account.
    expect((await post("/otp/send", { phone_number: phone })).body.code).toBe("PHONE_ALREADY_REGISTERED");
    expect((await post("/login/otp/send", { phone_number: phone })).status).toBe(200);
    const { otp } = await OTPVerification.findOne({ phone, purpose: "login" });
    const res = await post("/login/otp/verify", { phone_number: phone, otp });
    expect(res.status).toBe(200);
    expect(res.body.customer.name_pending).toBe(true);
  });

  test("the name can be given alone, the email later", async () => {
    const { body } = await quick("+97455560005");
    const half = await save(body.token, { first_name: "Mariam" });
    expect(half.status).toBe(400);
    expect(half.body.code).toBe("NAME_INCOMPLETE");

    const named = await save(body.token, { first_name: "Mariam", last_name: "Saad" });
    expect(named.status).toBe(200);
    expect(named.body.customer).toMatchObject({ first_name: "Mariam", name_pending: false, email: "" });
    const row = await Customer.findOne({ phone_number: "+97455560005" });
    expect(row.search_name).toContain("mariam");
    expect(row.search_name).not.toContain("customer");

    // An email alone does not bring the stand-in name back.
    expect((await save(body.token, { email: "mariam@test.local" })).status).toBe(200);
    expect((await profile(body.token)).body).toMatchObject({
      first_name: "Mariam",
      email: "mariam@test.local",
      name_pending: false,
    });
  });

  test("the office entering the real name also ends the asking", async () => {
    await seedAdmin();
    const { body } = await quick("+97455560006");
    const put = (data) =>
      request(adminApp)
        .put(`/api/customers/${body.customer.id}`)
        .set(bearer(adminToken("Super Admin")))
        .send(data);
    // Saving the form without touching the name changes nothing.
    expect((await put({ first_name: "Customer", last_name: "0006" })).status).toBe(200);
    expect((await profile(body.token)).body.name_pending).toBe(true);
    expect((await put({ first_name: "Yousef", last_name: "Ali" })).status).toBe(200);
    expect((await profile(body.token)).body).toMatchObject({ first_name: "Yousef", name_pending: false });
  });

  test("a deleted account comes back with its name; its old password no longer works", async () => {
    const phone = "+97455560007";
    await seedCustomer({ phone_number: phone, status: "Inactive", deleted_at: new Date() });
    const res = await quick(phone);
    expect(res.status).toBe(201);
    expect(res.body.restored).toBe(true);
    expect(res.body.customer).toMatchObject({ first_name: "Test", name_pending: false });
    expect((await post("/login", { phone_number: phone, password: "password123" })).status).toBe(401);
  });

  test("a deleted account with an unpaid job is still refused", async () => {
    const phone = "+97455560008";
    const customer = await seedCustomer({ phone_number: phone });
    await seedCustomerJob({ customer, jobStatus: "completed" });
    await Customer.updateOne({ _id: customer._id }, { status: "Inactive", deleted_at: new Date() });
    const res = await quick(phone);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("UNPAID_JOB_HOLD");
    expect(res.body.token).toBeUndefined();
  });

  test("an account staff prepared is taken over with its name", async () => {
    const phone = "+97455560009";
    const customer = await seedCustomer({ phone_number: phone, account_origin: "staff" });
    await Customer.updateOne({ _id: customer._id }, { email: placeholderEmail(customer._id) });
    await CustomerOnboarding.create({
      customer_id: customer._id,
      phone_number: phone,
      customer_name: "Test Customer",
    });
    const res = await quick(phone);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ claimed: true });
    expect(res.body.customer).toMatchObject({ first_name: "Test", email: "", name_pending: false });
    expect((await CustomerOnboarding.findOne({ customer_id: customer._id })).status).toBe("signed_in");
  });

  test("the app is told whether it may ask for only the number; the switch works", async () => {
    const flags = async () => {
      const { body } = await request(techApp).get("/api/config/public");
      return (body.features || body.flags || body).quick_sign_up;
    };
    expect(await flags()).toBe(true);
    process.env.CUSTOMER_QUICK_SIGN_UP = "false";
    expect(await flags()).toBe(false);
    const res = await quick("+97455560010");
    expect(res.status).toBe(403);
    expect(res.body.code).toBe("QUICK_SIGN_UP_OFF");
    // Never without code sign-in: nobody knows such an account's password.
    delete process.env.CUSTOMER_QUICK_SIGN_UP;
    process.env.CUSTOMER_CODE_SIGN_IN = "false";
    expect(await flags()).toBe(false);
  });
});
