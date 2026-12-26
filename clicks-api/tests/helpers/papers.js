/** Shared by the job-papers and salary-advance suites. Every name, number and amount is made up. */
const request = require("supertest");
const crypto = require("crypto");
const { connectTestDb, disconnectTestDb, clearCollections } = require("./db");
const { listenServer, closeServer } = require("./socket");
const { seedCompletedJob, seedFinanceUser, seedSource, seedTechnician } = require("./seed");
const { technicianToken, bearer } = require("./tokens");
const { Job } = require("../../clicks-shared/models");
const registry = require("../../clicks-shared/services/countryRegistry");

const JPEG_HEAD = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);
/** A small file that starts like a real photo and is different every time. */
const jpeg = () => Buffer.concat([JPEG_HEAD, crypto.randomBytes(200)]);
const newId = () => `p${crypto.randomBytes(8).toString("hex")}`;
const today = () => new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
const dayFrom = (n) => new Date(Date.now() + 3 * 60 * 60 * 1000 + n * 86400000).toISOString().slice(0, 10);

/** Starts both servers on the test database. Call from beforeAll. */
async function startApps() {
  await connectTestDb();
  const { createTechAppWithSocket } = require("../../clicks-customer-tech-api/src/createApp");
  const { app: tech, server } = await createTechAppWithSocket();
  await listenServer(server);
  const admin = require("../../clicks-admin-api/src/createApp").createAdminApp();
  return {
    tech,
    admin,
    stop: async () => {
      await closeServer(server);
      await disconnectTestDb();
    },
  };
}

async function freshDb() {
  await clearCollections();
  registry.clearCountryCache();
  await registry.seedQatarCountry();
  registry.clearCountryCache();
}

async function financeAuth(admin, role = "operator") {
  const password = `papers-pass-${role}`;
  const user = await seedFinanceUser(password, { role });
  const res = await request(admin).post("/api/finance/auth/login").send({ email: user.email, password });
  expect(res.status).toBe(200);
  return { Authorization: `Bearer ${res.body.accessToken}` };
}

let seq = 0;
async function technician(overrides = {}) {
  seq += 1;
  const doc = await seedTechnician({ email: `papers-${Date.now()}-${seq}@test.local`, phone: `+9745${String(1000000 + seq)}`, ...overrides });
  return { doc, id: String(doc._id), auth: bearer(technicianToken(doc._id)) };
}

/** A completed, paid job. `set` goes over it. */
async function doneJob(tech, set = {}) {
  const job = await seedCompletedJob({ technician: tech.doc, source: await seedSource(`S${(seq += 1)}`), price: set.price || 200 });
  await Job.updateOne({ _id: job._id }, { $set: { payment_method: "cash", jobType: "Battery Replacement", issue: "Battery Replacement", ...set } });
  return Job.findById(job._id).lean();
}

const switchOn = async (admin, auth, body = {}) => {
  const res = await request(admin).put("/api/finance/papers/settings").set(auth).send({ enabled: true, start_day: dayFrom(-30), ...body });
  expect(res.status).toBe(200);
  return res.body.settings;
};

async function photo(app, tech, kind, { id = newId(), bytes = jpeg(), jobId } = {}) {
  let req = request(app).post("/api/technicians/papers/photos").set(tech.auth).field("client_id", id).field("kind", kind);
  if (jobId) req = req.field("job_id", String(jobId));
  const res = await req.attach("photo", bytes, { filename: "photo.jpg", contentType: "image/jpeg" });
  return { id, res };
}

const save = (app, tech, jobId, body) => request(app).put(`/api/technicians/papers/jobs/${jobId}`).set(tech.auth).send(body);

/** Both papers photographed and submitted, the way the app does it. */
async function submitJob(app, tech, job, extra = {}) {
  const card = await photo(app, tech, "job_card");
  const invoice = await photo(app, tech, "invoice");
  const papers = { job_card: { photo: card.id }, invoice: { photo: invoice.id }, ...(extra.papers || {}) };
  const { papers: _papers, ...rest } = extra;
  return save(app, tech, job._id, { bought: "no", battery_from: "van", ...rest, papers, submit: true });
}

module.exports = { request, jpeg, newId, today, dayFrom, startApps, freshDb, financeAuth, technician, doneJob, switchOn, photo, save, submitJob };
