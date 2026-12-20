/**
 * Sanad Parts, step 1: the shop backbone and its admin API (19 Dec 2026).
 *
 *  - the settings row is made with the starting figures and every figure
 *    can be changed; the margin follows the canvas formula;
 *  - a seller, its logins, and a product that goes pending → live;
 *  - a pasted car sheet is matched to our car list, with a suggestion for a typo;
 *  - an order is priced from the products and the settings at the time it
 *    is placed: parts, our share, fitting, delivery;
 *  - a seller that is late lands on the attention list and the order can be
 *    sent to another seller that has the same part;
 *  - a claim holds the seller's payout; a refund ends it;
 *  - a cancellation after pickup carries the fee;
 *  - another market's shop is invisible from this one.
 * Every person, company and part here is made up.
 */
const request = require("supertest");

const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const { adminToken, bearer } = require("../helpers/tokens");
const { seedAdmin } = require("../helpers/seed");
const models = require("../../clicks-shared/models");
const registry = require("../../clicks-shared/services/countryRegistry");
const { runInCountryScope } = require("../../clicks-shared/utils/countryContext");
const shopOrders = require("../../clicks-shared/services/shopOrders");
const shopSettings = require("../../clicks-shared/services/shopSettings");
const fitment = require("../../clicks-shared/services/shopFitment");

const { ShopOrder, ShopProduct, ShopSeller, ShopSellerUser, ShopSettings, VehicleMake, VehicleModel, Country } = models;

let app;
let seq = 0;
const admin = () => bearer(adminToken("Super Admin"));
const dispatcher = () => bearer(adminToken("Job Dispatcher", "507f1f77bcf86cd799439022"));

async function makeSeller(body = {}) {
  seq += 1;
  const res = await request(app)
    .post("/api/shop/sellers")
    .set(admin())
    .send({ name: `Parts House ${seq}`, phone: "+97455500000", categories: ["battery", "tyre"], hasCourier: true, ...body });
  expect(res.status).toBe(201);
  return res.body.seller;
}

async function makeProduct(seller, body = {}) {
  seq += 1;
  const res = await request(app)
    .post("/api/shop/products")
    .set(admin())
    .send({ seller_id: seller.id, category: "battery", name: `Battery ${seq}`, partNumber: `BAT-${seq}`, price: 395, stock: 5, fitmentMode: "universal", ...body });
  expect(res.status).toBe(201);
  return res.body.product;
}

async function cars() {
  const toyota = await VehicleMake.create({ makeName: "Toyota", isActive: true });
  const nissan = await VehicleMake.create({ makeName: "Nissan", isActive: true });
  const lc = await VehicleModel.create({ makeId: toyota._id, modelName: "Land Cruiser", isActive: true, yearFrom: 2008, yearTo: 2024 });
  const camry = await VehicleModel.create({ makeId: toyota._id, modelName: "Camry", isActive: true });
  const patrol = await VehicleModel.create({ makeId: nissan._id, modelName: "Patrol", isActive: true });
  return { toyota, nissan, lc, camry, patrol };
}

async function placeOrder(seller, product, body = {}) {
  const res = await request(app)
    .post("/api/shop/orders")
    .set(admin())
    .send({
      seller_id: seller.id,
      items: [{ product_id: product.id, qty: 1 }],
      mode: "fitting",
      customer: { name: "Maryam Example", phone: "+97455123456" },
      address: { text: "Al Sadd, Doha", zone: "38" },
      ...body,
    });
  return res;
}

beforeAll(async () => {
  await connectTestDb();
  app = require("../../clicks-admin-api/src/createApp").createAdminApp();
});

afterAll(async () => {
  await disconnectTestDb();
});

beforeEach(async () => {
  await clearCollections();
  await seedAdmin();
  if (registry.resetCache) registry.resetCache();
});

