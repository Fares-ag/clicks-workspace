const request = require("supertest");
const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const { technicianToken, bearer } = require("../helpers/tokens");
const { seedTechnician, seedCustomerJob } = require("../helpers/seed");
const { listenServer, closeServer } = require("../helpers/socket");
const { Notification } = require("../../clicks-shared/models");

let app;
let server;

/** The notification rows are written without being awaited; give them a moment. */
async function waitForRows(filter, count, ms = 3000) {
  const until = Date.now() + ms;
  for (;;) {
    const n = await Notification.countDocuments(filter);
    if (n >= count || Date.now() > until) return n;
    await new Promise((r) => setTimeout(r, 25));
  }
}

async function list(tech) {
  const res = await request(app)
    .get("/api/notifications/technician")
    .set(bearer(technicianToken(tech._id)));
  expect(res.status).toBe(200);
  return res.body;
}

beforeAll(async () => {
  await connectTestDb();
  // "Listed once" rests on the unique index on dedupe_key. Indexes are built
  // in the background after connecting, so wait for this one before testing.
  await Notification.init();
  const { createTechAppWithSocket } = require("../../clicks-customer-tech-api/src/createApp");
  ({ app, server } = await createTechAppWithSocket());
  await listenServer(server);
});

afterAll(async () => {
  await closeServer(server);
  await disconnectTestDb();
});

beforeEach(async () => {
  await clearCollections();
});

describe("technician notifications list", () => {
  test("is empty for a technician with no history", async () => {
    const tech = await seedTechnician();
    const body = await list(tech);
    expect(body.notifications).toEqual([]);
    expect(body.count).toBe(0);
  });

  test("an assigned job is listed once, however often the notify is repeated", async () => {
    const tech = await seedTechnician();
    const job = await seedCustomerJob({ technician: tech, jobStatus: "assigned" });
    const notify = app.get("notifyAssignedTechnician");

    await notify(job._id);
    await notify(job._id);
    const filter = { audience: "technician", technician_id: tech._id };
    expect(await waitForRows(filter, 1)).toBe(1);
    await new Promise((r) => setTimeout(r, 150));
    expect(await Notification.countDocuments(filter)).toBe(1);

    const body = await list(tech);
    expect(body.notifications).toHaveLength(1);
    expect(body.notifications[0]).toMatchObject({
      title: "New job",
      type: "job.assigned",
      read: false,
      job_id: String(job._id),
    });
    // What the job is shows once the technician accepts it (owner, 2 Dec
    // 2026): the row is listed before that, so it does not say.
    expect(body.notifications[0].body).not.toContain("Flat tire");
    expect(JSON.stringify(body.notifications[0])).not.toMatch(/flat tire/i);
    expect(body.count).toBe(1);
  });

  test("a cancelled job and a job given to someone else are listed, newest first", async () => {
    const tech = await seedTechnician();
    const job = await seedCustomerJob({ technician: tech, jobStatus: "accepted" });
    const other = await seedCustomerJob({ technician: tech, jobStatus: "accepted" });

    const cancelled = app.get("notifyTechnicianJobEvent");
    // The same cancel can be reported by the job service and by the admin API.
    await cancelled(String(tech._id), "jobCancelled", {
      job_id: String(job._id),
      status: "cancelled",
      reason: "Customer no longer needs help",
    });
    await cancelled(String(tech._id), "jobCancelled", {
      job_id: String(job._id),
      status: "cancelled",
    });
    const filter = { audience: "technician", technician_id: tech._id };
    expect(await waitForRows(filter, 1)).toBe(1);

    await app.get("notifyJobReassigned")(String(other._id), String(tech._id), {
      reason: "Closer technician",
    });
    expect(await waitForRows(filter, 2)).toBe(2);

    const body = await list(tech);
    expect(body.notifications.map((n) => n.title)).toEqual([
      "Job moved by the office",
      "Job cancelled",
    ]);
    expect(body.notifications[1].body).toBe("Reason: Customer no longer needs help");
    // Which job and why, in words (12 Dec 2026).
    expect(body.notifications[0].body).toBe(
      "The office moved the Flat tire job for Test Client to another technician. Reason: Closer technician."
    );
  });

  test("other events on the technician channel are not listed", async () => {
    const tech = await seedTechnician();
    await app.get("notifyTechnicianJobEvent")(String(tech._id), "jobUpdated", {
      job_id: "507f1f77bcf86cd799439011",
    });
    await new Promise((r) => setTimeout(r, 150));
    expect(await Notification.countDocuments({ audience: "technician" })).toBe(0);
  });

  test("unread count and mark-all-read are the technician's own", async () => {
    const tech = await seedTechnician();
    const other = await seedTechnician({ email: "other@test.local", phone: "+97455500002" });
    await Notification.create([
      { audience: "technician", technician_id: tech._id, type: "job.assigned", title: "New job" },
      { audience: "technician", technician_id: tech._id, type: "job.cancelled", title: "Job cancelled" },
      { audience: "technician", technician_id: other._id, type: "job.assigned", title: "New job" },
    ]);

    const count = await request(app)
      .get("/api/notifications/technician/unread-count")
      .set(bearer(technicianToken(tech._id)));
    expect(count.body.count).toBe(2);

    const mark = await request(app)
      .post("/api/notifications/technician/mark-all-read")
      .set(bearer(technicianToken(tech._id)))
      .send({});
    expect(mark.status).toBe(200);

    const after = await request(app)
      .get("/api/notifications/technician/unread-count")
      .set(bearer(technicianToken(tech._id)));
    expect(after.body.count).toBe(0);

    // The other technician's line is untouched and not visible to this one.
    expect((await list(other)).count).toBe(1);
    expect((await list(tech)).notifications).toHaveLength(2);
  });
});

describe("sign-up photo refused by the server", () => {
  test("a photo over the size limit answers 413 with a reason", async () => {
    const res = await request(app)
      .post("/api/technicians/register")
      .field("firstName", "Khalid")
      .attach("licenseFront", Buffer.alloc(6 * 1024 * 1024, 1), {
        filename: "license.jpg",
        contentType: "image/jpeg",
      });
    expect(res.status).toBe(413);
    expect(res.body.code).toBe("FILE_TOO_LARGE");
    expect(res.body.field).toBe("licenseFront");
    expect(res.body.error).toMatch(/too large/i);
  });

  test("a file that is not a photo answers 400 with a reason", async () => {
    const res = await request(app)
      .post("/api/technicians/register")
      .field("firstName", "Khalid")
      .attach("licenseFront", Buffer.from("not a photo"), {
        filename: "license.txt",
        contentType: "text/plain",
      });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("UNSUPPORTED_FILE_TYPE");
  });
});
