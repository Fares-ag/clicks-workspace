/**
 * Scenario 69 / 73: the customer push must carry a `notification` block and
 * an `apns` alert block (iOS shows nothing for data-only pushes while the app
 * is backgrounded or closed), plus a per-job Android tag / iOS thread so one
 * job's notifications replace each other in the tray.
 *
 * fcmService is globally mocked in tests; the pure message builder is taken
 * from the real module.
 */
const fcm = jest.requireActual("../../clicks-customer-tech-api/src/services/fcmService");
const { CUSTOMER_EVENT_NAMES } = require("../../clicks-shared/constants/customerEvents");

const TOKEN = "t".repeat(120);
const JOB_A = "507f1f77bcf86cd799439a01";
const JOB_B = "507f1f77bcf86cd799439b02";

function build(event, data = {}, extra = {}) {
  const copy = fcm.customerPushCopyForEvent(event, data);
  return fcm.buildCustomerPushMessage(TOKEN, {
    event,
    type: event,
    title: copy.title,
    body: copy.body,
    job_id: data.job_id || "",
    sos_id: data.sos_id || "",
    notification_id: "n1",
    data,
    ...extra,
  });
}

test("customer push has notification + apns alert + android notification + data", () => {
  const msg = build("technicianArrived", { job_id: JOB_A, status: "arrived" });

  expect(msg.token).toBe(TOKEN);
  expect(msg.notification).toEqual({
    title: "Technician arrived",
    body: "Your technician has arrived at your location.",
  });

  expect(msg.apns.headers["apns-priority"]).toBe("10");
  expect(msg.apns.headers["apns-push-type"]).toBe("alert");
  const aps = msg.apns.payload.aps;
  expect(aps.alert).toEqual({ title: msg.notification.title, body: msg.notification.body });
  expect(aps.sound).toBe("default");
  expect(aps["content-available"]).toBe(1);
  expect(aps["thread-id"]).toBe(`job_${JOB_A}`);

  expect(msg.android.priority).toBe("high");
  expect(msg.android.notification.channelId).toBe("clicks_customer_channel");
  expect(msg.android.notification.tag).toBe(`job_${JOB_A}`);

  expect(msg.data).toMatchObject({
    event: "technicianArrived",
    type: "technicianArrived",
    job_id: JOB_A,
    notification_id: "n1",
    channelId: "clicks_customer_channel",
    status: "arrived",
  });
  for (const value of Object.values(msg.data)) {
    expect(typeof value).toBe("string");
  }
});

test("every notification of one job shares a tag / thread; different jobs do not", () => {
  const a1 = build("technicianEnRoute", { job_id: JOB_A });
  const a2 = build("jobCompleted", { job_id: JOB_A });
  const b1 = build("technicianEnRoute", { job_id: JOB_B });
  expect(a1.android.notification.tag).toBe(a2.android.notification.tag);
  expect(a1.apns.payload.aps["thread-id"]).toBe(a2.apns.payload.aps["thread-id"]);
  expect(a1.apns.headers["apns-collapse-id"]).toBe(a2.apns.headers["apns-collapse-id"]);
  expect(a1.android.notification.tag).not.toBe(b1.android.notification.tag);
});

test("an Arabic app gets Arabic on the lock screen; the data block keeps both languages", () => {
  const { customerCopyForEvent } = require("../../clicks-shared/constants/customerEvents");
  const copy = customerCopyForEvent("technicianEnRoute", { job_id: JOB_A });
  const push = {
    event: "technicianEnRoute",
    title: copy.title,
    body: copy.body,
    title_ar: copy.title_ar,
    body_ar: copy.body_ar,
    job_id: JOB_A,
    data: { job_id: JOB_A },
  };
  const ar = fcm.buildCustomerPushMessage(TOKEN, push, { language: "ar" });
  expect(ar.notification).toEqual({ title: copy.title_ar, body: copy.body_ar });
  expect(ar.apns.payload.aps.alert).toEqual({ title: copy.title_ar, body: copy.body_ar });
  expect(ar.data.title).toBe(copy.title);
  expect(ar.data.title_ar).toBe(copy.title_ar);

  // English, unknown or no language: English. Arabic asked for but no Arabic copy: English.
  for (const language of ["en", undefined, "fr"]) {
    expect(fcm.buildCustomerPushMessage(TOKEN, push, { language }).notification.title).toBe(copy.title);
  }
  const noArabic = fcm.buildCustomerPushMessage(TOKEN, { ...push, title_ar: "", body_ar: "" }, { language: "ar" });
  expect(noArabic.notification).toEqual({ title: copy.title, body: copy.body });
});

