// Sign in with a code by text message (owner's decision, 24 Nov 2026): the
// code is the first way in, the password stays as the fallback.
const request = require("supertest");
const { OTPVerification, Customer } = require("../../clicks-shared/models");
const OtpSendLog = require("../../clicks-shared/models/OtpSendLog");
const CustomerOnboarding = require("../../clicks-shared/models/CustomerOnboarding");
const { sendSMS } = require("../../clicks-customer-tech-api/src/services/smsService");
const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const { seedCustomer } = require("../helpers/seed");
const { bearer } = require("../helpers/tokens");

const SEND = "/api/customers/login/otp/send";
const VERIFY = "/api/customers/login/otp/verify";

let techApp;

beforeAll(async () => {
  await connectTestDb();
  ({ app: techApp } = require("../../clicks-customer-tech-api/src/createApp").createTechApp());
});

afterAll(async () => {
  await disconnectTestDb();
});

beforeEach(async () => {
  await clearCollections();
  sendSMS.mockClear();
  delete process.env.CUSTOMER_CODE_SIGN_IN;
});

const send = (phone_number) => request(techApp).post(SEND).send({ phone_number });
const verify = (phone_number, otp) => request(techApp).post(VERIFY).send({ phone_number, otp });
const codeFor = async (phone) => (await OTPVerification.findOne({ phone, purpose: "login" }))?.otp;

describe("Sign in with a code", () => {
  test("the code signs the customer in, and the session works", async () => {
    const phone = "+97455512001";
    const customer = await seedCustomer({ phone_number: phone });

    const sent = await send("5551 2001"); // the local way of writing it
    expect(sent.status).toBe(200);
    expect(sent.body.phone_number).toMatch(/2001$/);
    expect(sent.body.phone_number).not.toContain("5551");
    expect(sendSMS).toHaveBeenCalledTimes(1);
    expect(sendSMS.mock.calls[0][0]).toBe(phone);
    expect(sendSMS.mock.calls[0][1]).toMatch(/^Your Sanad sign-in code is: \d{6}\. Valid for 10 minutes\.$/);

    const res = await verify(phone, await codeFor(phone));
    expect(res.status).toBe(200);
    expect(res.body.customer).toMatchObject({ first_name: "Test", last_name: "Customer" });
    expect(res.body.customer.password).toBeUndefined();

    const profile = await request(techApp)
      .get("/api/customers/profile")
      .set(bearer(res.body.token));
    expect(profile.status).toBe(200);
    expect(String(profile.body.customer?._id || profile.body._id || profile.body.id || profile.body.customer?.id)).toBe(
      String(customer._id)
    );
  });

  test("a code works once", async () => {
    const phone = "+97455512002";
    await seedCustomer({ phone_number: phone });
    await send(phone);
    const otp = await codeFor(phone);

    expect((await verify(phone, otp)).status).toBe(200);
    const again = await verify(phone, otp);
    expect(again.status).toBe(400);
    expect(again.body.code).toBe("OTP_INVALID");
  });

  test("a wrong code is refused; the sixth wrong try ends the code", async () => {
    const phone = "+97455512003";
    await seedCustomer({ phone_number: phone });
    await send(phone);
    const otp = await codeFor(phone);
    const wrong = otp === "111111" ? "222222" : "111111";

    for (let i = 0; i < 5; i += 1) {
      const res = await verify(phone, wrong);
      expect(res.status).toBe(400);
      expect(res.body.code).toBe("OTP_INVALID");
      expect(res.body.token).toBeUndefined();
    }
    const locked = await verify(phone, wrong);
    expect(locked.status).toBe(429);
    expect(locked.body.code).toBe("OTP_TOO_MANY_ATTEMPTS");
    // Even the right code is useless now.
    expect((await verify(phone, otp)).status).toBe(400);
  });

  test("a code for signing up or resetting the password does not sign anyone in", async () => {
    const phone = "+97455512004";
    await seedCustomer({ phone_number: phone });
    await request(techApp).post("/api/customers/forgot-password").send({ phone_number: phone });
    const reset = await OTPVerification.findOne({ phone, purpose: "password_reset" });
    expect(reset).not.toBeNull();

    const res = await verify(phone, reset.otp);
    expect(res.status).toBe(400);
    expect(res.body.token).toBeUndefined();
  });

  test("an object in place of the code never matches", async () => {
    const phone = "+97455512005";
    await seedCustomer({ phone_number: phone });
    await send(phone);
    const res = await verify(phone, { $gt: "" });
    expect(res.status).toBe(400);
    expect(res.body.token).toBeUndefined();
  });

  test("a number with no account is told so, no text is sent and nothing is counted", async () => {
    const res = await send("+97455512006");
    expect(res.status).toBe(404);
    expect(res.body.code).toBe("ACCOUNT_NOT_FOUND");
    expect(sendSMS).not.toHaveBeenCalled();
    expect(await OtpSendLog.countDocuments({})).toBe(0);

    const guess = await verify("+97455512006", "123456");
    expect(guess.status).toBe(400);
    expect(guess.body.code).toBe("OTP_INVALID");
  });

  test("a deleted account is not found here (signing up again restores it)", async () => {
    const phone = "+97455512007";
    await seedCustomer({ phone_number: phone, deleted_at: new Date() });
    const res = await send(phone);
    expect(res.status).toBe(404);
    expect(res.body.code).toBe("ACCOUNT_NOT_FOUND");
    expect(sendSMS).not.toHaveBeenCalled();
  });

  test("an inactive account gets the code and is refused after it, like a correct password", async () => {
    const phone = "+97455512008";
    await seedCustomer({ phone_number: phone, status: "Inactive" });
    expect((await send(phone)).status).toBe(200);
    const res = await verify(phone, await codeFor(phone));
    expect(res.status).toBe(403);
    expect(res.body.code).toBe("ACCOUNT_INACTIVE");
    expect(res.body.token).toBeUndefined();
  });

  test("the hourly limit per number is shared with the other codes", async () => {
    const phone = "+97455512009";
    await seedCustomer({ phone_number: phone });
    expect((await request(techApp).post("/api/customers/forgot-password").send({ phone_number: phone })).status).toBe(200);
    expect((await send(phone)).status).toBe(200);
    expect((await send(phone)).status).toBe(200);
    const capped = await send(phone);
    expect(capped.status).toBe(429);
    expect(capped.body.code).toBe("OTP_SEND_LIMIT");
    expect(sendSMS).toHaveBeenCalledTimes(3);
  });

  test("a number from a country that is not allowed gets no code", async () => {
    await seedCustomer({ phone_number: "+447700900123" });
    const res = await send("+447700900123");
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("PHONE_COUNTRY_NOT_SUPPORTED");
    expect(sendSMS).not.toHaveBeenCalled();
  });

  test("the password still signs the customer in", async () => {
    const phone = "+97455512010";
    await seedCustomer({ phone_number: phone });
    const res = await request(techApp)
      .post("/api/customers/login")
      .send({ phone_number: phone, password: "password123" });
    expect(res.status).toBe(200);
    expect(res.body.token).toBeTruthy();
  });

  test("an account staff made is taken over by its owner's first code sign-in", async () => {
    const phone = "+97455512011";
    const customer = await seedCustomer({ phone_number: phone, account_origin: "staff", claimed_at: null });
    const record = await CustomerOnboarding.create({
      customer_id: customer._id,
      customer_name: "Test Customer",
      phone_number: phone,
      status: "created",
      created_by: customer._id,
    }).catch(() => null);

    await send(phone);
    const res = await verify(phone, await codeFor(phone));
    expect(res.status).toBe(200);

    const after = await Customer.findById(customer._id);
    expect(after.claimed_at).toBeTruthy();
    if (record) {
      const onboarding = await CustomerOnboarding.findById(record._id);
      expect(onboarding.status).toBe("signed_in");
      expect(onboarding.notes[onboarding.notes.length - 1].text).toMatch(/signed in with a code/);
    }
  });
});

