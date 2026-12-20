/**
 * Sanad Parts, step 2: the seller centre's API at /api/seller (19 Dec 2026).
 *
 *  - a seller login signs in; wrong passwords lock it for a while; a
 *    password change or a login switched off ends the session;
 *  - a seller sees only its own orders and parts, never another seller's;
 *  - the order steps a seller may take, by mode; "can't supply" puts the
 *    order on Sanad's attention list;
 *  - a fitting order hides the customer's phone and address from the seller;
 *  - staff change stock only; the owner adds parts (sent to Sanad), and a
 *    change to what customers see on a live part sends it back to Sanad;
 *  - the statement: sales, Sanad's share, and what is owed each way;
 *  - a seller in another market works inside that market.
 * Every person, company and part here is made up.
 */
const request = require("supertest");

const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const { adminToken, bearer } = require("../helpers/tokens");
const { seedAdmin } = require("../helpers/seed");
const models = require("../../clicks-shared/models");
const registry = require("../../clicks-shared/services/countryRegistry");
const { runInCountryScope } = require("../../clicks-shared/utils/countryContext");
const { hashPassword } = require("../../clicks-admin-api/src/utils/authUtils");

const { ShopOrder, ShopProduct, ShopSeller, ShopSellerUser, VehicleMake, VehicleModel, Country } = models;

let app;
let seq = 0;
const admin = () => bearer(adminToken("Super Admin"));
const PASSWORD = "seller-pass-123";

async function makeSeller(body = {}) {
  seq += 1;
  const res = await request(app)
    .post("/api/shop/sellers")
    .set(admin())
    .send({ name: `Parts House ${seq}`, phone: "+97455500000", categories: ["battery", "tyre"], hasCourier: true, ...body });
  expect(res.status).toBe(201);
  return res.body.seller;
}

async function makeLogin(seller, role = "owner") {
  seq += 1;
  const email = `login${seq}@parts.test`;
  const res = await request(app).post(`/api/shop/sellers/${seller.id}/users`).set(admin()).send({ name: `Staff ${seq}`, email, password: PASSWORD, role });
  expect(res.status).toBe(201);
  return { email, id: res.body.user.id };
}

async function signIn(login) {
  const res = await request(app).post("/api/seller/auth/login").send({ email: login.email, password: PASSWORD });
  expect(res.status).toBe(200);
  return { Authorization: `Bearer ${res.body.token}` };
}

async function makeProduct(seller, body = {}) {
  seq += 1;
  const res = await request(app)
    .post("/api/shop/products")
    .set(admin())
    .send({ seller_id: seller.id, category: "battery", name: `Battery ${seq}`, partNumber: `BAT-${seq}`, price: 400, stock: 5, fitmentMode: "universal", ...body });
  expect(res.status).toBe(201);
  return res.body.product;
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
  expect(res.status).toBe(201);
  return res.body.order;
}

const act = (headers, order, action, extra = {}) =>
  request(app).post(`/api/seller/orders/${order.id}/actions`).set(headers).send({ action, ...extra });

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

