/** Paper photos in the private file storage, with a small stand-in bucket. Everything is made up. */
const http = require("http");
const h = require("../helpers/papers");
const { PaperPhoto } = require("../../clicks-shared/models");

const NAMES = ["ENDPOINT", "BUCKET", "ACCESS_KEY_ID", "SECRET_ACCESS_KEY", "URL_STYLE"].map((n) => `PHOTO_STORAGE_${n}`);
let apps;
let boss;
let tech;
let bucket;
let files;
let down;
let quiet;

beforeAll(async () => {
  apps = await h.startApps();
  bucket = http.createServer((req, res) => {
    const parts = [];
    req.on("data", (d) => parts.push(d));
    req.on("end", () => {
      if (down) return res.writeHead(503).end();
      if (!/^AWS4-HMAC-SHA256 Credential=test-key\//.test(req.headers.authorization || "")) return res.writeHead(403).end();
      if (req.method === "PUT") {
        files.set(req.url, { bytes: Buffer.concat(parts), type: req.headers["content-type"] });
        return res.writeHead(200).end();
      }
      const file = files.get(req.url);
      return file ? res.writeHead(200).end(file.bytes) : res.writeHead(404).end();
    });
  });
  await new Promise((done) => bucket.listen(0, "127.0.0.1", done));
});

afterAll(async () => {
  await new Promise((done) => {
    bucket.close(done);
    bucket.closeAllConnections();
  });
  await apps.stop();
});

beforeEach(async () => {
  files = new Map();
  down = false;
  quiet = jest.spyOn(console, "error").mockImplementation(() => {});
  const values = [`http://127.0.0.1:${bucket.address().port}`, "papers", "test-key", "test-secret", "path"];
  NAMES.forEach((name, i) => (process.env[name] = values[i]));
  await h.freshDb();
  boss = await h.financeAuth(apps.admin, "admin");
  tech = await h.technician();
  await h.switchOn(apps.admin, boss);
});

afterEach(() => {
  NAMES.forEach((name) => delete process.env[name]);
  quiet.mockRestore();
});

const openAs = (app, path, auth) => h.request(app).get(path).set(auth);
const mine = (id) => openAs(apps.tech, `/api/technicians/papers/photos/${id}`, tech.auth);
const row = (id) => PaperPhoto.findOne({ client_id: id }).select("+data").lean();

test("a photo goes to the storage, not the database, and the technician and finance can both open it", async () => {
  const bytes = h.jpeg();
  const { id, res } = await h.photo(apps.tech, tech, "job_card", { bytes });
  expect(res.status).toBe(201);
  const saved = await row(id);
  expect(saved.data).toBeUndefined();
  expect(saved.storage_key).toMatch(new RegExp(`^job-papers/QA/${tech.id}/${id}-[0-9a-f]{16}\\.jpeg$`));
  expect(files.get(`/papers/${saved.storage_key}`)).toEqual({ bytes, type: "image/jpeg" });

  const back = await mine(id);
  expect(back.status).toBe(200);
  expect(back.headers["content-type"]).toBe("image/jpeg");
  expect(Buffer.compare(back.body, bytes)).toBe(0);
  const finance = await openAs(apps.admin, `/api/finance/papers/photos/${saved._id}`, boss);
  expect(finance.status).toBe(200);
  expect(Buffer.compare(finance.body, bytes)).toBe(0);

  const stranger = await h.technician();
  expect((await openAs(apps.tech, `/api/technicians/papers/photos/${id}`, stranger.auth)).status).toBe(404);
  expect((await h.request(apps.tech).get(`/api/technicians/papers/photos/${id}`)).status).toBe(401);
});

test("sent twice is one photo and one file, and nothing about the storage reaches the phone", async () => {
  const first = await h.photo(apps.tech, tech, "invoice");
  const again = await h.photo(apps.tech, tech, "invoice", { id: first.id });
  expect(again.res.status).toBe(201);
  expect(files.size).toBe(1);
  expect(await PaperPhoto.countDocuments()).toBe(1);
  expect(JSON.stringify([first.res.body, again.res.body])).not.toMatch(/storage|job-papers/);
});

test("storage down while sending: the photo is kept in the database and still opens", async () => {
  down = true;
  const bytes = h.jpeg();
  const { id, res } = await h.photo(apps.tech, tech, "job_card", { bytes });
  expect(res.status).toBe(201);
  expect((await row(id)).storage_key).toBe("");
  const back = await mine(id);
  expect(back.status).toBe(200);
  expect(Buffer.compare(back.body, bytes)).toBe(0);
});

test("storage down while opening: says try again, and opens once it is back", async () => {
  const { id } = await h.photo(apps.tech, tech, "job_card");
  down = true;
  const refused = await mine(id);
  expect(refused.status).toBe(503);
  expect(refused.body.code).toBe("PHOTO_UNAVAILABLE");
  expect(refused.headers["cache-control"] || "").not.toMatch(/max-age=86400/);
  down = false;
  expect((await mine(id)).status).toBe(200);
});

test("photos saved in the database before the storage was set up still open, and a whole submission works", async () => {
  const endpoint = process.env.PHOTO_STORAGE_ENDPOINT;
  delete process.env.PHOTO_STORAGE_ENDPOINT;
  const old = await h.photo(apps.tech, tech, "job_card");
  expect((await row(old.id)).data).toBeTruthy();
  process.env.PHOTO_STORAGE_ENDPOINT = endpoint;
  expect((await mine(old.id)).status).toBe(200);

  const job = await h.doneJob(tech, { job_reference: "4823" });
  const sent = await h.submitJob(apps.tech, tech, job);
  expect(sent.status).toBe(200);
  expect(sent.body.papers.status).toBe("submitted");
  expect(files.size).toBe(2);
});
