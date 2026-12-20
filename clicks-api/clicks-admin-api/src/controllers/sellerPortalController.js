/**
 * The Sanad Parts seller centre (step 2 of the shop, 19 Dec 2026): where a
 * seller's own staff work their orders, keep their prices and stock, add
 * parts with the cars they fit, and read their statement.
 *
 * Everything here is the signed-in seller's own: every query names
 * req.seller._id, so one seller never sees another's orders or parts.
 *
 * Who may do what:
 *   staff   orders (accept, ready, hand over, deliver, can't supply) and stock
 *   owner   all of that, plus prices, new parts, switching parts off, statements
 */
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");
const { ShopSellerUser, ShopProduct, ShopOrder } = require("../../../clicks-shared/models");
const { ORDER_STATUSES } = require("../../../clicks-shared/models/ShopOrder");
const { str, num, normaliseEmail } = require("../../../clicks-shared/utils/coerce");
const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");
const clock = require("../../../clicks-shared/utils/businessClock");
const settingsService = require("../../../clicks-shared/services/shopSettings");
const orders = require("../../../clicks-shared/services/shopOrders");
const fitment = require("../../../clicks-shared/services/shopFitment");
const products = require("../services/shopProducts");
const { hashPassword, comparePassword } = require("../utils/authUtils");

const { refuse, Refusal } = orders;
const { round2 } = settingsService;
const validId = (id) => mongoose.isValidObjectId(id);
const escapeRegex = (text) => String(text).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const ACCESS_TTL = "12h";
const MIN_PASSWORD = 10;
/** Wrong passwords in a row before a login is locked, and for how long. */
const MAX_FAILED = 5;
const LOCK_MINUTES = 15;
const MAX_SHEET_ROWS = 2000;

function handler(fn) {
  return async (req, res) => {
    try {
      await fn(req, res);
    } catch (err) {
      if (err instanceof Refusal || (err && err.status && err.status < 500)) {
        return res.status(err.status).json({ code: err.code || "REFUSED", message: err.message, ...(err.extra || {}) });
      }
      console.error("Seller centre error:", err);
      captureHandledError(err, req);
      res.status(500).json({ code: "SERVER", message: "Something went wrong on our side. Try again." });
    }
  };
}

const by = (req) => ({ kind: "seller", id: String(req.sellerUser?._id || "") });
const isOwner = (req) => req.sellerUser?.role === "owner";
const timezoneOf = (req) => req.country?.timezone || "Asia/Qatar";

/* ------------------------------------------------------------------ */
/* Sign-in                                                             */
/* ------------------------------------------------------------------ */

const tokenFor = (user) =>
  jwt.sign(
    { id: String(user._id), role: "seller", sid: String(user.seller_id), tv: Number(user.tokenVersion) || 0 },
    process.env.JWT_SECRET,
    { expiresIn: ACCESS_TTL }
  );

function shownSeller(seller) {
  return {
    id: String(seller._id),
    name: seller.name,
    nameAr: seller.nameAr || "",
    logo: seller.logo || "",
    phone: seller.phone || "",
    email: seller.email || "",
    address: seller.address?.text || "",
    hasCourier: seller.hasCourier !== false,
    categories: seller.categories || [],
    status: seller.status,
    autoApprove: Boolean(seller.autoApprove),
  };
}

function shownCountry(country) {
  if (!country) return { code: "QA", name: "Qatar", currency: "QAR", timezone: "Asia/Qatar" };
  return {
    code: country.code,
    name: country.names?.en || country.name || country.code,
    nameAr: country.names?.ar || "",
    currency: country.currency || "QAR",
    timezone: country.timezone || "Asia/Qatar",
  };
}

const shownLogin = (user) => ({
  id: String(user._id),
  name: user.name,
  email: user.email,
  phone: user.phone || "",
  role: user.role,
});