describe("signing in", () => {
  test("a seller login signs in and sees its own shop", async () => {
    const seller = await makeSeller();
    const login = await makeLogin(seller);
    const headers = await signIn(login);
    const me = await request(app).get("/api/seller/me").set(headers);
    expect(me.status).toBe(200);
    expect(me.body.seller).toMatchObject({ id: seller.id, name: seller.name, hasCourier: true });
    expect(me.body.user.role).toBe("owner");
    expect(me.body.country.code).toBe("QA");
    expect(me.body.shares.battery).toBe(10);
    // An admin token is not a seller sign-in, and no token is no sign-in.
    expect((await request(app).get("/api/seller/me").set(admin())).status).toBe(403);
    expect((await request(app).get("/api/seller/me")).status).toBe(401);
  });

  test("five wrong passwords lock the login; a reset by Sanad opens it", async () => {
    const seller = await makeSeller();
    const login = await makeLogin(seller);
    for (let i = 0; i < 5; i += 1) {
      const bad = await request(app).post("/api/seller/auth/login").send({ email: login.email, password: "wrong-password-1" });
      expect(bad.status).toBe(401);
    }
    const locked = await request(app).post("/api/seller/auth/login").send({ email: login.email, password: PASSWORD });
    expect(locked.status).toBe(423);
    expect(locked.body.code).toBe("LOCKED");
    const reset = await request(app).post(`/api/shop/sellers/${seller.id}/users/${login.id}/reset-password`).set(admin()).send({ password: "brand-new-pass-1" });
    expect(reset.status).toBe(200);
    const again = await request(app).post("/api/seller/auth/login").send({ email: login.email, password: "brand-new-pass-1" });
    expect(again.status).toBe(200);
  });

  test("a password change ends other sessions; a login switched off is out", async () => {
    const seller = await makeSeller();
    const login = await makeLogin(seller);
    const first = await signIn(login);
    const changed = await request(app).post("/api/seller/auth/password").set(first).send({ current: PASSWORD, next: "another-pass-456" });
    expect(changed.status).toBe(200);
    expect((await request(app).get("/api/seller/me").set(first)).status).toBe(401);
    const fresh = { Authorization: `Bearer ${changed.body.token}` };
    expect((await request(app).get("/api/seller/me").set(fresh)).status).toBe(200);
    const short = await request(app).post("/api/seller/auth/password").set(fresh).send({ current: "another-pass-456", next: "short" });
    expect(short.status).toBe(400);

    await request(app).patch(`/api/shop/sellers/${seller.id}/users/${login.id}`).set(admin()).send({ isActive: false });
    expect((await request(app).get("/api/seller/me").set(fresh)).status).toBe(401);
    const off = await request(app).post("/api/seller/auth/login").send({ email: login.email, password: "another-pass-456" });
    expect(off.status).toBe(403);
  });
});

