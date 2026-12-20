/**
 * Sanad Parts, step 3: the public store website's API (19 Dec 2026).
 *
 *  - the shop's front page facts: categories with their lowest price, fees,
 *    fitting times, and the shop's licence details;
 *  - browsing by car shows only what fits that car (and never a car it was
 *    returned from), by tyre size, by brand, on sale, sorted;
 *  - a product page names the other sellers of the same part;
 *  - pictures are served one at a time as images;
 *  - sign-in is a phone number and a texted code: hashed, used once, five
 *    guesses, never another country's number;
 *  - a cart with two sellers becomes two orders; fitting needs a fitting time
 *    and a part that fits the car; the last one in stock goes to one buyer;
 *  - customers see their own orders only, without the pickup code or Sanad's
 *    share, and can cancel until the part is ready.
 * Every person, company and part here is made up.
 */
const request = require("supertest");

const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const { seedAdmin } = require("../helpers/seed");
const models = require("../../clicks-shared/models");
const registry = require("../../clicks-shared/services/countryRegistry");
const { runInCountryScope } = require("../../clicks-shared/utils/countryContext");
const shopOrders = require("../../clicks-shared/services/shopOrders");
const store = require("../../clicks-admin-api/src/controllers/storeController");

const { ShopOrder, ShopProduct, ShopSeller, ShopSignInCode, VehicleMake, VehicleModel } = models;

let app;
let texts = [];
const PHONE = "+97455123456";
// A 1x1 PNG.
const PIXEL = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

async function world() {
  const toyota = await VehicleMake.create({ makeName: "Toyota", isActive: true });
  const nissan = await VehicleMake.create({ makeName: "Nissan", isActive: true });
  const lc = await VehicleModel.create({ makeId: toyota._id, modelName: "Land Cruiser", isActive: true, yearFrom: 2008, yearTo: 2024 });
  const camry = await VehicleModel.create({ makeId: toyota._id, modelName: "Camry", isActive: true });
  const patrol = await VehicleModel.create({ makeId: nissan._id, modelName: "Patrol", isActive: true });
  const row = (make, model, yearFrom = null, yearTo = null) => ({
    makeId: make._id,
    modelId: model._id,
    makeName: make.makeName,
    modelName: model.modelName,
    yearFrom,
    yearTo,
  });

  const rayyan = await ShopSeller.create({ name: "Rayyan Auto Parts", nameAr: "الريان لقطع الغيار", phone: "+97444110000", hasCourier: true, status: "active" });
  const doha = await ShopSeller.create({ name: "Doha Tyre House", phone: "+97444220000", hasCourier: true, status: "active" });
  const paused = await ShopSeller.create({ name: "Closed Garage", status: "paused" });

  const live = { status: "live" };
  const p = {};
  p.lcBattery = await ShopProduct.create({
    ...live,
    seller_id: rayyan._id,
    category: "battery",
    name: "Varta 100Ah",
    brand: "Varta",
    partNumber: "SH-100 MF",
    price: 520,
    salePrice: 480,
    stock: 4,
    warrantyMonths: 18,
    photos: [PIXEL, PIXEL],
    specs: { Capacity: "100Ah" },
    fitmentMode: "cars",
    fits: [row(toyota, lc, 2010, 2020)],
    soldCount: 9,
  });
  // The same battery from another seller, its part number written another way.
  p.lcBatteryOther = await ShopProduct.create({
    ...live,
    seller_id: doha._id,
    category: "battery",
    name: "Varta 100Ah (Doha)",
    brand: "Varta",
    partNumber: "sh100mf",
    price: 505,
    stock: 2,
    fitmentMode: "cars",
    fits: [row(toyota, lc, 2010, 2020)],
  });
  p.patrolBattery = await ShopProduct.create({
    ...live,
    seller_id: rayyan._id,
    category: "battery",
    name: "Bosch 90Ah",
    brand: "Bosch",
    partNumber: "B-90",
    price: 450,
    stock: 3,
    fitmentMode: "cars",
    fits: [row(nissan, patrol)],
  });
  // Fits every Toyota on paper, but was returned from a Land Cruiser as a wrong fit.
  p.returned = await ShopProduct.create({
    ...live,
    seller_id: rayyan._id,
    category: "battery",
    name: "Amaron 70Ah",
    brand: "Amaron",
    price: 300,
    stock: 3,
    fitmentMode: "cars",
    fits: [row(toyota, lc), row(toyota, camry)],
    excluded: [row(toyota, lc)],
  });
  p.oil = await ShopProduct.create({ ...live, seller_id: rayyan._id, category: "oil", name: "Mobil 1 5W-30", brand: "Mobil", price: 210, stock: 10, fitmentMode: "universal", soldCount: 20 });
  p.tyre = await ShopProduct.create({
    ...live,
    seller_id: doha._id,
    category: "tyre",
    name: "Michelin LTX 265/65 R17",
    brand: "Michelin",
    price: 690,
    stock: 8,
    fitmentMode: "tyre_size",
    specs: { width: "265", profile: "65", rim: "17" },
  });
  // The admin's demo sheet wrote the keys with capitals.
  p.tyreCaps = await ShopProduct.create({
    ...live,
    seller_id: rayyan._id,
    category: "tyre",
    name: "Bridgestone Dueler 265/65 R17",
    brand: "Bridgestone",
    price: 640,
    stock: 4,
    fitmentMode: "tyre_size",
    specs: { Width: "265", Profile: "65", Rim: "17" },
  });
  p.tyreOther = await ShopProduct.create({ ...live, seller_id: doha._id, category: "tyre", name: "Yokohama 265/60 R18", brand: "Yokohama", price: 720, stock: 4, fitmentMode: "tyre_size", specs: { width: "265", profile: "60", rim: "18" } });
  // Never shown: sold out, not approved yet, a paused seller.
  await ShopProduct.create({ ...live, seller_id: rayyan._id, category: "oil", name: "Sold out oil", price: 100, stock: 0, fitmentMode: "universal" });
  await ShopProduct.create({ status: "pending", seller_id: rayyan._id, category: "oil", name: "Waiting oil", price: 100, stock: 5, fitmentMode: "universal" });
  await ShopProduct.create({ ...live, seller_id: paused._id, category: "oil", name: "Paused seller oil", price: 90, stock: 5, fitmentMode: "universal" });

  return { toyota, nissan, lc, camry, patrol, rayyan, doha, paused, p };
}