test("every event has Arabic copy", () => {
  const { customerCopyForEvent } = require("../../clicks-shared/constants/customerEvents");
  for (const event of CUSTOMER_EVENT_NAMES) {
    const copy = customerCopyForEvent(event, {});
    expect(copy.title_ar).toBeTruthy();
    expect(copy.body_ar).toBeTruthy();
  }
});

test("SOS-only events group by SOS id", () => {
  const msg = build("sosInCall", { sos_id: "507f1f77bcf86cd799439c03" });
  expect(msg.android.notification.tag).toBe("sos_507f1f77bcf86cd799439c03");
  expect(msg.apns.payload.aps["thread-id"]).toBe("sos_507f1f77bcf86cd799439c03");
});

test("object payload fields are dropped from FCM data (string-only, under 4 KB)", () => {
  const msg = build("paymentConfirmed", {
    job_id: JOB_A,
    amount: 150,
    receipt: { lines: new Array(200).fill("x") },
  });
  expect(msg.data.receipt).toBeUndefined();
  expect(msg.data.amount).toBe("150");
  expect(msg.notification.body).toMatch(/QAR 150\.00/);
  expect(Buffer.byteLength(JSON.stringify(msg))).toBeLessThan(4096);
});

test("every catalogued customer event is pushable and has copy", () => {
  for (const event of CUSTOMER_EVENT_NAMES) {
    expect(fcm.CUSTOMER_PUSH_EVENTS.has(event)).toBe(true);
    const copy = fcm.customerPushCopyForEvent(event, {});
    expect(copy.title).toBeTruthy();
    expect(copy.body).toBeTruthy();
  }
  // High-frequency location updates never push.
  expect(fcm.CUSTOMER_PUSH_EVENTS.has("locationUpdate")).toBe(false);
});

test("sendCustomerPush sends the built message (firebase mocked)", async () => {
  jest.resetModules();
  const send = jest.fn(async () => "msg-id");
  jest.doMock("firebase-admin", () => ({
    apps: [],
    app: () => {
      throw new Error("no app");
    },
    initializeApp: () => ({ messaging: () => ({ send }) }),
    credential: { cert: () => ({}) },
  }), { virtual: true });
  process.env.FIREBASE_CUSTOMER_SERVICE_ACCOUNT_JSON = JSON.stringify({ project_id: "t" });
  try {
    const real = jest.requireActual("../../clicks-customer-tech-api/src/services/fcmService");
    const ok = await real.sendCustomerPush(TOKEN, {
      event: "jobOnHold",
      title: "Your job is paused",
      body: "Our team paused your job: parts",
      job_id: JOB_A,
      data: { job_id: JOB_A, hold_reason: "parts" },
    });
    expect(ok).toBe(true);
    const sent = send.mock.calls[0][0];
    expect(sent.notification.title).toBe("Your job is paused");
    expect(sent.apns.payload.aps.alert.body).toBe("Our team paused your job: parts");
    expect(sent.android.notification.tag).toBe(`job_${JOB_A}`);
    expect(sent.data.hold_reason).toBe("parts");

    // A customer whose app is in Arabic: the phone shows the Arabic text.
    await real.sendCustomerPush(
      { _id: "507f1f77bcf86cd799439c03", fcm_token: TOKEN, app_language: "ar" },
      {
        event: "technicianArrived",
        title: "Technician arrived",
        body: "Your technician has arrived at your location.",
        title_ar: "وصل الفني",
        body_ar: "وصل الفني إلى موقعك.",
        job_id: JOB_A,
        data: { job_id: JOB_A },
      }
    );
    const arabic = send.mock.calls[1][0];
    expect(arabic.notification).toEqual({ title: "وصل الفني", body: "وصل الفني إلى موقعك." });
    expect(arabic.data.title).toBe("Technician arrived");
  } finally {
    delete process.env.FIREBASE_CUSTOMER_SERVICE_ACCOUNT_JSON;
    jest.dontMock("firebase-admin");
  }
});

