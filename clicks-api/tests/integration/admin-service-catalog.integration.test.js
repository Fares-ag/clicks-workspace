/**
 * The app's Services tab, run from the admin (App Settings > Service
 * bookings): add a service, rename one, put them in order, give one a photo,
 * and the app is told; a booking of an added service becomes the job type
 * the admin chose.
 */
const request = require("supertest");
const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const { seedCustomer, seedAdmin, JOB_LAT, JOB_LNG } = require("../helpers/seed");
const { adminToken, customerToken, bearer } = require("../helpers/tokens");
const { Lead, Source } = require("../../clicks-shared/models");
const ServicePhoto = require("../../clicks-shared/models/ServicePhoto");
const { clearOpsSettingsCache } = require("../../clicks-shared/services/opsSettings");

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
    phone_number: `+9745520${String(1000 + seq)}`,
    email: `catalog-${seq}@test.local`,
  });
  return bearer(customerToken(customer._id));
}

function slot() {
  const d = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
  d.setUTCHours(7, 0, 0, 0);
  return d.toISOString();
}

const book = (auth, serviceType) =>
  request(techApp).post("/api/service-requests").set(auth).send({
    service_type: serviceType,
    timing: "scheduled",
    scheduled_for: slot(),
    latitude: JOB_LAT,
    longitude: JOB_LNG,
    skip_vehicle: true,
  });

async function setBooking(value) {
  const res = await request(adminApp)
    .put("/api/ops-settings")
    .set(admin())
    .send({ service_booking: value });
  clearOpsSettingsCache();
  return res;
}

const DETAILING = {
  type: "Engine Detailing",
  name_ar: "تنظيف المحرك",
  desc_en: "A clean engine bay",
  desc_ar: "تنظيف حجرة المحرك",
  group: "wash",
  job_type: "Car Wash",
};

/** The smallest bytes our check takes for a JPEG. */
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(60, 7)]);

const upload = (data, auth = admin()) =>
  request(adminApp).post("/api/ops-settings/service-photos").set(auth).send({ data });

describe("the admin runs the Services tab", () => {
  test("adds a service, renames and moves one, and the app is told in that order", async () => {
    const saved = await setBooking({
      services: [
        DETAILING,
        { type: "Oil Change", name_en: "Oil Service", name_ar: "خدمة الزيت" },
      ],
    });
    expect(saved.status).toBe(200);

    const config = await request(techApp).get("/api/config/public");
    const services = config.body.service_booking.services;
    // The two mentioned first, then every built-in service in its usual order.
    expect(services.map((s) => s.type).slice(0, 3)).toEqual([
      "Engine Detailing",
      "Oil Change",
      "Battery Change",
    ]);
    expect(services).toHaveLength(12);
    expect(services[0]).toMatchObject({
      enabled: true,
      allow_now: true,
      group: "wash",
      name_en: "Engine Detailing",
      name_ar: "تنظيف المحرك",
      desc_ar: "تنظيف حجرة المحرك",
      photo_url: null,
      custom: true,
    });
    expect(services[0].job_type).toBeUndefined();
    expect(services[1]).toMatchObject({ name_en: "Oil Service", name_ar: "خدمة الزيت", custom: false });
    // A built-in service the admin did not touch keeps the app's wording.
    expect(services.find((s) => s.type === "Punctured Tyre Repair")).toMatchObject({
      name_en: "Puncture Repair",
      name_ar: "بنشر",
      group: "maintenance",
    });
  });

  test("an added service can be booked, and its lead carries the chosen job type", async () => {
    await setBooking({ services: [DETAILING] });
    const auth = await newCustomer();
    const res = await book(auth, " engine detailing ");
    expect(res.status).toBe(201);
    expect(res.body.service_request.service_type).toBe("Engine Detailing");

    const lead = await Lead.findOne({ service_request_id: res.body.service_request.id }).lean();
    expect(lead.serviceType).toBe("Car Wash");

    const list = await request(adminApp).get("/api/leads").set(admin());
    if (list.status === 200) {
      const rows = list.body.leads || list.body.data || [];
      const row = rows.find((l) => String(l._id || l.lead_id) === String(lead._id));
      if (row) expect(row.suggestedJobType).toBe("Car Wash");
    }
  });

  test("an added service switched off cannot be booked", async () => {
    await setBooking({ services: [{ ...DETAILING, enabled: false }] });
    const res = await book(await newCustomer(), "Engine Detailing");
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("SERVICE_NOT_AVAILABLE");
  });

  test("the list is checked before it is saved", async () => {
    const cases = [
      [{ ...DETAILING, name_ar: "" }, "Arabic"],
      [{ ...DETAILING, job_type: undefined }, "job type"],
      [{ ...DETAILING, job_type: "Flying" }, "job type"],
      [{ ...DETAILING, group: "food" }, "group"],
      [{ ...DETAILING, type: "Tire Change" }, "already the name"],
      [{ ...DETAILING, type: "X!" }, "English name"],
      [{ ...DETAILING, photo: "nope" }, "photo"],
      [{ ...DETAILING, desc_en: "x".repeat(81) }, "longer than"],
    ];
    for (const [row, words] of cases) {
      const res = await setBooking({ services: [row] });
      expect(res.status).toBe(400);
      expect(res.body.code).toBe("INVALID_SERVICE_BOOKING");
      expect(res.body.message).toContain(words);
    }
    const twice = await setBooking({ services: [DETAILING, { ...DETAILING, type: "engine detailing" }] });
    expect(twice.status).toBe(400);
  });

  test("a built-in service cannot be removed, only switched off", async () => {
    await setBooking({ services: [DETAILING] });
    const config = await request(techApp).get("/api/config/public");
    const types = config.body.service_booking.services.map((s) => s.type);
    expect(types).toContain("Breakdown Vehicle");
    expect(types).toContain("Car Tinting");

    // Leaving the added one out removes it.
    await setBooking({ services: [{ type: "Battery Change" }] });
    const after = await request(techApp).get("/api/config/public");
    expect(after.body.service_booking.services.map((s) => s.type)).not.toContain("Engine Detailing");
  });

  test("the package editor offers the added services", async () => {
    await setBooking({ services: [DETAILING] });
    const meta = await request(adminApp).get("/api/subscription-plans/meta").set(admin());
    expect(meta.status).toBe(200);
    expect(meta.body.serviceTypes).toContain("Engine Detailing");
    expect(meta.body.serviceTypes).toContain("Punctured Tyre Repair");
  });

  test("the settings screen gets the job types and groups to choose from", async () => {
    const meta = await request(adminApp).get("/api/ops-settings/meta").set(admin());
    expect(meta.status).toBe(200);
    expect(meta.body.job_types).toContain("Car Wash");
    expect(meta.body.service_groups).toEqual(["maintenance", "wash", "other"]);
  });
});