describe("An account that signs in with its password only (store reviewers)", () => {
  afterEach(() => {
    delete process.env.CUSTOMER_PASSWORD_ONLY_PHONES;
  });

  test("asked for a code: no text is sent, the app is told to use the password, which works", async () => {
    const review = "+97455512020";
    const other = "+97455512021";
    await seedCustomer({ phone_number: review });
    await seedCustomer({ phone_number: other, email: "other-review@test.local" });
    process.env.CUSTOMER_PASSWORD_ONLY_PHONES = " +974 5551 2020 , +97455599999";

    const res = await send("55512020");
    expect(res.status).toBe(403);
    expect(res.body.code).toBe("USE_PASSWORD");
    expect(sendSMS).not.toHaveBeenCalled();
    expect(await OtpSendLog.countDocuments({})).toBe(0);

    const login = await request(techApp)
      .post("/api/customers/login")
      .send({ phone_number: review, password: "password123" });
    expect(login.status).toBe(200);
    expect(login.body.token).toBeTruthy();

    // Everyone else still gets their code.
    expect((await send(other)).status).toBe(200);
    expect(sendSMS).toHaveBeenCalledTimes(1);
  });

  test("nothing is set: every account gets a code", async () => {
    const phone = "+97455512022";
    await seedCustomer({ phone_number: phone });
    expect((await send(phone)).status).toBe(200);
  });
});

describe("Switching code sign-in off", () => {
  test("CUSTOMER_CODE_SIGN_IN=false: no code is sent, the app is told, the password still works", async () => {
    process.env.CUSTOMER_CODE_SIGN_IN = "false";
    const phone = "+97455512012";
    await seedCustomer({ phone_number: phone });

    const res = await send(phone);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe("CODE_SIGN_IN_OFF");
    expect(sendSMS).not.toHaveBeenCalled();
    expect((await verify(phone, "123456")).status).toBe(403);

    const config = await request(techApp).get("/api/config/public");
    expect(config.body.flags.code_sign_in).toBe(false);

    const login = await request(techApp)
      .post("/api/customers/login")
      .send({ phone_number: phone, password: "password123" });
    expect(login.status).toBe(200);
  });

  test("it is on unless switched off", async () => {
    const config = await request(techApp).get("/api/config/public");
    expect(config.body.flags.code_sign_in).toBe(true);
  });
});