/** POST /auth/login { email, password } */
const login = handler(async (req, res) => {
  if (!process.env.JWT_SECRET) throw refuse(503, "AUTH_NOT_CONFIGURED", "Auth is not configured");
  const email = normaliseEmail(req.body?.email);
  const password = str(req.body?.password, { maxLength: 200 });
  if (!email || !password) throw refuse(400, "MISSING", "Type your email and password");

  const user = await ShopSellerUser.findOne({ email }).select("+password");
  const now = new Date();
  if (user && user.lockedUntil && user.lockedUntil > now) {
    const minutes = Math.max(1, Math.ceil((user.lockedUntil - now) / 60000));
    throw refuse(423, "LOCKED", `Too many wrong passwords. Try again in ${minutes} min, or ask Sanad to reset it.`, { minutes });
  }
  const good = user && (await comparePassword(password, user.password));
  if (!good) {
    if (user) {
      const failed = (user.failedLogins || 0) + 1;
      const lock = failed >= MAX_FAILED;
      await ShopSellerUser.updateOne(
        { _id: user._id },
        { $set: { failedLogins: lock ? 0 : failed, lockedUntil: lock ? new Date(now.getTime() + LOCK_MINUTES * 60000) : null } }
      );
    }
    throw refuse(401, "BAD_LOGIN", "That email or password is not right");
  }
  if (!user.isActive) throw refuse(403, "ACCOUNT_INACTIVE", "This login is switched off. Ask Sanad.");
  await ShopSellerUser.updateOne({ _id: user._id }, { $set: { failedLogins: 0, lockedUntil: null, lastLoginAt: now } });
  res.json({ token: tokenFor(user) });
});

/** GET /me */
const me = handler(async (req, res) => {
  const settings = await settingsService.getSettings();
  const shares = Object.fromEntries(settingsService.CATEGORIES.map((c) => [c, settingsService.sharePctFor(settings, c, req.seller)]));
  res.json({
    user: shownLogin(req.sellerUser),
    seller: shownSeller(req.seller),
    country: shownCountry(req.country),
    /** Sanad's share of the seller's prices per category, per cent. */
    shares,
    rules: {
      readyWithinMin: Number(settings.rules?.moveOrderAfterMin) || 45,
      payoutDay: Number(settings.payouts?.dayOfWeek) || 0,
    },
  });
});

/** POST /auth/password { current, next }: ends every other session. */
const changePassword = handler(async (req, res) => {
  const current = str(req.body?.current, { maxLength: 200 });
  const next = str(req.body?.next, { maxLength: 200 });
  if (next.length < MIN_PASSWORD) throw refuse(400, "SHORT_PASSWORD", `The new password needs at least ${MIN_PASSWORD} characters`);
  const user = await ShopSellerUser.findById(req.sellerUser._id).select("+password");
  if (!user || !(await comparePassword(current, user.password))) throw refuse(400, "BAD_PASSWORD", "Your current password is not right");
  user.password = await hashPassword(next);
  user.tokenVersion = (Number(user.tokenVersion) || 0) + 1;
  await user.save();
  res.json({ token: tokenFor(user) });
});

/* ------------------------------------------------------------------ */
/* Orders                                                              */
/* ------------------------------------------------------------------ */

/** The tabs of the orders page, each a set of statuses. */
const TABS = {
  todo: ["new", "preparing"],
  ready: ["ready"],
  on_the_way: ["collected", "out_for_delivery"],
  done: ["delivered", "fitted", "completed", "cancelled"],
};

/**
 * An order as the seller sees it. For a fitting order the customer is
 * Sanad's: the seller sees the car (to pick the right part) and the
 * customer's first name, never their phone or address.
 */