describe("settings", () => {
  test("the first read makes the row with the starting figures", async () => {
    const res = await request(app).get("/api/shop/settings").set(admin());
    expect(res.status).toBe(200);
    const { settings, example } = res.body;
    expect(settings.commissionPct).toBe(10);
    expect(settings.deliveryFee).toBe(25);
    expect(settings.categories.battery).toMatchObject({ sharePct: 10, fittingFee: 60 });
    expect(settings.categories.tyre).toMatchObject({ sharePct: 8, fittingFee: 25 });
    expect(settings.categories.oil).toMatchObject({ sharePct: 12, fittingFee: 80 });
    expect(settings.costs).toMatchObject({ cardFeePct: 2.5, technicianPerFitting: 40, deliveryToUs: 20, supportPerOrder: 5 });
    expect(settings.rules).toMatchObject({ remindSellerAfterMin: 20, moveOrderAfterMin: 45, holdPayoutWhileClaim: true });
    expect(settings.cars.yearFrom).toBe(2005);
    // The canvas example: a QAR 395 battery with fitting, paid in cash.
    // 39.5 commission + (25 − 20) delivery + (60 − 40) fitting − 5 support = 59.5
    expect(example.commission).toBe(39.5);
    expect(example.customerPays).toBe(480);
    expect(example.total).toBe(59.5);
    expect(await ShopSettings.countDocuments()).toBe(1);
  });

  test("a card payment takes the card fee off the margin", () => {
    const settings = { commissionPct: 10, categories: { battery: { sharePct: 10, fittingFee: 60 } }, deliveryFee: 25, costs: { cardFeePct: 2.5, technicianPerFitting: 40, deliveryToUs: 20, supportPerOrder: 5 } };
    const m = shopSettings.computeMargin(settings, { price: 395, category: "battery", withFitting: true, paidByCard: true });
    expect(m.cardFee).toBe(12); // 2.5% of 480
    expect(m.total).toBe(47.5);
    const d = shopSettings.computeMargin(settings, { price: 395, category: "battery", withFitting: false });
    expect(d.fittingFee).toBe(0);
    expect(d.total).toBe(39.5); // 39.5 + 5 − 5
  });

  test("every figure can be changed, and a bad one is refused", async () => {
    const res = await request(app)
      .put("/api/shop/settings")
      .set(admin())
      .send({ commissionPct: 12, deliveryFee: 30, categories: { tyre: { sharePct: 9, fittingFee: 30 } }, costs: { technicianPerFitting: 45 }, rules: { moveOrderAfterMin: 60, cancellationFee: 50 }, cars: { yearFrom: 2000 } });
    expect(res.status).toBe(200);
    expect(res.body.settings).toMatchObject({ commissionPct: 12, deliveryFee: 30 });
    expect(res.body.settings.categories.tyre).toMatchObject({ sharePct: 9, fittingFee: 30 });
    expect(res.body.settings.categories.battery).toMatchObject({ sharePct: 10, fittingFee: 60 });
    expect(res.body.settings.costs.technicianPerFitting).toBe(45);
    expect(res.body.settings.rules).toMatchObject({ moveOrderAfterMin: 60, cancellationFee: 50 });
    expect(res.body.settings.cars.yearFrom).toBe(2000);

    const bad = await request(app).put("/api/shop/settings").set(admin()).send({ commissionPct: 140 });
    expect(bad.status).toBe(400);
    expect(bad.body.code).toBe("BAD_PERCENT");
  });

  test("the preview shows the margin for typed figures without saving", async () => {
    const res = await request(app).post("/api/shop/settings/preview").set(admin()).send({ price: 500, category: "tyre", qty: 4, settings: { categories: { tyre: { sharePct: 10 } } } });
    expect(res.status).toBe(200);
    // 4 tyres × 500 = 2000 parts, 10% = 200; fitting 25 × 4 = 100 − 40; delivery 25 − 20; − 5
    expect(res.body.margin.parts).toBe(2000);
    expect(res.body.margin.commission).toBe(200);
    expect(res.body.margin.fittingFee).toBe(100);
    expect(res.body.margin.total).toBe(260);
    const saved = await ShopSettings.findOne({});
    expect(saved.categories.tyre.sharePct).toBe(8);
  });

  test("only full admins reach the shop", async () => {
    await seedAdmin({ _id: "507f1f77bcf86cd799439022", role: "Job Dispatcher" });
    const res = await request(app).get("/api/shop/settings").set(dispatcher());
    expect(res.status).toBe(403);
  });
});