describe("orders", () => {
  test("a seller sees only its own orders, and a fitting order hides the customer's phone", async () => {
    const mine = await makeSeller();
    const other = await makeSeller();
    const battery = await makeProduct(mine);
    const theirs = await makeProduct(other);
    const order = await placeOrder(mine, battery);
    const otherOrder = await placeOrder(other, theirs);
    const headers = await signIn(await makeLogin(mine));

    const list = await request(app).get("/api/seller/orders?tab=todo").set(headers);
    expect(list.status).toBe(200);
    expect(list.body.orders.map((o) => o.number)).toEqual([order.number]);
    expect(list.body.counts.todo).toBe(1);

    const detail = await request(app).get(`/api/seller/orders/${order.id}`).set(headers);
    expect(detail.body.order.customer).toEqual({ name: "Maryam", phone: "" });
    expect(detail.body.order.address).toBeNull();
    expect(detail.body.order.pickupCode).toMatch(/^[A-Z2-9]{6}$/);
    expect(detail.body.order.money).toMatchObject({ parts: 400, commission: 40, sellerGets: 360 });
    expect(detail.body.order.steps).toEqual(["accept", "ready", "cannot_supply"]);

    expect((await request(app).get(`/api/seller/orders/${otherOrder.id}`).set(headers)).status).toBe(404);
    expect((await act(headers, otherOrder, "ready")).status).toBe(404);
  });

  test("a fitting order: accept, ready, handed to the technician; skipped steps are refused", async () => {
    const seller = await makeSeller();
    const battery = await makeProduct(seller);
    const order = await placeOrder(seller, battery);
    const staff = await signIn(await makeLogin(seller, "staff"));

    expect((await act(staff, order, "handed_over")).status).toBe(409);
    expect((await act(staff, order, "out_for_delivery")).status).toBe(409);
    const accepted = await act(staff, order, "accept");
    expect(accepted.body.order.status).toBe("preparing");
    const ready = await act(staff, order, "ready");
    expect(ready.body.order.status).toBe("ready");
    expect(ready.body.order.steps).toEqual(["handed_over"]);
    const handed = await act(staff, order, "handed_over");
    expect(handed.body.order.status).toBe("collected");
    expect(handed.body.order.pickupCode).toBe("");
    expect(handed.body.order.steps).toEqual([]);
    const saved = await ShopOrder.findById(order.id).lean();
    expect(saved.events.map((e) => e.by)).toEqual(["admin", "seller", "seller", "seller"]);
  });

  test("a delivery order: the courier delivers, the cash is the seller's, Sanad's share is owed", async () => {
    const seller = await makeSeller();
    const battery = await makeProduct(seller);
    const order = await placeOrder(seller, battery, { mode: "delivery" });
    const headers = await signIn(await makeLogin(seller));

    const detail = await request(app).get(`/api/seller/orders/${order.id}`).set(headers);
    expect(detail.body.order.customer).toEqual({ name: "Maryam Example", phone: "+97455123456" });
    expect(detail.body.order.address.text).toBe("Al Sadd, Doha");
    expect(detail.body.order.money.courierCollects).toBe(425); // 400 + 25 delivery

    await act(headers, order, "ready");
    expect((await act(headers, order, "handed_over")).status).toBe(409);
    await act(headers, order, "out_for_delivery");
    const delivered = await act(headers, order, "delivered");
    expect(delivered.body.order.status).toBe("delivered");
    expect(delivered.body.order.payment.status).toBe("paid");
    expect(delivered.body.order.commissionDue.status).toBe("due");

    const home = await request(app).get("/api/seller/home").set(headers);
    expect(home.body.balances).toMatchObject({ owedToSanad: 40, owedToSeller: 0, net: -40 });

    // Sanad marks its share received.
    const got = await request(app).post(`/api/shop/orders/${order.id}/actions`).set(admin()).send({ action: "mark_commission_paid", reference: "CASH-7" });
    expect(got.status).toBe(200);
    expect(got.body.order.commissionDue.status).toBe("paid");
    const after = await request(app).get("/api/seller/home").set(headers);
    expect(after.body.balances.owedToSanad).toBe(0);
  });

  test("can't supply puts the order on Sanad's list, and out of stock empties the part", async () => {
    const seller = await makeSeller();
    const battery = await makeProduct(seller);
    const order = await placeOrder(seller, battery);
    const headers = await signIn(await makeLogin(seller, "staff"));

    const res = await act(headers, order, "cannot_supply", { reason: "Last one was damaged", outOfStock: true });
    expect(res.status).toBe(200);
    expect(res.body.order.attention).toMatchObject({ kind: "cannot_supply", note: "Last one was damaged" });
    expect(res.body.order.steps).not.toContain("cannot_supply");
    expect((await ShopProduct.findById(battery.id).lean()).stock).toBe(0);
    const attention = await request(app).get("/api/shop/attention").set(admin());
    expect(attention.body.groups.cannot_supply.map((o) => o.number)).toEqual([order.number]);
    expect((await act(headers, order, "cannot_supply")).status).toBe(409);
  });
});