function shownOrder(o, { full = false } = {}) {
  const delivery = o.mode === "delivery";
  const attention = o.attention?.kind && !o.attention.resolvedAt ? { kind: o.attention.kind, since: o.attention.since, note: o.attention.note || "" } : null;
  const firstName = String(o.customer?.name || "").trim().split(/\s+/)[0] || "";
  const row = {
    id: String(o._id),
    number: o.number,
    mode: o.mode,
    status: o.status,
    customer: delivery ? { name: o.customer?.name || "", phone: o.customer?.phone || "" } : { name: firstName, phone: "" },
    car: { makeName: o.car?.makeName || "", modelName: o.car?.modelName || "", year: o.car?.year || null },
    items: (o.items || []).map((i) => ({
      product_id: String(i.product_id),
      name: i.name,
      partNumber: i.partNumber || "",
      category: i.category,
      qty: i.qty,
      unitPrice: i.unitPrice,
    })),
    money: {
      parts: o.totals?.parts || 0,
      commission: o.totals?.commission || 0,
      sellerGets: o.totals?.sellerPayout || 0,
      /** What the seller's courier collects from the customer (delivery only). */
      courierCollects: delivery ? o.totals?.total || 0 : 0,
      delivery: delivery ? o.totals?.delivery || 0 : 0,
    },
    readyBy: o.readyBy || null,
    readyAt: o.readyAt || null,
    late: Boolean(attention?.kind === "late" || (["new", "preparing"].includes(o.status) && o.readyBy && new Date(o.readyBy) < new Date())),
    attention,
    slot: o.slot || {},
    createdAt: o.createdAt,
    // The code the technician shows at pickup, while the part is still here.
    pickupCode: ["new", "preparing", "ready"].includes(o.status) ? o.pickupCode || "" : "",
    steps: stepsFor(o),
  };
  if (!full) return row;
  return {
    ...row,
    address: delivery
      ? { text: o.address?.text || "", zone: o.address?.zone || "", street: o.address?.street || "", building: o.address?.building || "", lat: o.address?.lat ?? null, lng: o.address?.lng ?? null }
      : null,
    payment: { method: o.payment?.method, status: o.payment?.status },
    payout: delivery ? null : { status: o.payout?.status || "pending", paidAt: o.payout?.paidAt || null, reference: o.payout?.reference || "" },
    commissionDue: delivery ? { status: o.commissionDue?.status || "none", paidAt: o.commissionDue?.paidAt || null } : null,
    claim: o.claim?.openedAt ? { reason: o.claim.reason || "", openedAt: o.claim.openedAt, resolution: o.claim.resolution || "", resolvedAt: o.claim.resolvedAt || null } : null,
    cancellation: o.status === "cancelled" ? { reason: o.cancellation?.reason || "", by: o.cancellation?.by || "", at: o.cancellation?.at || null } : null,
    note: o.note || "",
    // What happened, without who at Sanad did it.
    events: (o.events || []).map((e) => ({ at: e.at, status: e.status, by: e.by === "seller" ? "seller" : e.by === "technician" ? "technician" : "sanad", note: e.note || "" })),
  };
}

/** What the seller may do next with an order, by status and mode. */
const SELLER_STEPS = {
  accept: { from: ["new"], to: "preparing" },
  ready: { from: ["new", "preparing"], to: "ready" },
  handed_over: { from: ["ready"], to: "collected", mode: "fitting" },
  out_for_delivery: { from: ["ready"], to: "out_for_delivery", mode: "delivery" },
  delivered: { from: ["out_for_delivery"], to: "delivered", mode: "delivery" },
};

function stepsFor(o) {
  const steps = Object.entries(SELLER_STEPS)
    .filter(([, s]) => s.from.includes(o.status) && (!s.mode || s.mode === o.mode))
    .map(([name]) => name);
  const handedBack = o.attention?.kind === "cannot_supply" && !o.attention.resolvedAt;
  if (["new", "preparing"].includes(o.status) && !handedBack) steps.push("cannot_supply");
  return steps;
}

async function ownOrder(req) {
  const id = req.params.orderId;
  if (!validId(id)) throw refuse(404, "NOT_FOUND", "Order not found");
  const order = await ShopOrder.findOne({ _id: id, seller_id: req.seller._id });
  if (!order) throw refuse(404, "NOT_FOUND", "Order not found");
  return order;
}