describe("service photos", () => {
  test("an admin uploads one; both servers hand it out to anyone, kept for good", async () => {
    const up = await upload(`data:image/jpeg;base64,${JPEG.toString("base64")}`);
    expect(up.status).toBe(201);
    expect(up.body.content_type).toBe("image/jpeg");
    const { id } = up.body;

    for (const [app, path] of [
      [adminApp, `/api/ops-settings/service-photos/${id}`],
      [techApp, `/api/config/service-photos/${id}`],
    ]) {
      const res = await request(app).get(path).buffer(true);
      expect(res.status).toBe(200);
      expect(res.headers["content-type"]).toBe("image/jpeg");
      expect(res.headers["cache-control"]).toContain("immutable");
      expect(Buffer.compare(res.body, JPEG)).toBe(0);
    }

    await setBooking({ services: [{ type: "Car Tinting", photo: id }] });
    const config = await request(techApp).get("/api/config/public");
    const tinting = config.body.service_booking.services.find((s) => s.type === "Car Tinting");
    expect(tinting.photo_url).toBe(`/api/config/service-photos/${id}`);

    // Back to the app's own photo.
    await setBooking({ services: [{ type: "Car Tinting", photo: null }] });
    const again = await request(techApp).get("/api/config/public");
    expect(again.body.service_booking.services.find((s) => s.type === "Car Tinting").photo_url).toBeNull();
  });

  test("only images, not too large, and only from a signed-in admin", async () => {
    const text = await upload(Buffer.from("hello, this is not a picture").toString("base64"));
    expect(text.status).toBe(400);
    expect(text.body.code).toBe("PHOTO_TYPE");

    const big = Buffer.concat([JPEG, Buffer.alloc(520 * 1024, 1)]);
    const tooBig = await upload(big.toString("base64"));
    expect(tooBig.status).toBe(413);

    const anon = await request(adminApp)
      .post("/api/ops-settings/service-photos")
      .send({ data: JPEG.toString("base64") });
    expect(anon.status).toBe(401);

    const missing = await request(techApp).get("/api/config/service-photos/0123456789abcdef01234567");
    expect(missing.status).toBe(404);
    const junk = await request(techApp).get("/api/config/service-photos/..%2F..%2Fetc");
    expect(junk.status).toBe(404);
  });

  test("a photo no saved service uses is removed once it is a day old", async () => {
    const used = (await upload(JPEG.toString("base64"))).body.id;
    const stale = (await upload(JPEG.toString("base64"))).body.id;
    const fresh = (await upload(JPEG.toString("base64"))).body.id;
    const old = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
    await ServicePhoto.collection.updateMany({}, { $set: { createdAt: old } });
    await ServicePhoto.collection.updateOne(
      { _id: new (require("mongoose").Types.ObjectId)(fresh) },
      { $set: { createdAt: new Date() } }
    );

    await setBooking({ services: [{ type: "Oil Change", photo: used }] });
    // The clean-up runs after the answer; give it a moment.
    for (let i = 0; i < 20 && (await ServicePhoto.countDocuments()) > 2; i += 1) {
      await new Promise((r) => setTimeout(r, 25));
    }
    const left = (await ServicePhoto.find().select("_id").lean()).map((p) => String(p._id)).sort();
    expect(left).toEqual([used, fresh].sort());
    expect(left).not.toContain(stale);
  });
});
