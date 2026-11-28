// The code's text message follows the customer's language.
// It was English only; an Arabic-speaking customer got "Your ... code is".
const request = require("supertest");
const { OTPVerification } = require("../../clicks-shared/models");
const { sendSMS } = require("../../clicks-customer-tech-api/src/services/smsService");
const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const { seedCustomer } = require("../helpers/seed");

let techApp;

beforeAll(async () => {
  await connectTestDb();
  ({ app: techApp } = require("../../clicks-customer-tech-api/src/createApp").createTechApp());
});

afterAll(async () => {
  delete process.env.SMS_ARABIC;
  await disconnectTestDb();
});

beforeEach(async () => {
  await clearCollections();
  sendSMS.mockReset();
  sendSMS.mockResolvedValue({ ok: true });
  delete process.env.SMS_ARABIC;
});

const post = (path, body, language) => {
  const req = request(techApp).post(path);
  if (language) req.set("Accept-Language", language);
  return req.send(body);
};
const lastText = () => sendSMS.mock.calls[sendSMS.mock.calls.length - 1][1];

describe("A code's text message is written in the customer's language", () => {
  test("sign-in from the app in Arabic: Arabic text, the code itself in 0-9", async () => {
    const phone = "+97455513001";
    await seedCustomer({ phone_number: phone });
    const res = await post("/api/customers/login/otp/send", { phone_number: phone }, "ar");
    expect(res.status).toBe(200);

    const { otp } = await OTPVerification.findOne({ phone, purpose: "login" });
    expect(lastText()).toBe(`رمز الدخول إلى سند: ${otp}. صالح لمدة ١٠ دقائق.`);
    expect(otp).toMatch(/^[0-9]{6}$/);
  });

  test("sign-in from the app in English: English text", async () => {
    const phone = "+97455513002";
    await seedCustomer({ phone_number: phone, app_language: "ar" });
    await post("/api/customers/login/otp/send", { phone_number: phone }, "en");
    expect(lastText()).toMatch(/^Your Sanad sign-in code is: \d{6}\. Valid for 10 minutes\.$/);
  });

  test("an older app (no language sent): the language saved on the account", async () => {
    const arabic = "+97455513003";
    const english = "+97455513004";
    await seedCustomer({ phone_number: arabic, app_language: "ar" });
    await seedCustomer({ phone_number: english, email: "other@test.local" });

    await post("/api/customers/login/otp/send", { phone_number: arabic });
    expect(lastText()).toMatch(/^رمز الدخول إلى سند: \d{6}\./);

    await post("/api/customers/login/otp/send", { phone_number: english });
    expect(lastText()).toMatch(/^Your Sanad sign-in code is/);
  });

  test("sign-up and password reset in Arabic", async () => {
    await post("/api/customers/otp/send", { phone_number: "+97455513005" }, "ar-QA");
    expect(lastText()).toMatch(/^رمز التسجيل في سند: \d{6}\. صالح لمدة ١٠ دقائق\.$/);

    const phone = "+97455513006";
    await seedCustomer({ phone_number: phone });
    await post("/api/customers/forgot-password", { phone_number: phone }, "ar");
    expect(lastText()).toMatch(/^رمز إعادة تعيين كلمة المرور في سند: \d{6}\./);
  });

  test("the provider refuses the Arabic text: the code is sent in English instead", async () => {
    const phone = "+97455513007";
    await seedCustomer({ phone_number: phone });
    sendSMS.mockRejectedValueOnce(new Error("SMSala rejected send: invalid encoding"));

    const res = await post("/api/customers/login/otp/send", { phone_number: phone }, "ar");
    expect(res.status).toBe(200);
    expect(sendSMS).toHaveBeenCalledTimes(2);
    expect(sendSMS.mock.calls[0][1]).toMatch(/^رمز الدخول/);
    expect(sendSMS.mock.calls[1][1]).toMatch(/^Your Sanad sign-in code is/);
    // The same code in both.
    const { otp } = await OTPVerification.findOne({ phone, purpose: "login" });
    expect(sendSMS.mock.calls[0][1]).toContain(otp);
    expect(sendSMS.mock.calls[1][1]).toContain(otp);
  });

  test("an English message that fails is still a failure (no second try)", async () => {
    const phone = "+97455513008";
    await seedCustomer({ phone_number: phone });
    sendSMS.mockRejectedValueOnce(new Error("SMSala rejected send: no balance"));
    const res = await post("/api/customers/login/otp/send", { phone_number: phone }, "en");
    expect(res.status).toBe(502);
    expect(res.body.code).toBe("SMS_SEND_FAILED");
    expect(sendSMS).toHaveBeenCalledTimes(1);
  });

  test("SMS_ARABIC=false keeps every message in English", async () => {
    process.env.SMS_ARABIC = "false";
    const phone = "+97455513009";
    await seedCustomer({ phone_number: phone, app_language: "ar" });
    await post("/api/customers/login/otp/send", { phone_number: phone }, "ar");
    expect(lastText()).toMatch(/^Your Sanad sign-in code is/);
  });
});

describe("How the message is handed to SMSala", () => {
  const real = jest.requireActual("../../clicks-customer-tech-api/src/services/smsService");
  const saved = {};
  let sent;

  beforeEach(() => {
    for (const k of ["SMS_PROVIDER", "SMSALA_API_TOKEN", "SMSALA_MESSAGE_ENCODING", "SMSALA_UNICODE_ENCODING"]) {
      saved[k] = process.env[k];
    }
    process.env.SMS_PROVIDER = "smsala";
    process.env.SMSALA_API_TOKEN = "test-token";
    delete process.env.SMSALA_MESSAGE_ENCODING;
    delete process.env.SMSALA_UNICODE_ENCODING;
    sent = [];
    saved.fetch = global.fetch;
    global.fetch = async (_url, opts) => {
      sent.push(JSON.parse(opts.body)[0]);
      return { ok: true, status: 200, text: async () => JSON.stringify([{ Status: "Success" }]) };
    };
  });

  afterEach(() => {
    global.fetch = saved.fetch;
    for (const k of ["SMS_PROVIDER", "SMSALA_API_TOKEN", "SMSALA_MESSAGE_ENCODING", "SMSALA_UNICODE_ENCODING"]) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  });

  test("Arabic goes as UCS2 (8), plain English as ASCII (1)", async () => {
    await real.sendSMS("+97455513010", "رمز الدخول إلى سند: 123456. صالح لمدة ١٠ دقائق.");
    await real.sendSMS("+97455513010", "Your Sanad sign-in code is: 123456. Valid for 10 minutes.");
    expect(sent[0].messageEncoding).toBe("8");
    expect(sent[0].messageText).toBe("رمز الدخول إلى سند: 123456. صالح لمدة ١٠ دقائق.");
    expect(sent[1].messageEncoding).toBe("1");
    expect(sent[0].destinationAddress).toBe("97455513010");
  });
});