/** GET /orders?tab=todo|ready|on_the_way|done&q= */
const listOrders = handler(async (req, res) => {
  await orders.flagLateOrders();
  const filter = { seller_id: req.seller._id };
  const tab = TABS[req.query.tab] ? req.query.tab : null;
  if (tab) filter.status = { $in: TABS[tab] };
  else if (req.query.status && ORDER_STATUSES.includes(req.query.status)) filter.status = req.query.status;
  if (tab === "done") filter.updatedAt = { $gte: new Date(Date.now() - 60 * 24 * 3600 * 1000) };
  const q = str(req.query.q, { maxLength: 60 }).trim();
  if (q) filter.number = new RegExp(escapeRegex(q), "i");
  const limit = Math.min(300, num(req.query.limit, { min: 1, max: 300, integer: true }) || 200);
  const sort = tab === "done" ? { updatedAt: -1 } : { readyBy: 1, createdAt: 1 };
  const [list, counts] = await Promise.all([
    ShopOrder.find(filter).sort(sort).limit(limit).lean(),
    ShopOrder.aggregate([
      { $match: { seller_id: req.seller._id, status: { $in: [...TABS.todo, ...TABS.ready, ...TABS.on_the_way] } } },
      { $group: { _id: "$status", count: { $sum: 1 } } },
    ]),
  ]);
  const byStatus = Object.fromEntries(counts.map((c) => [c._id, c.count]));
  const tabCounts = Object.fromEntries(
    Object.entries(TABS)
      .filter(([k]) => k !== "done")
      .map(([k, statuses]) => [k, statuses.reduce((sum, st) => sum + (byStatus[st] || 0), 0)])
  );
  res.json({ orders: list.map((o) => shownOrder(o)), counts: tabCounts });
});

/** GET /orders/:orderId */
const getOrder = handler(async (req, res) => {
  const order = await ownOrder(req);
  res.json({ order: shownOrder(order, { full: true }) });
});

/** POST /orders/:orderId/actions { action, reason?, outOfStock? } */
const actOnOrder = handler(async (req, res) => {
  const order = await ownOrder(req);
  const action = str(req.body?.action, { maxLength: 30 });
  if (action === "cannot_supply") {
    if (!stepsFor(order).includes("cannot_supply")) throw refuse(409, "BAD_STEP", "This order can no longer be handed back");
    const reason = str(req.body?.reason, { maxLength: 300 }).trim();
    await orders.applyAction(order, "cannot_supply", { reason, outOfStock: req.body?.outOfStock === true, by: by(req) });
  } else {
    const step = SELLER_STEPS[action];
    if (!step) throw refuse(400, "BAD_ACTION", `Unknown action "${action}"`);
    if (!step.from.includes(order.status) || (step.mode && step.mode !== order.mode)) {
      throw refuse(409, "BAD_STEP", `An order that is "${order.status}" cannot do that now`);
    }
    const notes = {
      accept: "Seller accepted the order",
      ready: "Seller marked it ready",
      handed_over: "Handed to the Sanad RSA technician",
      out_for_delivery: "Seller's courier left with it",
      delivered: "Seller's courier delivered it",
    };
    await orders.moveStatus(order, step.to, by(req), notes[action]);
  }
  res.json({ order: shownOrder(order, { full: true }) });
});

/* ------------------------------------------------------------------ */
/* Products                                                            */
/* ------------------------------------------------------------------ */

/** Fields that change what customers see: changing one on a live part sends it back to Sanad. */
const CONTENT_FIELDS = ["category", "name", "nameAr", "brand", "partNumber", "quality", "warrantyMonths", "photos", "description", "descriptionAr", "specs", "fitmentMode", "fits", "sheet"];

function withMoney(product, settings, seller) {
  const p = products.shownProduct(product);
  const customerPays = p.salePrice != null && p.salePrice < p.price ? p.salePrice : p.price;
  const sharePct = settingsService.sharePctFor(settings, p.category, seller);
  return {
    ...p,
    customerPays,
    sharePct,
    youGet: round2(customerPays * (1 - sharePct / 100)),
    // The cars a part was returned from are Sanad's record; the seller sees how many.
    excluded: undefined,
    excludedCount: (product.excluded || []).length,
  };
}

async function ownProduct(req) {
  const id = req.params.productId;
  if (!validId(id)) throw refuse(404, "NOT_FOUND", "Part not found");
  const product = await ShopProduct.findOne({ _id: id, seller_id: req.seller._id });
  if (!product) throw refuse(404, "NOT_FOUND", "Part not found");
  return product;
}

function checkSalePrice(target) {
  if (target.salePrice != null && target.price != null && target.salePrice >= target.price) {
    throw refuse(400, "BAD_SALE_PRICE", "The sale price must be lower than the price");
  }
}