describe("parts", () => {
  test("staff change stock only; the owner adds a part, which waits for Sanad", async () => {
    const seller = await makeSeller();
    const battery = await makeProduct(seller);
    const staff = await signIn(await makeLogin(seller, "staff"));
    const owner = await signIn(await makeLogin(seller, "owner"));

    const stock = await request(app).patch(`/api/seller/products/${battery.id}`).set(staff).send({ stock: 12 });
    expect(stock.status).toBe(200);
    expect(stock.body.product.stock).toBe(12);
    expect((await request(app).patch(`/api/seller/products/${battery.id}`).set(staff).send({ price: 1 })).status).toBe(403);
    expect((await request(app).post("/api/seller/products").set(staff).send({ category: "battery", name: "X", price: 1 })).status).toBe(403);
    expect((await request(app).get("/api/seller/statement").set(staff)).status).toBe(403);

    const added = await request(app)
      .post("/api/seller/products")
      .set(owner)
      .send({ category: "battery", name: "Example 70Ah battery", partNumber: "EX-70", price: 420, salePrice: 399, stock: 4, fitmentMode: "universal", warrantyMonths: 12 });
    expect(added.status).toBe(201);
    expect(added.body.product).toMatchObject({ status: "pending", customerPays: 399, sharePct: 10, youGet: 359.1 });
    const saved = await ShopProduct.findById(added.body.product.id).lean();
    expect(String(saved.seller_id)).toBe(seller.id);
    expect(saved.countryCode).toBe("QA");

    // A sale price at or above the price, and a kind of part the shop does not sell, are refused.
    expect((await request(app).post("/api/seller/products").set(owner).send({ category: "battery", name: "Y", price: 100, salePrice: 100 })).status).toBe(400);
    const oil = await request(app).post("/api/seller/products").set(owner).send({ category: "oil", name: "Oil 5W-30", price: 90 });
    expect(oil.status).toBe(400);
    expect(oil.body.code).toBe("CATEGORY_NOT_YOURS");
  });

  test("a price change stays live; a new name sends a live part back to Sanad", async () => {
    const seller = await makeSeller();
    const battery = await makeProduct(seller);
    const owner = await signIn(await makeLogin(seller));

    const price = await request(app).patch(`/api/seller/products/${battery.id}`).set(owner).send({ price: 380 });
    expect(price.body.product).toMatchObject({ status: "live", price: 380 });
    expect(price.body.sentToSanad).toBe(false);
    const renamed = await request(app).patch(`/api/seller/products/${battery.id}`).set(owner).send({ name: "Battery 70Ah, sealed" });
    expect(renamed.body.product.status).toBe("pending");
    expect(renamed.body.sentToSanad).toBe(true);

    const off = await request(app).post(`/api/seller/products/${battery.id}/status`).set(owner).send({ action: "off" });
    expect(off.body.product.status).toBe("off");
  });

  test("a seller Sanad trusts goes live at once; switching a part off and on", async () => {
    const seller = await makeSeller({ autoApprove: true });
    const owner = await signIn(await makeLogin(seller));
    const added = await request(app).post("/api/seller/products").set(owner).send({ category: "tyre", name: "Tyre 265/65 R17", price: 350, stock: 8, fitmentMode: "universal" });
    expect(added.body.product.status).toBe("live");
    const id = added.body.product.id;
    await request(app).post(`/api/seller/products/${id}/status`).set(owner).send({ action: "off" });
    const on = await request(app).post(`/api/seller/products/${id}/status`).set(owner).send({ action: "on" });
    expect(on.body.product.status).toBe("live");
    const draft = await request(app).post("/api/seller/products").set(owner).send({ category: "tyre", name: "Tyre draft", price: 300, draft: true });
    expect(draft.body.product.status).toBe("draft");
    const sent = await request(app).post(`/api/seller/products/${draft.body.product.id}/status`).set(owner).send({ action: "submit" });
    expect(sent.body.product.status).toBe("live");
  });

  test("the car list to tick from, and a pasted sheet checked before saving", async () => {
    const toyota = await VehicleMake.create({ makeName: "Toyota", isActive: true });
    await VehicleModel.create({ makeId: toyota._id, modelName: "Land Cruiser", isActive: true, yearFrom: 2008, yearTo: 2024 });
    await VehicleModel.create({ makeId: toyota._id, modelName: "Old Model", isActive: false });
    const seller = await makeSeller();
    const owner = await signIn(await makeLogin(seller));

    const carList = await request(app).get("/api/seller/cars").set(owner);
    expect(carList.body.makes).toHaveLength(1);
    expect(carList.body.makes[0].models.map((m) => m.name)).toEqual(["Land Cruiser"]);

    const check = await request(app).post("/api/seller/products/check-sheet").set(owner).send({ sheet: "Toyota, Land Cruiser, 2016-2020\nToyta, Landcruiser, 2018\nFord, Model T, 1920" });
    expect(check.status).toBe(200);
    expect(check.body.rows).toBe(3);
    expect(check.body.matched).toBeGreaterThanOrEqual(1);
    expect(check.body.unmatched.length).toBeGreaterThanOrEqual(1);
  });
});