describe("technician pushes (firebase mocked)", () => {
  async function withTechnicianFirebase(fn) {
    jest.resetModules();
    const send = jest.fn(async () => "msg-id");
    jest.doMock(
      "firebase-admin",
      () => ({
        apps: [],
        initializeApp: () => ({}),
        credential: { cert: () => ({}) },
        messaging: () => ({ send }),
      }),
      { virtual: true }
    );
    process.env.FIREBASE_SERVICE_ACCOUNT_JSON = JSON.stringify({ project_id: "t" });
    try {
      const real = jest.requireActual("../../clicks-customer-tech-api/src/services/fcmService");
      await fn(real, send);
    } finally {
      delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
      jest.dontMock("firebase-admin");
    }
  }

  test("job reassigned is posted on the job-updates channel, at normal priority, without the alarm", async () => {
    await withTechnicianFirebase(async (real, send) => {
      const ok = await real.sendJobReassignedPush(
        { fcm_token: TOKEN },
        { job_id: JOB_A, reason: "closer_technician" }
      );
      expect(ok).toBe(true);
      const sent = send.mock.calls[0][0];
      expect(sent.notification).toEqual({
        title: "Job reassigned",
        body: "This job was moved to another technician.",
      });
      expect(sent.android.notification.channelId).toBe("clicks_job_updates_v1");
      expect(sent.android.notification.priority).toBe("default");
      expect(sent.android.notification.sound).toBeUndefined();
      expect(JSON.stringify(sent)).not.toMatch(/job_urgent/);
      expect(sent.data).toMatchObject({ type: "job_reassigned", job_id: JOB_A });
    });
  });

  test("job cancelled is a data-only push, high priority", async () => {
    await withTechnicianFirebase(async (real, send) => {
      const ok = await real.sendJobCancelledPush({ fcm_token: TOKEN }, { job_id: JOB_B });
      expect(ok).toBe(true);
      const sent = send.mock.calls[0][0];
      expect(sent.token).toBe(TOKEN);
      expect(sent.notification).toBeUndefined();
      expect(sent.android.notification).toBeUndefined();
      expect(sent.android.priority).toBe("high");
      expect(sent.data).toEqual({ type: "job_cancelled", job_id: JOB_B });
      // iOS wakes the app for a data-only push only as a background push.
      expect(sent.apns.headers["apns-push-type"]).toBe("background");
      expect(sent.apns.payload.aps).toEqual({ "content-available": 1 });

      // No token, or no job: nothing is sent.
      expect(await real.sendJobCancelledPush({}, { job_id: JOB_B })).toBe(false);
      expect(await real.sendJobCancelledPush({ fcm_token: TOKEN }, {})).toBe(false);
      expect(send).toHaveBeenCalledTimes(1);
    });
  });

  test("a failed cancel push is reported, not thrown", async () => {
    await withTechnicianFirebase(async (real, send) => {
      send.mockImplementationOnce(async () => {
        throw Object.assign(new Error("unavailable"), { code: "messaging/unavailable" });
      });
      await expect(
        real.sendJobCancelledPush({ fcm_token: TOKEN }, { job_id: JOB_B })
      ).resolves.toBe(false);
    });
  });

  test("job assigned carries assigned_at as an ISO string", async () => {
    await withTechnicianFirebase(async (real, send) => {
      const at = new Date("2026-11-28T09:15:00.000Z");
      await real.sendJobAssignedPush(
        { fcm_token: TOKEN },
        { type: "job_assigned", job_id: JOB_A, issue: "Flat tire", assigned_at: at }
      );
      await real.sendJobAssignedPush(
        { fcm_token: TOKEN },
        { type: "job_assigned", job_id: JOB_A, issue: "Flat tire", assigned_at: at.toISOString() }
      );
      expect(send.mock.calls[0][0].data.assigned_at).toBe("2026-11-28T09:15:00.000Z");
      expect(send.mock.calls[1][0].data.assigned_at).toBe("2026-11-28T09:15:00.000Z");
      // The new-job alarm itself is unchanged.
      expect(send.mock.calls[0][0].android.notification.channelId).toBe("clicks_job_urgent_v5");
    });
  });

  test("the new-job alert does not say what the job is (owner, 2 Dec 2026)", async () => {
    await withTechnicianFirebase(async (real, send) => {
      await real.sendJobAssignedPush(
        { fcm_token: TOKEN },
        { type: "job_assigned", job_id: JOB_A, issue: "Flat tire", jobType: "Flat Tire" }
      );
      const sent = send.mock.calls[0][0];
      expect(sent.notification).toEqual({
        title: "New job assigned",
        body: "Accept the job to see what it is.",
      });
      expect(sent.apns.payload.aps.alert.body).toBe("Accept the job to see what it is.");
      // Apps up to 1.2.9 write their alarm from `issue`: it carries the
      // same sentence, never the job's issue.
      expect(sent.data.issue).toBe("Accept the job to see what it is.");
      expect(JSON.stringify(sent)).not.toMatch(/flat tire/i);
    });
  });
});