const lcCar = (w, year = 2015) => ({ makeId: String(w.toyota._id), modelId: String(w.lc._id), year });
const names = (res) => res.body.products.map((x) => x.name).sort();

async function signIn(phone = PHONE) {
  const sent = await request(app).post("/api/store/auth/code").send({ phone, lang: "en" });
  expect(sent.status).toBe(200);
  const code = texts.at(-1).code;
  const res = await request(app).post("/api/store/auth/verify").send({ phone, code });
  expect(res.status).toBe(200);
  return { Authorization: `Bearer ${res.body.token}` };
}

async function firstSlot() {
  const meta = await request(app).get("/api/store/meta");
  const day = meta.body.slots[0];
  return { date: day.date, ...day.windows[0] };
}

beforeAll(async () => {
  await connectTestDb();
  app = require("../../clicks-admin-api/src/createApp").createAdminApp();
  app.set("sendShopCodeText", async (msg) => {
    texts.push(msg);
  });
});

afterAll(async () => {
  await disconnectTestDb();
});

beforeEach(async () => {
  await clearCollections();
  await seedAdmin();
  if (registry.resetCache) registry.resetCache();
  texts = [];
});

describe("front page facts", () => {
  test("categories with their lowest price, the fees, fitting times and the shop's details", async () => {
    await world();
    const res = await request(app).get("/api/store/meta");
    expect(res.status).toBe(200);
    expect(res.body.market).toMatchObject({ code: "QA", currency: "QAR", callingCode: "+974" });
    const battery = res.body.categories.find((c) => c.key === "battery");
    // Varta 480 (on sale), Doha 505, Bosch 450, Amaron 300: from 300.
    expect(battery).toMatchObject({ count: 4, fromPrice: 300, fittingFee: 60 });
    const oil = res.body.categories.find((c) => c.key === "oil");
    expect(oil).toMatchObject({ count: 1, fromPrice: 210, fittingFee: 80 });
    expect(res.body.categories.find((c) => c.key === "tyre")).toMatchObject({ fittingFee: 25, fittingPerUnit: true });
    expect(res.body.deliveryFee).toBe(25);
    expect(res.body.slots.length).toBeGreaterThanOrEqual(3);
    for (const day of res.body.slots) {
      expect(day.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(day.windows.length).toBeGreaterThan(0);
    }
    expect(res.body.store).toHaveProperty("licenceNumber");
  });

  test("today's fitting times start at least two hours ahead, in the market's own time", () => {
    // 15:30 in Doha (12:30 UTC): 16:00 is too soon; 18:00 and 20:00 remain.
    const slots = store.fittingSlots("Asia/Qatar", new Date("2026-12-19T12:30:00Z"));
    expect(slots[0]).toEqual({ date: "2026-12-19", windows: [{ from: "18:00", to: "20:00" }, { from: "20:00", to: "22:00" }] });
    expect(slots[1].date).toBe("2026-12-20");
    expect(slots[1].windows).toHaveLength(5);
    // 21:00 in Doha: nothing left today.
    const late = store.fittingSlots("Asia/Qatar", new Date("2026-12-19T18:00:00Z"));
    expect(late[0].date).toBe("2026-12-20");
  });

  test("a market the shop is not open in is refused", async () => {
    const res = await request(app).get("/api/store/meta").set("X-Market", "ZZ");
    expect(res.status).toBe(404);
    expect(res.body.code).toBe("NO_MARKET");
  });
});

describe("browsing", () => {
  test("a car sees only what fits it, and never a part returned from it", async () => {
    const w = await world();
    const res = await request(app).get("/api/store/products").query(lcCar(w));
    expect(res.status).toBe(200);
    expect(names(res)).toEqual(
      ["Bridgestone Dueler 265/65 R17", "Michelin LTX 265/65 R17", "Mobil 1 5W-30", "Varta 100Ah", "Varta 100Ah (Doha)", "Yokohama 265/60 R18"].sort()
    );
    const varta = res.body.products.find((x) => x.name === "Varta 100Ah");
    expect(varta).toMatchObject({ price: 480, wasPrice: 520, fitsCar: true, fewLeft: 4, photoCount: 2, fittingFee: 60, warrantyMonths: 18 });
    expect(varta.seller).toMatchObject({ name: "Rayyan Auto Parts", nameAr: "الريان لقطع الغيار" });
    // What the customer never sees.
    for (const key of ["photos", "commissionPct", "stock", "seller_id", "excluded"]) expect(varta).not.toHaveProperty(key);
    expect(res.body.sellerCount).toBe(2);

    // The years count: a 2009 Land Cruiser is outside the Varta's 2010-2020.
    const older = await request(app).get("/api/store/products").query({ ...lcCar(w, 2009), category: "battery" });
    expect(names(older)).toEqual([]);
    // The Camry still gets the Amaron.
    const camry = await request(app).get("/api/store/products").query({ makeId: String(w.toyota._id), modelId: String(w.camry._id), category: "battery" });
    expect(names(camry)).toEqual(["Amaron 70Ah"]);
  });

  test("by tyre size, whichever way the size keys were written", async () => {
    await world();
    const res = await request(app).get("/api/store/products").query({ tyre: "265/65R17" });
    expect(names(res)).toEqual(["Bridgestone Dueler 265/65 R17", "Michelin LTX 265/65 R17"]);
    expect(res.body.products[0].tyreSize).toMatch(/^265\/65 R17$/);
    expect(store.parseTyreSize("265 65 17")).toEqual({ width: "265", profile: "65", rim: "17" });
    expect(store.parseTyreSize("abc")).toBeNull();
  });

  test("category, brand, on sale, search and sorting", async () => {
    await world();
    const cheap = await request(app).get("/api/store/products").query({ category: "battery", sort: "price" });
    expect(cheap.body.products.map((x) => x.price)).toEqual([300, 450, 480, 505]);
    // Brands are counted without the brand filter, so ticking one keeps the others.
    const varta = await request(app).get("/api/store/products").query({ category: "battery", brand: "Varta" });
    expect(varta.body.total).toBe(2);
    expect(varta.body.brands.map((b) => b.name).sort()).toEqual(["Amaron", "Bosch", "Varta"]);
    const sale = await request(app).get("/api/store/products").query({ sale: "1" });
    expect(names(sale)).toEqual(["Varta 100Ah"]);
    const search = await request(app).get("/api/store/products").query({ q: "mobil" });
    expect(names(search)).toEqual(["Mobil 1 5W-30"]);
    // A search with regex characters is plain text.
    const odd = await request(app).get("/api/store/products").query({ q: "(.*" });
    expect(odd.status).toBe(200);
    expect(odd.body.total).toBe(0);
    const paged = await request(app).get("/api/store/products").query({ limit: 2, page: 2, sort: "price" });
    expect(paged.body.products).toHaveLength(2);
    expect(paged.body.total).toBe(8);
  });

  test("a product page names the other sellers of the same part, cheapest first", async () => {
    const w = await world();
    const res = await request(app).get(`/api/store/products/${w.p.lcBattery._id}`).query(lcCar(w));
    expect(res.status).toBe(200);
    expect(res.body.product).toMatchObject({ name: "Varta 100Ah", specs: { Capacity: "100Ah" }, fitsCar: true });
    expect(res.body.product.fits).toEqual([{ make: "Toyota", model: "Land Cruiser", yearFrom: 2010, yearTo: 2020 }]);
    expect(res.body.others.map((o) => [o.name, o.price, o.seller.name])).toEqual([["Varta 100Ah (Doha)", 505, "Doha Tyre House"]]);
    // "You may also need": other kinds that fit the same car.
    expect(res.body.also.map((o) => o.category)).not.toContain("battery");
    expect(res.body.also.map((o) => o.name)).toContain("Mobil 1 5W-30");
    expect(res.body.deliveryFee).toBe(25);

    const pausedOil = await ShopProduct.findOne({ name: "Paused seller oil" });
    expect((await request(app).get(`/api/store/products/${pausedOil._id}`)).status).toBe(404);
    expect((await request(app).get("/api/store/products/not-an-id")).status).toBe(404);
  });

  test("pictures come one at a time, as images", async () => {
    const w = await world();
    const pic = await request(app).get(`/api/store/products/${w.p.lcBattery._id}/photos/1`);
    expect(pic.status).toBe(200);
    expect(pic.headers["content-type"]).toBe("image/png");
    expect(pic.headers["cache-control"]).toMatch(/public/);
    expect(pic.body.length).toBeGreaterThan(50);
    expect((await request(app).get(`/api/store/products/${w.p.lcBattery._id}/photos/2`)).status).toBe(404);
    const waiting = await ShopProduct.findOne({ name: "Waiting oil" });
    await ShopProduct.updateOne({ _id: waiting._id }, { $set: { photos: [PIXEL] } });
    expect((await request(app).get(`/api/store/products/${waiting._id}/photos/0`)).status).toBe(404);
  });

  test("another market's parts never show here", async () => {
    await world();
    await runInCountryScope("EG", async () => {
      const s = await ShopSeller.create({ name: "Cairo Parts", status: "active" });
      await ShopProduct.create({ seller_id: s._id, category: "oil", name: "Cairo oil", price: 900, stock: 2, fitmentMode: "universal", status: "live" });
    });
    const res = await request(app).get("/api/store/products").query({ category: "oil" });
    expect(names(res)).toEqual(["Mobil 1 5W-30"]);
  });
});

describe("sign-in by text code", () => {
  test("a code is texted, works once, and is stored only as a hash", async () => {
    const sent = await request(app).post("/api/store/auth/code").send({ phone: "5512 3456", lang: "ar" });
    expect(sent.status).toBe(200);
    expect(sent.body).toMatchObject({ sent: true, phone: PHONE, minutes: 10 });
    expect(texts).toHaveLength(1);
    expect(texts[0]).toMatchObject({ to: PHONE, lang: "ar" });
    expect(texts[0].code).toMatch(/^\d{6}$/);
    const row = await ShopSignInCode.findOne({ phone: PHONE }).lean();
    expect(row.codeHash).not.toContain(texts[0].code);

    const ok = await request(app).post("/api/store/auth/verify").send({ phone: PHONE, code: texts[0].code });
    expect(ok.status).toBe(200);
    expect(ok.body.token).toBeTruthy();
    expect(ok.body.last).toBeNull();
    const again = await request(app).post("/api/store/auth/verify").send({ phone: PHONE, code: texts[0].code });
    expect(again.status).toBe(400);
    expect(again.body.code).toBe("WRONG_CODE");
  });

  test("five wrong guesses, even all at once, end the code", async () => {
    await request(app).post("/api/store/auth/code").send({ phone: PHONE });
    const right = texts[0].code;
    const wrong = right === "000000" ? "111111" : "000000";
    const guesses = await Promise.all(
      Array.from({ length: 7 }, () => request(app).post("/api/store/auth/verify").send({ phone: PHONE, code: wrong }))
    );
    expect(guesses.every((g) => g.status === 400)).toBe(true);
    const late = await request(app).post("/api/store/auth/verify").send({ phone: PHONE, code: right });
    expect(late.status).toBe(400);
    expect(await ShopSignInCode.countDocuments()).toBe(0);
  });

  test("another country's number, a junk number, or an object is refused", async () => {
    for (const phone of ["+201001234567", "12", { $gt: "" }]) {
      const res = await request(app).post("/api/store/auth/code").send({ phone });
      expect(res.status).toBe(400);
    }
    expect(texts).toHaveLength(0);
    const bad = await request(app).post("/api/store/auth/verify").send({ phone: PHONE, code: { $ne: "1" } });
    expect(bad.status).toBe(400);
  });

  test("a text that cannot be sent leaves no code behind", async () => {
    app.set("sendShopCodeText", async () => {
      throw new Error("provider down");
    });
    try {
      const res = await request(app).post("/api/store/auth/code").send({ phone: PHONE });
      expect(res.status).toBe(502);
      expect(await ShopSignInCode.countDocuments()).toBe(0);
    } finally {
      app.set("sendShopCodeText", async (msg) => {
        texts.push(msg);
      });
    }
  });

  test("ordering needs a sign-in, and a staff or other-market token is not one", async () => {
    expect((await request(app).get("/api/store/orders")).status).toBe(401);
    const { adminToken, bearer } = require("../helpers/tokens");
    expect((await request(app).get("/api/store/orders").set(bearer(adminToken("Super Admin")))).status).toBe(401);
    const qa = await signIn();
    const eg = await request(app).get("/api/store/orders").set(qa).set("X-Market", "EG");
    expect([401, 404]).toContain(eg.status);
  });
});

describe("orders", () => {
  test("a cart with two sellers becomes two orders, priced from the shop", async () => {
    const w = await world();
    const auth = await signIn();
    const slot = await firstSlot();
    const res = await request(app)
      .post("/api/store/orders")
      .set(auth)
      .send({
        name: "Maryam Example",
        car: lcCar(w),
        address: { zone: "38", street: "870", building: "14", text: "Al Sadd" },
        slot,
        groups: [
          { sellerId: String(w.rayyan._id), mode: "fitting", items: [{ productId: String(w.p.lcBattery._id), qty: 1 }] },
          { sellerId: String(w.doha._id), mode: "delivery", items: [{ productId: String(w.p.tyre._id), qty: 4 }] },
        ],
      });
    expect(res.status).toBe(201);
    expect(res.body.orders).toHaveLength(2);
    const [fit, deliver] = res.body.orders;
    // 480 + 60 fitting + 25 delivery.
    expect(fit).toMatchObject({ mode: "fitting", status: "new", totals: { parts: 480, fitting: 60, delivery: 25, total: 565 }, payment: { method: "cash_to_technician" }, slot, canCancel: true });
    expect(fit.car).toEqual({ make: "Toyota", model: "Land Cruiser", year: 2015 });
    // 4 x 690 + 25 delivery.
    expect(deliver).toMatchObject({ mode: "delivery", totals: { parts: 2760, fitting: 0, total: 2785 }, payment: { method: "cash_on_delivery" }, slot: null });
    expect(deliver.seller).toMatchObject({ name: "Doha Tyre House", phone: "+97444220000" });
    for (const o of res.body.orders) {
      expect(o).not.toHaveProperty("pickupCode");
      expect(o.totals).not.toHaveProperty("commission");
      expect(o.totals).not.toHaveProperty("sellerPayout");
    }
    const saved = await ShopOrder.find().lean();
    expect(saved.map((o) => o.source)).toEqual(["website", "website"]);
    expect(saved[0].customer).toMatchObject({ name: "Maryam Example", phone: PHONE });
    expect((await ShopProduct.findById(w.p.tyre._id)).stock).toBe(4);
    expect((await ShopProduct.findById(w.p.lcBattery._id)).stock).toBe(3);

    // The next sign-in fills the checkout in.
    const sent = await request(app).post("/api/store/auth/code").send({ phone: PHONE });
    expect(sent.status).toBe(200);
    const back = await request(app).post("/api/store/auth/verify").send({ phone: PHONE, code: texts.at(-1).code });
    expect(back.body.last).toMatchObject({ name: "Maryam Example", address: { zone: "38", street: "870", building: "14" } });
  });

  test("fitting needs the car, a fitting time offered, and a part that fits", async () => {
    const w = await world();
    const auth = await signIn();
    const slot = await firstSlot();
    const body = (over = {}) => ({
      name: "Maryam Example",
      car: lcCar(w),
      address: { text: "Al Sadd, Doha" },
      slot,
      groups: [{ sellerId: String(w.rayyan._id), mode: "fitting", items: [{ productId: String(w.p.lcBattery._id) }] }],
      ...over,
    });
    const noCar = await request(app).post("/api/store/orders").set(auth).send(body({ car: null }));
    expect(noCar.body.code).toBe("NO_CAR");
    const badSlot = await request(app).post("/api/store/orders").set(auth).send(body({ slot: { date: "2020-01-01", from: "09:00", to: "11:00" } }));
    expect(badSlot.body.code).toBe("BAD_SLOT");
    const misfit = await request(app)
      .post("/api/store/orders")
      .set(auth)
      .send(body({ groups: [{ sellerId: String(w.rayyan._id), mode: "fitting", items: [{ productId: String(w.p.patrolBattery._id) }] }] }));
    expect(misfit.status).toBe(400);
    expect(misfit.body.code).toBe("NOT_FOR_YOUR_CAR");
    const noAddress = await request(app).post("/api/store/orders").set(auth).send(body({ address: { zone: "38" } }));
    expect(noAddress.body.code).toBe("NO_ADDRESS");
    // A part sent under the wrong seller is refused, not moved.
    const mixed = await request(app)
      .post("/api/store/orders")
      .set(auth)
      .send(body({ groups: [{ sellerId: String(w.doha._id), mode: "delivery", items: [{ productId: String(w.p.lcBattery._id) }] }] }));
    expect(mixed.status).toBe(400);
    expect(await ShopOrder.countDocuments()).toBe(0);
    expect((await ShopProduct.findById(w.p.lcBattery._id)).stock).toBe(4);
  });

  test("the last one in stock goes to one buyer; the other gets a clear answer", async () => {
    const w = await world();
    await ShopProduct.updateOne({ _id: w.p.oil._id }, { $set: { stock: 1 } });
    const a = await signIn("+97455000001");
    const b = await signIn("+97455000002");
    const order = (auth) =>
      request(app)
        .post("/api/store/orders")
        .set(auth)
        .send({ name: "Buyer", address: { text: "Doha" }, groups: [{ sellerId: String(w.rayyan._id), mode: "delivery", items: [{ productId: String(w.p.oil._id) }] }] });
    const results = await Promise.all([order(a), order(b)]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(results.find((r) => r.status === 409).body.code).toBe("OUT_OF_STOCK");
    expect((await ShopProduct.findById(w.p.oil._id)).stock).toBe(0);
    expect(await ShopOrder.countDocuments()).toBe(1);
  });

  test("a checkout is all or nothing: a sold-out second seller takes the first order back", async () => {
    const w = await world();
    const auth = await signIn();
    await ShopProduct.updateOne({ _id: w.p.tyre._id }, { $set: { stock: 1 } });
    const res = await request(app)
      .post("/api/store/orders")
      .set(auth)
      .send({
        name: "Maryam Example",
        address: { text: "Doha" },
        groups: [
          { sellerId: String(w.rayyan._id), mode: "delivery", items: [{ productId: String(w.p.oil._id), qty: 2 }] },
          { sellerId: String(w.doha._id), mode: "delivery", items: [{ productId: String(w.p.tyre._id), qty: 4 }] },
        ],
      });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("OUT_OF_STOCK");
    const first = await ShopOrder.findOne().lean();
    expect(first.status).toBe("cancelled");
    expect((await ShopProduct.findById(w.p.oil._id)).stock).toBe(10);
    expect((await ShopProduct.findById(w.p.tyre._id)).stock).toBe(1);
  });

  test("customers see only their own orders, and can cancel until the part is ready", async () => {
    const w = await world();
    const mine = await signIn();
    const theirs = await signIn("+97455999999");
    const place = (auth, product, seller) =>
      request(app)
        .post("/api/store/orders")
        .set(auth)
        .send({ name: "Someone", address: { text: "Doha" }, groups: [{ sellerId: String(seller._id), mode: "delivery", items: [{ productId: String(product._id) }] }] });
    const one = (await place(mine, w.p.oil, w.rayyan)).body.orders[0];
    const two = (await place(mine, w.p.tyre, w.doha)).body.orders[0];
    const other = (await place(theirs, w.p.oil, w.rayyan)).body.orders[0];

    const list = await request(app).get("/api/store/orders").set(mine);
    expect(list.body.orders.map((o) => o.number).sort()).toEqual([one.number, two.number].sort());
    expect((await request(app).get(`/api/store/orders/${other.number}`).set(mine)).status).toBe(404);
    const read = await request(app).get(`/api/store/orders/${one.number.toLowerCase()}`).set(mine);
    expect(read.status).toBe(200);
    expect(read.body.order.steps.map((s) => s.status)).toEqual(["new", "preparing", "ready", "out_for_delivery", "delivered"]);
    expect(read.body.order.steps[0].at).toBeTruthy();

    const cancelled = await request(app).post(`/api/store/orders/${one.number}/cancel`).set(mine);
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.order).toMatchObject({ status: "cancelled", canCancel: false, cancellation: { by: "customer", fee: 0 } });
    // Two oils were taken (mine, theirs); one came back.
    expect((await ShopProduct.findById(w.p.oil._id)).stock).toBe(9);

    // Once the seller has it ready, the customer calls instead.
    const order = await ShopOrder.findOne({ number: two.number });
    await shopOrders.moveStatus(order, "ready", { kind: "seller" });
    const tooLate = await request(app).post(`/api/store/orders/${two.number}/cancel`).set(mine);
    expect(tooLate.status).toBe(409);
    expect(tooLate.body.code).toBe("TOO_LATE");
    expect((await request(app).post(`/api/store/orders/${other.number}/cancel`).set(mine)).status).toBe(404);
  });
});

describe("the text itself (technician API)", () => {
  const { codeText } = require("../../clicks-customer-tech-api/src/routes/shopTextRoutes");

  test("English and Arabic, the code always in 0-9", () => {
    expect(codeText("123456", "en")).toBe("Your Sanad Parts sign-in code is: 123456. Valid for 10 minutes. Do not share it.");
    const ar = codeText("123456", "ar");
    expect(ar).toContain("123456");
    expect(ar).toContain("سند");
    process.env.SMS_ARABIC = "false";
    try {
      expect(codeText("123456", "ar")).toMatch(/^Your Sanad Parts/);
    } finally {
      delete process.env.SMS_ARABIC;
    }
  });

  test("the route sends only with the internal secret", async () => {
    const { createTechApp } = require("../../clicks-customer-tech-api/src/createApp");
    const { app: techApp } = createTechApp({ checkRedis: false });
    const sent = [];
    techApp.set("sendSms", async (to, text) => sent.push({ to, text }));
    const refused = await request(techApp).post("/api/internal/shop-code-text").send({ to: PHONE, code: "123456" });
    expect(refused.status).toBe(401);
    const bad = await request(techApp)
      .post("/api/internal/shop-code-text")
      .set("x-internal-secret", process.env.INTERNAL_API_SECRET)
      .send({ to: PHONE, code: "hello" });
    expect(bad.status).toBe(400);
    const ok = await request(techApp)
      .post("/api/internal/shop-code-text")
      .set("x-internal-secret", process.env.INTERNAL_API_SECRET)
      .send({ to: PHONE, code: "123456", lang: "en" });
    expect(ok.status).toBe(200);
    expect(sent).toEqual([{ to: PHONE, text: codeText("123456", "en") }]);
  });
});