describe("sellers and products", () => {
  test("a seller is added, given a login, and its product goes pending → live", async () => {
    const seller = await makeSeller({ commissionPct: 7 });
    expect(seller.status).toBe("new");
    expect(seller.commissionPct).toBe(7);

    const login = await request(app).post(`/api/shop/sellers/${seller.id}/users`).set(admin()).send({ name: "Omar Example", email: "Omar@Parts.test", password: "parts-pass-123", role: "owner" });
    expect(login.status).toBe(201);
    expect(login.body.user.email).toBe("omar@parts.test");
    const stored = await ShopSellerUser.findOne({ email: "omar@parts.test" }).select("+password");
    expect(stored.password).not.toBe("parts-pass-123");

    const short = await request(app).post(`/api/shop/sellers/${seller.id}/users`).set(admin()).send({ name: "X", email: "x@parts.test", password: "short" });
    expect(short.status).toBe(400);

    const product = await makeProduct(seller, { status: "pending" });
    expect(product.status).toBe("pending");
    const list = await request(app).get("/api/shop/products?status=pending").set(admin());
    expect(list.body.pendingCount).toBe(1);

    const refused = await request(app).post(`/api/shop/products/${product.id}/status`).set(admin()).send({ action: "reject" });
    expect(refused.status).toBe(400);
    const approved = await request(app).post(`/api/shop/products/${product.id}/status`).set(admin()).send({ action: "approve" });
    expect(approved.status).toBe(200);
    expect(approved.body.product.status).toBe("live");
    expect(approved.body.product.approvedAt).toBeTruthy();

    const detail = await request(app).get(`/api/shop/sellers/${seller.id}`).set(admin());
    expect(detail.status).toBe(200);
    expect(detail.body.users).toHaveLength(1);
    expect(detail.body.products).toHaveLength(1);
  });

  test("a pasted car sheet is matched, and a typo gets a suggestion", async () => {
    const { toyota, lc } = await cars();
    const seller = await makeSeller();
    const sheet = "Make, Model, Years\nToyota, Land Cruiser, 2016-2021\nToyota, Land Cruser, 2010\nHonda, Civic, 2015\nToyota, Camry, twenty";
    const check = await request(app).post("/api/shop/products/check-sheet").set(admin()).send({ sheet });
    expect(check.status).toBe(200);
    expect(check.body.matched).toBe(1);
    expect(check.body.fits[0]).toMatchObject({ makeId: String(toyota._id), modelId: String(lc._id), makeName: "Toyota", modelName: "Land Cruiser", yearFrom: 2016, yearTo: 2021 });
    expect(check.body.unmatched).toHaveLength(3);
    expect(check.body.unmatched[0]).toMatchObject({ reason: "model", suggestion: "Toyota Land Cruiser?" });
    expect(check.body.unmatched[1]).toMatchObject({ reason: "make", suggestion: null });
    expect(check.body.unmatched[2].reason).toBe("years");

    const product = await makeProduct(seller, { fitmentMode: "cars", sheet });
    expect(product.fits).toHaveLength(1);
    expect(product.unmatchedRows).toHaveLength(3);
    expect(product.unmatchedRows[0]).toContain("Land Cruiser?");

    // The fit rule: inside the years, yes; outside, no; another model, no.
    const row = await ShopProduct.findById(product.id).lean();
    expect(fitment.productFitsCar(row, { makeId: toyota._id, modelId: lc._id, year: 2018 })).toBe(true);
    expect(fitment.productFitsCar(row, { makeId: toyota._id, modelId: lc._id, year: 2012 })).toBe(false);
  });

  test("the car list shows a model's own years, else the shop's range", async () => {
    const { lc, camry } = await cars();
    const res = await request(app).get("/api/shop/cars").set(admin());
    expect(res.status).toBe(200);
    const toyota = res.body.makes.find((m) => m.name === "Toyota");
    const lcRow = toyota.models.find((m) => m.id === String(lc._id));
    const camryRow = toyota.models.find((m) => m.id === String(camry._id));
    expect(lcRow.years[0]).toBe(2024);
    expect(lcRow.years[lcRow.years.length - 1]).toBe(2008);
    expect(camryRow.years[camryRow.years.length - 1]).toBe(2005);

    const years = await request(app).patch(`/api/shop/cars/models/${camry._id}/years`).set(admin()).send({ yearFrom: 2012, yearTo: 2020 });
    expect(years.status).toBe(200);
    expect(years.body.model).toMatchObject({ yearFrom: 2012, yearTo: 2020 });

    const imported = await request(app).post("/api/shop/cars/import").set(admin()).send({ sheet: "Toyota, Corolla, 2014-2024\nKia, Sportage, 2016+\nToyota, Camry, 2000-2025" });
    expect(imported.status).toBe(200);
    expect(imported.body).toMatchObject({ addedMakes: 1, addedModels: 2, updatedYears: 0 });
    expect(await VehicleModel.countDocuments({ modelName: "Corolla" })).toBe(1);
  });
});