function checkCategory(req, category) {
  const allowed = req.seller.categories || [];
  if (category && allowed.length && !allowed.includes(category)) {
    throw refuse(400, "CATEGORY_NOT_YOURS", "Your shop is not set up to sell this kind of part. Ask Sanad to add it.");
  }
}

/** Where a part goes when the seller sends it: straight on the shop for a trusted seller, else to Sanad. */
const sentStatus = (seller) => (seller.autoApprove ? "live" : "pending");

/** GET /products?status=&category=&q= */
const listProducts = handler(async (req, res) => {
  const filter = { seller_id: req.seller._id };
  if (["draft", "pending", "live", "off", "rejected"].includes(req.query.status)) filter.status = req.query.status;
  if (req.query.status === "low") filter.stock = { $lte: 3 };
  if (products.SHOP_CATEGORIES.includes(req.query.category)) filter.category = req.query.category;
  const q = str(req.query.q, { maxLength: 100 }).trim();
  if (q) {
    const re = new RegExp(escapeRegex(q), "i");
    filter.$or = [{ name: re }, { nameAr: re }, { partNumber: re }, { brand: re }];
  }
  const [settings, list, counts, low] = await Promise.all([
    settingsService.getSettings(),
    ShopProduct.find(filter).sort({ updatedAt: -1 }).limit(500).lean(),
    ShopProduct.aggregate([{ $match: { seller_id: req.seller._id } }, { $group: { _id: "$status", count: { $sum: 1 } } }]),
    ShopProduct.countDocuments({ seller_id: req.seller._id, status: "live", stock: { $lte: 3 } }),
  ]);
  const byStatus = Object.fromEntries(counts.map((c) => [c._id, c.count]));
  res.json({
    products: list.map((p) => withMoney(p, settings, req.seller)),
    counts: { ...byStatus, all: counts.reduce((s, c) => s + c.count, 0), low },
  });
});

/** GET /products/:productId */
const getProduct = handler(async (req, res) => {
  const [product, settings] = await Promise.all([ownProduct(req), settingsService.getSettings()]);
  res.json({ product: withMoney(product, settings, req.seller) });
});

/** POST /products: a new part, sent to Sanad (or kept as a draft with draft: true). */
const createProduct = handler(async (req, res) => {
  const body = req.body || {};
  const fields = await products.productFieldsFrom(body, { creating: true });
  const { sheetResult, ...saved } = fields;
  checkCategory(req, saved.category);
  checkSalePrice(saved);
  const status = body.draft === true ? "draft" : sentStatus(req.seller);
  const product = await ShopProduct.create({
    countryCode: req.seller.countryCode,
    seller_id: req.seller._id,
    ...saved,
    status,
    approvedAt: status === "live" ? new Date() : null,
  });
  const settings = await settingsService.getSettings();
  res.status(201).json({ product: withMoney(product, settings, req.seller), sheetResult: sheetResult || null });
});

/**
 * PATCH /products/:productId
 * Staff change the stock only. The owner changes anything; a change to what
 * customers see on a part already live sends it back to Sanad to approve.
 */
const updateProduct = handler(async (req, res) => {
  const product = await ownProduct(req);
  const body = req.body || {};
  const asked = Object.keys(body).filter((k) => body[k] !== undefined);
  if (!isOwner(req) && asked.some((k) => k !== "stock")) {
    throw refuse(403, "OWNER_ONLY", "Only the shop's owner login can change this. You can change the stock.");
  }
  const { sheetResult, ...fields } = await products.productFieldsFrom(body);
  if (fields.category) checkCategory(req, fields.category);
  checkSalePrice({ price: fields.price ?? product.price, salePrice: fields.salePrice !== undefined ? fields.salePrice : product.salePrice });
  const contentChanged = CONTENT_FIELDS.some((k) => body[k] !== undefined);
  Object.assign(product, fields);
  let sentToSanad = false;
  if (contentChanged && ["live", "rejected"].includes(product.status)) {
    product.status = sentStatus(req.seller);
    product.rejectReason = "";
    if (product.status === "live") product.approvedAt = new Date();
    sentToSanad = product.status === "pending";
  } else if (contentChanged && product.status === "off" && !req.seller.autoApprove) {
    // Switched off and changed: switching it on again sends it to Sanad first.
    product.approvedAt = null;
  }
  await product.save();
  const settings = await settingsService.getSettings();
  res.json({ product: withMoney(product, settings, req.seller), sheetResult: sheetResult || null, sentToSanad });
});