describe("statement", () => {
  test("this month's sales, Sanad's share, and what is owed each way", async () => {
    const seller = await makeSeller();
    const battery = await makeProduct(seller, { stock: 10 });
    const owner = await signIn(await makeLogin(seller));

    // A fitting order, fitted: Sanad holds the cash and owes the seller 360.
    const fit = await placeOrder(seller, battery);
    await act(owner, fit, "ready");
    await act(owner, fit, "handed_over");
    await request(app).post(`/api/shop/orders/${fit.id}/actions`).set(admin()).send({ action: "status", to: "fitted" });
    // A delivery order, delivered: the seller holds the cash and owes Sanad 40.
    const del = await placeOrder(seller, battery, { mode: "delivery" });
    await act(owner, del, "ready");
    await act(owner, del, "out_for_delivery");
    await act(owner, del, "delivered");
    // A cancelled order counts for nothing.
    const gone = await placeOrder(seller, battery);
    await request(app).post(`/api/shop/orders/${gone.id}/actions`).set(admin()).send({ action: "cancel", reason: "Customer changed their mind" });

    const res = await request(app).get("/api/seller/statement").set(owner);
    expect(res.status).toBe(200);
    expect(res.body.summary).toMatchObject({ orders: 2, cancelled: 1, sales: 800, commission: 80, sellerGets: 720, fittingOrders: 1, deliveryOrders: 1 });
    expect(res.body.balances).toMatchObject({ owedToSeller: 360, owedToSanad: 40, net: 320 });
    expect(res.body.rows).toHaveLength(3);
    expect(res.body.rows.find((r) => r.number === del.number).cashWith).toBe("seller");

    // Sanad pays the seller: it shows in the month's payouts.
    await request(app).post(`/api/shop/orders/${fit.id}/actions`).set(admin()).send({ action: "mark_payout_paid", reference: "FAW-1" });
    const paid = await request(app).get("/api/seller/statement").set(owner);
    expect(paid.body.payouts).toEqual([expect.objectContaining({ number: fit.number, amount: 360, reference: "FAW-1" })]);
    expect(paid.body.balances.owedToSeller).toBe(0);

    const empty = await request(app).get("/api/seller/statement?month=2025-01").set(owner);
    expect(empty.body.rows).toHaveLength(0);
    expect((await request(app).get("/api/seller/statement?month=2025-13").set(owner)).status).toBe(400);
  });
});

describe("markets", () => {
  test("a seller in another market works inside that market", async () => {
    await Country.create({
      code: "EG",
      active: true,
      brandName: "Sanad RSA",
      legalName: "Sanad RSA",
      names: { en: "Egypt", ar: "مصر" },
      timezone: "Africa/Cairo",
      callingCode: "+20",
      nationalLength: { min: 10, max: 10 },
      currency: "EGP",
      mapCenter: { lat: 30.03, lng: 31.47 },
      paymentAdapter: "cash_only",
    });
    if (registry.resetCache) registry.resetCache();
    const eg = await runInCountryScope("EG", async () => {
      const s = await ShopSeller.create({ name: "Cairo Parts", categories: ["battery"] });
      const p = await ShopProduct.create({ seller_id: s._id, category: "battery", name: "Cairo battery", price: 900, stock: 2, fitmentMode: "universal", status: "live" });
      const u = await ShopSellerUser.create({ seller_id: s._id, name: "Cairo Owner", email: "owner@cairo.test", password: await hashPassword(PASSWORD), role: "owner" });
      return { s, p, u };
    });
    const qa = await makeSeller();
    await makeProduct(qa);

    const headers = await signIn({ email: "owner@cairo.test" });
    const me = await request(app).get("/api/seller/me").set(headers);
    expect(me.body.country).toMatchObject({ code: "EG", currency: "EGP" });
    const list = await request(app).get("/api/seller/products").set(headers);
    expect(list.body.products.map((p) => p.name)).toEqual(["Cairo battery"]);
    const added = await request(app).post("/api/seller/products").set(headers).send({ category: "battery", name: "Cairo battery 2", price: 950 });
    expect(added.status).toBe(201);
    expect((await ShopProduct.findById(added.body.product.id).lean()).countryCode).toBe("EG");
  });
});