describe("orders", () => {
  test("an order is priced from the products and the settings when it is placed", async () => {
    const seller = await makeSeller();
    const battery = await makeProduct(seller, { price: 395 });
    const res = await placeOrder(seller, battery);
    expect(res.status).toBe(201);
    const { order } = res.body;
    expect(order.number).toMatch(/^SH-\d{4}$/);
    expect(order.status).toBe("new");
    expect(order.mode).toBe("fitting");
    expect(order.totals).toEqual({ parts: 395, fitting: 60, delivery: 25, total: 480, commission: 39.5, sellerPayout: 355.5 });
    expect(order.payment).toMatchObject({ method: "cash_to_technician", status: "unpaid" });
    expect(order.payout.status).toBe("pending");
    expect(order.pickupCode).toHaveLength(6);
    expect(order.items[0]).toMatchObject({ commissionPct: 10, fittingFee: 60, qty: 1 });

    // Stock went down, and the seller became active.
    expect((await ShopProduct.findById(battery.id)).stock).toBe(4);
    expect((await ShopSeller.findById(seller.id)).status).toBe("active");

    // A later change of the settings leaves the placed order as it was.
    await request(app).put("/api/shop/settings").set(admin()).send({ deliveryFee: 40 });
    const again = await request(app).get(`/api/shop/orders/${order.id}`).set(admin());
    expect(again.body.order.totals.delivery).toBe(25);
  });

  test("a seller's own share and four tyres delivered by courier", async () => {
    const seller = await makeSeller({ commissionPct: 5 });
    const tyre = await makeProduct(seller, { category: "tyre", name: "Tyre 265/65 R17", price: 450, stock: 8 });
    const res = await placeOrder(seller, tyre, { mode: "delivery", items: [{ product_id: tyre.id, qty: 4 }] });
    expect(res.status).toBe(201);
    const { order } = res.body;
    // 4 × 450 = 1800; 5% = 90; no fitting; delivery 25.
    expect(order.totals).toEqual({ parts: 1800, fitting: 0, delivery: 25, total: 1825, commission: 90, sellerPayout: 1710 });
    expect(order.payment.method).toBe("cash_on_delivery");
    expect(order.payout.status).toBe("none");

    const tooMany = await placeOrder(seller, tyre, { items: [{ product_id: tyre.id, qty: 5 }] });
    expect(tooMany.status).toBe(409);
    expect(tooMany.body.code).toBe("OUT_OF_STOCK");
  });

  test("the order walks its steps and refuses a skipped one", async () => {
    const seller = await makeSeller();
    const battery = await makeProduct(seller);
    const { body } = await placeOrder(seller, battery);
    const act = (action, extra = {}) => request(app).post(`/api/shop/orders/${body.order.id}/actions`).set(admin()).send({ action, ...extra });

    const skipped = await act("status", { to: "fitted" });
    expect(skipped.status).toBe(409);
    expect((await act("status", { to: "ready" })).body.order.status).toBe("ready");
    expect((await act("status", { to: "collected" })).body.order.status).toBe("collected");
    const fitted = await act("status", { to: "fitted" });
    expect(fitted.body.order.status).toBe("fitted");
    expect(fitted.body.order.payment).toMatchObject({ status: "paid", heldBy: "technician" });
    const done = await act("status", { to: "completed" });
    expect(done.body.order.events.map((e) => e.status)).toEqual(["new", "ready", "collected", "fitted", "completed"]);

    const paid = await act("mark_payout_paid", { reference: "TRF-1" });
    expect(paid.body.order.payout).toMatchObject({ status: "paid", reference: "TRF-1" });
  });

  test("a late seller lands on the attention list and the order moves to another seller", async () => {
    const first = await makeSeller({ name: "Slow Parts" });
    const second = await makeSeller({ name: "Quick Parts" });
    const slow = await makeProduct(first, { partNumber: "BAT-70AH", price: 395 });
    const quick = await makeProduct(second, { partNumber: "BAT-70AH", price: 410, stock: 2 });
    const { body } = await placeOrder(first, slow);

    // Nothing is late yet.
    let attention = await request(app).get("/api/shop/attention").set(admin());
    expect(attention.body.total).toBe(0);

    // 46 minutes pass. Two pages ask at the same moment: the order is marked late once.
    await ShopOrder.updateOne({ _id: body.order.id }, { $set: { readyBy: new Date(Date.now() - 60 * 1000) } });
    const both = await Promise.all([request(app).get("/api/shop/attention").set(admin()), request(app).get("/api/shop/attention").set(admin())]);
    attention = both[0];
    expect(both[1].body.total).toBe(1);
    expect(attention.body.total).toBe(1);
    const lateNotes = (await ShopOrder.findById(body.order.id)).events.filter((e) => e.note.startsWith("Late"));
    expect(lateNotes).toHaveLength(1);
    expect(attention.body.groups.late[0].number).toBe(body.order.number);

    const detail = await request(app).get(`/api/shop/orders/${body.order.id}`).set(admin());
    expect(detail.body.alternatives).toEqual([expect.objectContaining({ sellerId: second.id, sellerName: "Quick Parts", price: 410 })]);

    const moved = await request(app).post(`/api/shop/orders/${body.order.id}/actions`).set(admin()).send({ action: "move_seller", sellerId: second.id });
    expect(moved.status).toBe(200);
    expect(moved.body.order.seller_id).toBe(second.id);
    expect(moved.body.order.sellerName).toBe("Quick Parts");
    expect(moved.body.order.movedFrom).toBe(first.id);
    expect(moved.body.order.totals.parts).toBe(410);
    expect(moved.body.order.attention).toBeNull();
    expect((await ShopProduct.findById(slow.id)).stock).toBe(5);
    expect((await ShopProduct.findById(quick.id)).stock).toBe(1);

    attention = await request(app).get("/api/shop/attention").set(admin());
    expect(attention.body.total).toBe(0);
  });

  test("a wrong part hides the product for that car", async () => {
    const { toyota, lc } = await cars();
    const seller = await makeSeller();
    const battery = await makeProduct(seller, { fitmentMode: "cars", fits: [{ makeId: String(toyota._id), modelId: String(lc._id) }] });
    const { body } = await placeOrder(seller, battery, { car: { makeId: String(toyota._id), modelId: String(lc._id), makeName: "Toyota", modelName: "Land Cruiser", year: 2016 } });
    const act = (action, extra = {}) => request(app).post(`/api/shop/orders/${body.order.id}/actions`).set(admin()).send({ action, ...extra });
    await act("status", { to: "ready" });
    await act("status", { to: "collected" });
    const wrong = await act("wrong_part", { note: "Terminals the other way round" });
    expect(wrong.status).toBe(200);
    expect(wrong.body.order.attention.kind).toBe("wrong_part");
    const row = await ShopProduct.findById(battery.id).lean();
    expect(row.excluded).toHaveLength(1);
    expect(row.returnCount).toBe(1);
    expect(fitment.productFitsCar(row, { makeId: toyota._id, modelId: lc._id, year: 2016 })).toBe(false);
    expect(fitment.productFitsCar(row, { makeId: toyota._id, modelId: lc._id, year: 2019 })).toBe(true);
  });

  test("a claim holds the payout; a refund ends it", async () => {
    const seller = await makeSeller();
    const battery = await makeProduct(seller);
    const { body } = await placeOrder(seller, battery);
    const act = (action, extra = {}) => request(app).post(`/api/shop/orders/${body.order.id}/actions`).set(admin()).send({ action, ...extra });
    const early = await act("open_claim", { reason: "Dead on arrival" });
    expect(early.status).toBe(409);
    await act("status", { to: "ready" });
    await act("status", { to: "collected" });
    await act("status", { to: "fitted" });
    const claim = await act("open_claim", { reason: "Dead after two days" });
    expect(claim.status).toBe(200);
    expect(claim.body.order.payout).toMatchObject({ status: "held", heldReason: "Claim open" });
    expect(claim.body.order.attention.kind).toBe("claim");

    const overview = await request(app).get("/api/shop/overview").set(admin());
    expect(overview.body.openClaims).toBe(1);
    expect(overview.body.owedToSellers).toBe(355.5);

    const refunded = await act("resolve_claim", { resolution: "refunded" });
    expect(refunded.body.order.payment.status).toBe("refunded");
    expect(refunded.body.order.payout.status).toBe("none");
    expect(refunded.body.order.attention).toBeNull();
  });

  test("a cancellation after pickup carries the fee; before, none", async () => {
    await request(app).put("/api/shop/settings").set(admin()).send({ rules: { cancellationFee: 50 } });
    const seller = await makeSeller();
    const battery = await makeProduct(seller, { stock: 3 });
    const a = (await placeOrder(seller, battery)).body.order;
    const b = (await placeOrder(seller, battery)).body.order;
    const act = (id, action, extra = {}) => request(app).post(`/api/shop/orders/${id}/actions`).set(admin()).send({ action, ...extra });

    const early = await act(a.id, "cancel", { reason: "Changed mind" });
    expect(early.body.order.status).toBe("cancelled");
    expect(early.body.order.cancellation.fee).toBe(0);
    expect(early.body.order.attention).toBeNull();

    await act(b.id, "status", { to: "ready" });
    await act(b.id, "status", { to: "collected" });
    const late = await act(b.id, "cancel", { reason: "Not home" });
    expect(late.body.order.cancellation.fee).toBe(50);
    expect(late.body.order.attention.kind).toBe("cancelled_after_pickup");
    // Both cancellations gave the stock back.
    expect((await ShopProduct.findById(battery.id)).stock).toBe(3);

    const closed = await act(b.id, "return_to_seller");
    expect(closed.body.order.attention).toBeNull();
  });

  test("the overview counts the week and marks a category with one seller", async () => {
    const seller = await makeSeller();
    const battery = await makeProduct(seller);
    await placeOrder(seller, battery);
    await placeOrder(seller, battery, { mode: "delivery" });
    const res = await request(app).get("/api/shop/overview").set(admin());
    expect(res.status).toBe(200);
    expect(res.body.ordersThisWeek).toBe(2);
    expect(res.body.fittingSharePct).toBe(50);
    expect(res.body.thinCategories).toEqual(["battery"]);
    expect(res.body.sellers[0]).toMatchObject({ name: seller.name, orders: 2, sharePct: 100, standing: "new" });
    expect(res.body.recent).toHaveLength(2);
    expect(res.body.nextPayoutDay).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    // Payouts are on Sunday by default: the day given is a Sunday, after today.
    const payout = new Date(`${res.body.nextPayoutDay}T00:00:00`);
    expect(payout.getDay()).toBe(0);
    expect(payout.getTime()).toBeGreaterThan(Date.now() - 24 * 3600 * 1000);
    // The visual figures: where open orders stand, and what sold per category.
    expect(res.body.statusCounts).toMatchObject({ new: 2, preparing: 0, ready: 0, collected: 0, out_for_delivery: 0 });
    expect(res.body.openOrders).toBe(2);
    expect(res.body.fittingThisWeek).toBe(1);
    expect(res.body.deliveryThisWeek).toBe(1);
    expect(res.body.byCategory.battery).toMatchObject({ orders: 2, units: 2 });
    expect(res.body.byCategory.battery.sales).toBeGreaterThan(0);

    const list = await request(app).get("/api/shop/sellers").set(admin());
    expect(list.body.sellers[0].performance).toMatchObject({ sharePct: 100, standing: "new", claims: 0 });
  });
});

describe("markets", () => {
  test("another market's sellers, products and orders are invisible here", async () => {
    const seller = await makeSeller();
    const battery = await makeProduct(seller);
    await placeOrder(seller, battery);

    const eg = await runInCountryScope("EG", async () => {
      const s = await ShopSeller.create({ name: "Cairo Parts" });
      const p = await ShopProduct.create({ seller_id: s._id, category: "battery", name: "Cairo battery", price: 900, stock: 2, fitmentMode: "universal", status: "live" });
      return { s, p };
    });
    expect(eg.s.countryCode).toBe("EG");
    expect(eg.p.countryCode).toBe("EG");

    const sellers = await request(app).get("/api/shop/sellers").set(admin());
    expect(sellers.body.sellers.map((s) => s.name)).toEqual([seller.name]);
    const products = await request(app).get("/api/shop/products").set(admin());
    expect(products.body.products).toHaveLength(1);
    const other = await request(app).get(`/api/shop/sellers/${eg.s._id}`).set(admin());
    expect([403, 404]).toContain(other.status);

    const settingsQa = await request(app).get("/api/shop/settings").set(admin());
    expect(settingsQa.body.settings.countryCode).toBe("QA");
  });
});