/** POST /products/:productId/status { action: off | on | submit } */
const setProductStatus = handler(async (req, res) => {
  const product = await ownProduct(req);
  const action = str(req.body?.action, { maxLength: 20 });
  if (action === "off") {
    if (!["live", "pending"].includes(product.status)) throw refuse(409, "BAD_STEP", "Only a part on the shop or waiting can be switched off");
    product.status = "off";
  } else if (action === "on") {
    if (product.status !== "off") throw refuse(409, "BAD_STEP", "This part is not switched off");
    // A part Sanad approved before goes straight back; one never approved waits for Sanad.
    product.status = product.approvedAt ? "live" : sentStatus(req.seller);
  } else if (action === "submit") {
    if (!["draft", "rejected"].includes(product.status)) throw refuse(409, "BAD_STEP", "This part was already sent");
    product.status = sentStatus(req.seller);
    product.rejectReason = "";
    if (product.status === "live") product.approvedAt = new Date();
  } else {
    throw refuse(400, "BAD_ACTION", "The action is off, on or submit");
  }
  await product.save();
  const settings = await settingsService.getSettings();
  res.json({ product: withMoney(product, settings, req.seller) });
});

/** POST /products/check-sheet { sheet }: how many cars a pasted sheet matches, nothing saved. */
const checkSheet = handler(async (req, res) => {
  const rows = fitment.splitSheet(str(req.body?.sheet, { maxLength: 200000 }));
  if (rows.length > MAX_SHEET_ROWS) throw refuse(400, "TOO_MANY", `At most ${MAX_SHEET_ROWS} rows at a time`);
  const { fits, unmatched } = await fitment.matchRows(rows);
  res.json({ rows: rows.length, matched: fits.length, fits, unmatched });
});

/** GET /cars: the car list to tick from. */
const listCars = handler(async (req, res) => {
  res.json(await products.carList({ activeOnly: true }));
});

/* ------------------------------------------------------------------ */
/* Home and statements                                                 */
/* ------------------------------------------------------------------ */

/** GET /home: what needs doing now, and how the shop is going. */
const home = handler(async (req, res) => {
  await orders.flagLateOrders();
  const sellerId = req.seller._id;
  const tz = timezoneOf(req);
  const today = clock.startOfBusinessDay(tz);
  const weekAgo = new Date(today.getTime() - 6 * clock.DAY_MS);
  const [statusRows, late, handedBack, todayRows, perDay, productRows, low, performance, balances, settings] = await Promise.all([
    ShopOrder.aggregate([{ $match: { seller_id: sellerId, status: { $in: orders.OPEN_STATUSES } } }, { $group: { _id: "$status", count: { $sum: 1 } } }]),
    ShopOrder.countDocuments({ seller_id: sellerId, status: { $in: ["new", "preparing"] }, readyBy: { $lt: new Date() } }),
    ShopOrder.countDocuments({ seller_id: sellerId, "attention.kind": "cannot_supply", "attention.resolvedAt": null }),
    ShopOrder.aggregate([
      { $match: { seller_id: sellerId, createdAt: { $gte: today }, status: { $ne: "cancelled" } } },
      { $group: { _id: null, count: { $sum: 1 }, parts: { $sum: "$totals.parts" }, sellerGets: { $sum: "$totals.sellerPayout" } } },
    ]),
    ShopOrder.find({ seller_id: sellerId, createdAt: { $gte: weekAgo }, status: { $ne: "cancelled" } }).select("createdAt totals.parts").lean(),
    ShopProduct.aggregate([{ $match: { seller_id: sellerId } }, { $group: { _id: "$status", count: { $sum: 1 } } }]),
    ShopProduct.find({ seller_id: sellerId, status: "live", stock: { $lte: 3 } }).select("name stock category photos").sort({ stock: 1 }).limit(6).lean(),
    orders.sellerPerformance(req.seller),
    orders.sellerBalances(sellerId),
    settingsService.getSettings(),
  ]);
  const statusCounts = Object.fromEntries(orders.OPEN_STATUSES.map((s) => [s, 0]));
  for (const r of statusRows) statusCounts[r._id] = r.count;
  // The last 7 days in the seller's own calendar, oldest first, empty days included.
  const days = [];
  for (let i = 6; i >= 0; i -= 1) {
    const start = new Date(today.getTime() - i * clock.DAY_MS);
    const w = clock.wallClock(tz, start);
    days.push({ day: `${w.year}-${String(w.month + 1).padStart(2, "0")}-${String(w.day).padStart(2, "0")}`, start, count: 0, sales: 0 });
  }
  for (const o of perDay) {
    const t = new Date(o.createdAt).getTime();
    const d = [...days].reverse().find((x) => t >= x.start.getTime());
    if (d) {
      d.count += 1;
      d.sales += o.totals?.parts || 0;
    }
  }
  const productCounts = Object.fromEntries(productRows.map((r) => [r._id, r.count]));
  res.json({
    statusCounts,
    toDo: statusCounts.new + statusCounts.preparing,
    late,
    handedBack,
    today: { orders: todayRows[0]?.count || 0, sales: round2(todayRows[0]?.parts || 0), sellerGets: round2(todayRows[0]?.sellerGets || 0) },
    week: days.map((d) => ({ day: d.day, count: d.count, sales: round2(d.sales) })),
    products: {
      live: productCounts.live || 0,
      pending: productCounts.pending || 0,
      rejected: productCounts.rejected || 0,
      off: productCounts.off || 0,
      draft: productCounts.draft || 0,
      low: low.map((p) => ({ id: String(p._id), name: p.name, stock: p.stock, category: p.category, photo: (p.photos || [])[0] || "" })),
    },
    performance,
    balances: isOwner(req) ? balances : null,
    nextPayoutDay: orders.nextPayoutDay(settings),
    readyWithinMin: Number(settings.rules?.moveOrderAfterMin) || 45,
  });
});

function monthRange(req) {
  const tz = timezoneOf(req);
  const asked = String(req.query.month || "");
  let year;
  let month;
  if (/^\d{4}-\d{2}$/.test(asked)) {
    year = Number(asked.slice(0, 4));
    month = Number(asked.slice(5, 7)) - 1;
    if (month < 0 || month > 11 || year < 2020 || year > 2100) throw refuse(400, "BAD_MONTH", "Pick a month");
  } else {
    const w = clock.wallClock(tz, new Date());
    year = w.year;
    month = w.month;
  }
  // Counted from this month, in the seller's own calendar.
  const now = clock.wallClock(tz, new Date());
  const offset = year * 12 + month - (now.year * 12 + now.month);
  return {
    month: `${year}-${String(month + 1).padStart(2, "0")}`,
    from: clock.startOfBusinessMonth(tz, new Date(), offset),
    to: clock.startOfBusinessMonth(tz, new Date(), offset + 1),
  };
}

/** GET /statement?month=YYYY-MM (owner) */
const statement = handler(async (req, res) => {
  const range = monthRange(req);
  const [result, balances, first] = await Promise.all([
    orders.sellerStatement(req.seller, range),
    orders.sellerBalances(req.seller._id),
    ShopOrder.findOne({ seller_id: req.seller._id }).sort({ createdAt: 1 }).select("createdAt").lean(),
  ]);
  res.json({
    month: range.month,
    from: range.from,
    to: range.to,
    ...result,
    balances,
    firstOrderAt: first?.createdAt || null,
  });
});

module.exports = {
  login,
  me,
  changePassword,
  home,
  listOrders,
  getOrder,
  actOnOrder,
  listProducts,
  getProduct,
  createProduct,
  updateProduct,
  setProductStatus,
  checkSheet,
  listCars,
  statement,
  // For tests.
  SELLER_STEPS,
  MAX_FAILED,
};
