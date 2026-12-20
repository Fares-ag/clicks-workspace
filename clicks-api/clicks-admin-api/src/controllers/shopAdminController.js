/**
 * Sanad Parts, run from the admin portal (19 Dec 2026).
 *
 * A full admin sets the shop's figures (our share per category, fitting
 * fees, the delivery fee, what an order costs us), adds sellers and their
 * logins, approves products, keeps the car list, follows orders and clears
 * the "needs attention" list. The shapes and rules live in
 * clicks-shared/services/shopSettings.js, shopOrders.js and shopFitment.js
 * so the seller centre and the store share them later.
 */
const mongoose = require("mongoose");
const { ShopSettings, ShopSeller, ShopSellerUser, ShopProduct, ShopOrder, VehicleMake, VehicleModel, Vendor } = require("../../../clicks-shared/models");
const { SHOP_CATEGORIES } = require("../../../clicks-shared/models/ShopProduct");
const { ORDER_STATUSES, ATTENTION_KINDS } = require("../../../clicks-shared/models/ShopOrder");
const { str, num, normaliseEmail } = require("../../../clicks-shared/utils/coerce");
const { currentCountryCode } = require("../../../clicks-shared/utils/countryContext");
const { DEFAULT_COUNTRY_CODE } = require("../../../clicks-shared/services/countryRegistry");
const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");
const settingsService = require("../../../clicks-shared/services/shopSettings");
const orders = require("../../../clicks-shared/services/shopOrders");
const fitment = require("../../../clicks-shared/services/shopFitment");
const { hashPassword } = require("../utils/authUtils");
const { recordAudit } = require("../utils/auditLog");
const products = require("../services/shopProducts");
const { amountOf, shownProduct, productFieldsFrom } = products;

const { refuse, Refusal } = orders;
const MIN_PASSWORD = 10;
const MAX_IMPORT_ROWS = 2000;
const validId = (id) => mongoose.isValidObjectId(id);
const codeNow = () => currentCountryCode() || DEFAULT_COUNTRY_CODE || "QA";
const escapeRegex = (text) => String(text).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const isRefusal = (err) => err instanceof Refusal || Boolean(err && err.status && err.status < 500);

/** Wraps a handler: a refusal becomes its answer, anything else a 500. */
function handler(fn) {
  return async (req, res) => {
    try {
      await fn(req, res);
    } catch (err) {
      if (isRefusal(err)) {
        return res.status(err.status).json({ code: err.code || "REFUSED", message: err.message, ...(err.extra || {}) });
      }
      console.error("Shop admin error:", err);
      captureHandledError(err, req);
      res.status(500).json({ code: "SERVER", message: "Something went wrong on our side. Try again." });
    }
  };
}

const by = (req) => ({ kind: "admin", id: String(req.user?.id || "") });

function pctOf(body, key) {
  if (body[key] === undefined) return undefined;
  if (body[key] === null || body[key] === "") return null;
  const n = num(body[key], { min: 0, max: 100 });
  if (n == null) throw refuse(400, "BAD_PERCENT", `${key} is between 0 and 100`);
  return n;
}

function boolOf(body, key) {
  if (body[key] === undefined) return undefined;
  return body[key] === true || body[key] === "true";
}

function setIfGiven(target, key, value) {
  if (value !== undefined) target[key] = value;
}

/* ------------------------------------------------------------------ */
/* Settings                                                            */
/* ------------------------------------------------------------------ */

const getSettings = handler(async (req, res) => {
  const settings = await settingsService.getSettings();
  const example = { price: 395, category: "battery", withFitting: true, paidByCard: false };
  res.json({ settings: settingsService.plain(settings), example: settingsService.computeMargin(settings, example) });
});

const updateSettings = handler(async (req, res) => {
  const settings = await settingsService.getSettings();
  const before = settingsService.plain(settings);
  const body = req.body || {};

  setIfGiven(settings, "commissionPct", pctOf(body, "commissionPct") ?? undefined);
  setIfGiven(settings, "deliveryFee", amountOf(body, "deliveryFee"));

  if (body.categories && typeof body.categories === "object") {
    for (const c of SHOP_CATEGORIES) {
      const given = body.categories[c];
      if (!given || typeof given !== "object") continue;
      const cat = settings.categories[c] || {};
      const share = pctOf(given, "sharePct");
      if (share !== undefined && share !== null) cat.sharePct = share;
      setIfGiven(cat, "fittingFee", amountOf(given, "fittingFee"));
      setIfGiven(cat, "fittingOffered", boolOf(given, "fittingOffered"));
      settings.categories[c] = cat;
    }
    settings.markModified("categories");
  }
  if (body.costs && typeof body.costs === "object") {
    const share = pctOf(body.costs, "cardFeePct");
    if (share !== undefined && share !== null) settings.costs.cardFeePct = share;
    setIfGiven(settings.costs, "technicianPerFitting", amountOf(body.costs, "technicianPerFitting"));
    setIfGiven(settings.costs, "deliveryToUs", amountOf(body.costs, "deliveryToUs"));
    setIfGiven(settings.costs, "supportPerOrder", amountOf(body.costs, "supportPerOrder"));
  }
  if (body.rules && typeof body.rules === "object") {
    setIfGiven(settings.rules, "remindSellerAfterMin", amountOf(body.rules, "remindSellerAfterMin", { min: 1, max: 1440 }));
    setIfGiven(settings.rules, "moveOrderAfterMin", amountOf(body.rules, "moveOrderAfterMin", { min: 1, max: 1440 }));
    setIfGiven(settings.rules, "holdPayoutWhileClaim", boolOf(body.rules, "holdPayoutWhileClaim"));
    setIfGiven(settings.rules, "cancellationFee", amountOf(body.rules, "cancellationFee"));
  }
  if (body.payouts && typeof body.payouts === "object") {
    setIfGiven(settings.payouts, "dayOfWeek", amountOf(body.payouts, "dayOfWeek", { min: 0, max: 6 }));
    setIfGiven(settings.payouts, "daysAfterDelivery", amountOf(body.payouts, "daysAfterDelivery", { max: 60 }));
    setIfGiven(settings.payouts, "claimWindowDays", amountOf(body.payouts, "claimWindowDays", { max: 365 }));
  }
  if (body.cars && typeof body.cars === "object") {
    setIfGiven(settings.cars, "yearFrom", amountOf(body.cars, "yearFrom", { min: 1950, max: 2100 }));
    setIfGiven(settings.cars, "yearTo", amountOf(body.cars, "yearTo", { min: 1950, max: 2100 }));
    if (settings.cars.yearFrom > settings.cars.yearTo) throw refuse(400, "BAD_YEARS", "The first year comes before the last");
  }
  if (body.store && typeof body.store === "object") {
    for (const k of ["phone", "licenceNumber", "commercialRegistration"]) {
      if (body.store[k] !== undefined) settings.store[k] = str(body.store[k], { maxLength: 80 }).trim();
    }
  }
  await settings.save();
  await recordAudit({ req, action: "shop_settings_update", entityType: "ShopSettings", entityId: settings._id, changes: { before, after: settingsService.plain(settings) } });
  res.json({ settings: settingsService.plain(settings), example: settingsService.computeMargin(settings, { price: 395, category: "battery" }) });
});

/** The margin for any figures, for the calculator on the Settings page (nothing saved). */
const previewMargin = handler(async (req, res) => {
  const settings = await settingsService.getSettings();
  const draft = settings.toObject();
  const body = req.body || {};
  // The page sends the figures as typed, before saving, so the owner sees the effect first.
  if (body.settings && typeof body.settings === "object") {
    const s = body.settings;
    if (s.commissionPct != null) draft.commissionPct = num(s.commissionPct, { min: 0, max: 100 }) ?? draft.commissionPct;
    if (s.deliveryFee != null) draft.deliveryFee = num(s.deliveryFee, { min: 0 }) ?? draft.deliveryFee;
    if (s.categories) {
      for (const c of SHOP_CATEGORIES) {
        if (!s.categories[c]) continue;
        draft.categories[c] = draft.categories[c] || {};
        if (s.categories[c].sharePct != null) draft.categories[c].sharePct = num(s.categories[c].sharePct, { min: 0, max: 100 }) ?? draft.categories[c].sharePct;
        if (s.categories[c].fittingFee != null) draft.categories[c].fittingFee = num(s.categories[c].fittingFee, { min: 0 }) ?? draft.categories[c].fittingFee;
      }
    }
    if (s.costs) {
      for (const k of ["cardFeePct", "technicianPerFitting", "deliveryToUs", "supportPerOrder"]) {
        if (s.costs[k] != null) draft.costs[k] = num(s.costs[k], { min: 0 }) ?? draft.costs[k];
      }
    }
  }
  const example = {
    price: num(body.price, { min: 0 }) ?? 395,
    category: SHOP_CATEGORIES.includes(body.category) ? body.category : "battery",
    withFitting: body.withFitting !== false && body.withFitting !== "false",
    paidByCard: body.paidByCard === true || body.paidByCard === "true",
    qty: num(body.qty, { min: 1, max: 20, integer: true }) ?? 1,
  };
  res.json({ margin: settingsService.computeMargin(draft, example), example });
});

/* ------------------------------------------------------------------ */
/* Sellers                                                             */
/* ------------------------------------------------------------------ */

function shownSeller(s) {
  const o = s.toObject ? s.toObject() : s;
  return {
    id: String(o._id),
    name: o.name,
    nameAr: o.nameAr || "",
    contactPerson: o.contactPerson || "",
    phone: o.phone || "",
    email: o.email || "",
    address: o.address || { text: "", lat: null, lng: null },
    hasCourier: o.hasCourier !== false,
    categories: o.categories || [],
    commissionPct: o.commissionPct == null ? null : Number(o.commissionPct),
    status: o.status,
    autoApprove: Boolean(o.autoApprove),
    vendor_id: o.vendor_id ? String(o.vendor_id) : null,
    logo: o.logo || "",
    notes: o.notes || "",
    createdAt: o.createdAt,
  };
}

const shownUser = (u) => ({
  id: String(u._id),
  name: u.name,
  email: u.email,
  phone: u.phone || "",
  role: u.role,
  isActive: u.isActive !== false,
  lastLoginAt: u.lastLoginAt || null,
});

async function sellerFieldsFrom(body) {
  const out = {};
  if (body.name !== undefined) {
    const name = str(body.name, { maxLength: 200 }).trim();
    if (!name) throw refuse(400, "MISSING", "The seller needs a name");
    out.name = name;
  }
  if (body.nameAr !== undefined) out.nameAr = str(body.nameAr, { maxLength: 200 }).trim();
  if (body.contactPerson !== undefined) out.contactPerson = str(body.contactPerson, { maxLength: 120 }).trim();
  if (body.phone !== undefined) out.phone = str(body.phone, { maxLength: 40 }).trim();
  if (body.email !== undefined) out.email = normaliseEmail(body.email);
  if (body.notes !== undefined) out.notes = str(body.notes, { maxLength: 2000 });
  if (body.logo !== undefined) out.logo = str(body.logo, { maxLength: 600000 });
  if (body.hasCourier !== undefined) out.hasCourier = boolOf(body, "hasCourier");
  if (body.autoApprove !== undefined) out.autoApprove = boolOf(body, "autoApprove");
  if (body.commissionPct !== undefined) out.commissionPct = pctOf(body, "commissionPct");
  if (body.status !== undefined) {
    if (!["new", "active", "paused"].includes(body.status)) throw refuse(400, "BAD_STATUS", "A seller is new, active or paused");
    out.status = body.status;
  }
  if (body.categories !== undefined) {
    if (!Array.isArray(body.categories)) throw refuse(400, "BAD_CATEGORIES", "Choose the categories from the list");
    const picked = [...new Set(body.categories.map((c) => str(c, { maxLength: 20 })))];
    if (picked.some((c) => !SHOP_CATEGORIES.includes(c))) throw refuse(400, "BAD_CATEGORIES", "Choose the categories from the list");
    out.categories = picked;
  }
  if (body.address !== undefined) {
    const a = body.address && typeof body.address === "object" ? body.address : {};
    out.address = {
      text: str(a.text, { maxLength: 400 }).trim(),
      lat: num(a.lat, { min: -90, max: 90 }),
      lng: num(a.lng, { min: -180, max: 180 }),
    };
  }
  if (body.vendor_id !== undefined) {
    if (body.vendor_id === null || body.vendor_id === "") out.vendor_id = null;
    else {
      if (!validId(body.vendor_id)) throw refuse(400, "BAD_VENDOR", "Choose the supplier from the finance list");
      const vendor = await Vendor.findById(body.vendor_id).select("_id").lean();
      if (!vendor) throw refuse(404, "NO_VENDOR", "That supplier is not on the finance list");
      out.vendor_id = vendor._id;
    }
  }
  return out;
}

const listSellers = handler(async (req, res) => {
  const q = str(req.query.q, { maxLength: 100 }).trim();
  const filter = {};
  if (q) filter.$or = [{ name: new RegExp(escapeRegex(q), "i") }, { nameAr: new RegExp(escapeRegex(q), "i") }, { phone: new RegExp(escapeRegex(q), "i") }];
  if (req.query.status && ["new", "active", "paused"].includes(req.query.status)) filter.status = req.query.status;
  const sellers = await ShopSeller.find(filter).sort({ name: 1 }).lean();
  const ids = sellers.map((s) => s._id);
  const [products, orderRows] = await Promise.all([
    ShopProduct.aggregate([{ $match: { seller_id: { $in: ids } } }, { $group: { _id: { seller: "$seller_id", status: "$status" }, n: { $sum: 1 } } }]),
    ShopOrder.aggregate([{ $match: { seller_id: { $in: ids }, status: { $ne: "cancelled" } } }, { $group: { _id: "$seller_id", n: { $sum: 1 } } }]),
  ]);
  const counts = new Map();
  for (const p of products) {
    const key = String(p._id.seller);
    const c = counts.get(key) || { live: 0, pending: 0, total: 0 };
    c.total += p.n;
    if (p._id.status === "live") c.live += p.n;
    if (p._id.status === "pending") c.pending += p.n;
    counts.set(key, c);
  }
  const orderCounts = new Map(orderRows.map((r) => [String(r._id), r.n]));
  // On-time rate, claims and standing, so the seller cards can show them.
  const perf = new Map((await orders.sellerTable()).map((r) => [r.id, r]));
  res.json({
    sellers: sellers.map((s) => {
      const p = perf.get(String(s._id));
      return {
        ...shownSeller(s),
        products: counts.get(String(s._id)) || { live: 0, pending: 0, total: 0 },
        orders: orderCounts.get(String(s._id)) || 0,
        performance: p ? { sharePct: p.sharePct, onTimePct: p.onTimePct, claims: p.claims, sales: p.sales, standing: p.standing } : null,
      };
    }),
  });
});

const createSeller = handler(async (req, res) => {
  const fields = await sellerFieldsFrom(req.body || {});
  if (!fields.name) throw refuse(400, "MISSING", "The seller needs a name");
  const seller = await ShopSeller.create({ countryCode: codeNow(), ...fields, createdBy: req.user?.id || null });
  await recordAudit({ req, action: "shop_seller_create", entityType: "ShopSeller", entityId: seller._id, changes: { after: shownSeller(seller) } });
  res.status(201).json({ seller: shownSeller(seller) });
});

const getSeller = handler(async (req, res) => {
  if (!validId(req.params.id)) throw refuse(404, "NOT_FOUND", "Seller not found");
  const seller = await ShopSeller.findById(req.params.id);
  if (!seller) throw refuse(404, "NOT_FOUND", "Seller not found");
  const [users, products, recent, vendor] = await Promise.all([
    ShopSellerUser.find({ seller_id: seller._id }).sort({ createdAt: 1 }).lean(),
    ShopProduct.find({ seller_id: seller._id }).sort({ updatedAt: -1 }).limit(200).lean(),
    ShopOrder.find({ seller_id: seller._id }).sort({ createdAt: -1 }).limit(30).lean(),
    seller.vendor_id ? Vendor.findById(seller.vendor_id).select("name").lean() : null,
  ]);
  const table = (await orders.sellerTable()).find((r) => r.id === String(seller._id)) || null;
  res.json({
    seller: { ...shownSeller(seller), vendorName: vendor?.name || "" },
    users: users.map(shownUser),
    products: products.map(shownProduct),
    orders: recent.map(shownOrderRow),
    performance: table,
  });
});

const updateSeller = handler(async (req, res) => {
  if (!validId(req.params.id)) throw refuse(404, "NOT_FOUND", "Seller not found");
  const seller = await ShopSeller.findById(req.params.id);
  if (!seller) throw refuse(404, "NOT_FOUND", "Seller not found");
  const before = shownSeller(seller);
  const fields = await sellerFieldsFrom(req.body || {});
  Object.assign(seller, fields);
  await seller.save();
  // Paused: its products leave the store until it is back.
  await recordAudit({ req, action: "shop_seller_update", entityType: "ShopSeller", entityId: seller._id, changes: { before, after: shownSeller(seller) } });
  res.json({ seller: shownSeller(seller) });
});

const createUser = handler(async (req, res) => {
  if (!validId(req.params.id)) throw refuse(404, "NOT_FOUND", "Seller not found");
  const seller = await ShopSeller.findById(req.params.id);
  if (!seller) throw refuse(404, "NOT_FOUND", "Seller not found");
  const name = str(req.body?.name, { maxLength: 120 }).trim();
  const email = normaliseEmail(req.body?.email);
  const password = str(req.body?.password, { maxLength: 200 });
  const role = req.body?.role === "owner" ? "owner" : "staff";
  if (!name || !email) throw refuse(400, "MISSING", "A login needs a name and an email");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw refuse(400, "BAD_EMAIL", "That email does not look right");
  if (password.length < MIN_PASSWORD) throw refuse(400, "SHORT_PASSWORD", `The password needs at least ${MIN_PASSWORD} characters`);
  if (await ShopSellerUser.exists({ email })) throw refuse(409, "EMAIL_TAKEN", "A login with this email already exists");
  const user = await ShopSellerUser.create({
    seller_id: seller._id,
    name,
    email,
    phone: str(req.body?.phone, { maxLength: 40 }).trim(),
    password: await hashPassword(password),
    role,
  });
  await recordAudit({ req, action: "shop_seller_user_create", entityType: "ShopSellerUser", entityId: user._id, changes: { after: shownUser(user) } });
  res.status(201).json({ user: shownUser(user) });
});

const updateUser = handler(async (req, res) => {
  if (!validId(req.params.id) || !validId(req.params.userId)) throw refuse(404, "NOT_FOUND", "Login not found");
  const user = await ShopSellerUser.findOne({ _id: req.params.userId, seller_id: req.params.id });
  if (!user) throw refuse(404, "NOT_FOUND", "Login not found");
  const before = shownUser(user);
  const body = req.body || {};
  if (body.name !== undefined) {
    const name = str(body.name, { maxLength: 120 }).trim();
    if (!name) throw refuse(400, "MISSING", "The login needs a name");
    user.name = name;
  }
  if (body.phone !== undefined) user.phone = str(body.phone, { maxLength: 40 }).trim();
  if (body.role !== undefined) user.role = body.role === "owner" ? "owner" : "staff";
  if (body.isActive !== undefined) {
    user.isActive = boolOf(body, "isActive");
    if (!user.isActive) user.tokenVersion += 1;
  }
  await user.save();
  await recordAudit({ req, action: "shop_seller_user_update", entityType: "ShopSellerUser", entityId: user._id, changes: { before, after: shownUser(user) } });
  res.json({ user: shownUser(user) });
});

const resetUserPassword = handler(async (req, res) => {
  if (!validId(req.params.id) || !validId(req.params.userId)) throw refuse(404, "NOT_FOUND", "Login not found");
  const user = await ShopSellerUser.findOne({ _id: req.params.userId, seller_id: req.params.id });
  if (!user) throw refuse(404, "NOT_FOUND", "Login not found");
  const password = str(req.body?.password, { maxLength: 200 });
  if (password.length < MIN_PASSWORD) throw refuse(400, "SHORT_PASSWORD", `The password needs at least ${MIN_PASSWORD} characters`);
  user.password = await hashPassword(password);
  user.tokenVersion += 1;
  // A login locked after wrong passwords opens again with the new one.
  user.failedLogins = 0;
  user.lockedUntil = null;
  await user.save();
  await recordAudit({ req, action: "shop_seller_user_reset_password", entityType: "ShopSellerUser", entityId: user._id, changes: {} });
  res.json({ ok: true });
});

/* ------------------------------------------------------------------ */
/* Products                                                            */
/* ------------------------------------------------------------------ */

const listProducts = handler(async (req, res) => {
  const filter = {};
  if (req.query.seller && validId(req.query.seller)) filter.seller_id = req.query.seller;
  if (req.query.status && ["draft", "pending", "live", "off", "rejected"].includes(req.query.status)) filter.status = req.query.status;
  if (req.query.category && SHOP_CATEGORIES.includes(req.query.category)) filter.category = req.query.category;
  const q = str(req.query.q, { maxLength: 100 }).trim();
  if (q) {
    const re = new RegExp(escapeRegex(q), "i");
    filter.$or = [{ name: re }, { nameAr: re }, { partNumber: re }, { brand: re }];
  }
  const limit = Math.min(500, num(req.query.limit, { min: 1, max: 500, integer: true }) || 200);
  const products = await ShopProduct.find(filter).sort({ status: 1, updatedAt: -1 }).limit(limit).lean();
  const sellerIds = [...new Set(products.map((p) => String(p.seller_id)))];
  const sellers = await ShopSeller.find({ _id: { $in: sellerIds } }).select("name").lean();
  const names = new Map(sellers.map((s) => [String(s._id), s.name]));
  const pending = await ShopProduct.countDocuments({ status: "pending" });
  res.json({ products: products.map((p) => shownProduct({ ...p, sellerName: names.get(String(p.seller_id)) || "" })), pendingCount: pending });
});

const getProduct = handler(async (req, res) => {
  if (!validId(req.params.productId)) throw refuse(404, "NOT_FOUND", "Part not found");
  const product = await ShopProduct.findById(req.params.productId).lean();
  if (!product) throw refuse(404, "NOT_FOUND", "Part not found");
  const seller = await ShopSeller.findById(product.seller_id).select("name").lean();
  res.json({ product: shownProduct({ ...product, sellerName: seller?.name || "" }) });
});

const createProduct = handler(async (req, res) => {
  const body = req.body || {};
  if (!validId(body.seller_id)) throw refuse(400, "MISSING", "Choose the seller");
  const seller = await ShopSeller.findById(body.seller_id);
  if (!seller) throw refuse(404, "NO_SELLER", "Seller not found");
  const fields = await productFieldsFrom(body, { creating: true });
  const { sheetResult, ...saved } = fields;
  // Added by Sanad on the seller's behalf: live at once, unless asked to hold it.
  const status = body.status === "pending" ? "pending" : body.status === "draft" ? "draft" : "live";
  const product = await ShopProduct.create({
    countryCode: codeNow(),
    seller_id: seller._id,
    ...saved,
    status,
    approvedAt: status === "live" ? new Date() : null,
    approvedBy: status === "live" ? req.user?.id || null : null,
  });
  await recordAudit({ req, action: "shop_product_create", entityType: "ShopProduct", entityId: product._id, changes: { after: { name: product.name, price: product.price, status } } });
  res.status(201).json({ product: shownProduct(product), sheetResult: sheetResult || null });
});

const updateProduct = handler(async (req, res) => {
  if (!validId(req.params.productId)) throw refuse(404, "NOT_FOUND", "Part not found");
  const product = await ShopProduct.findById(req.params.productId);
  if (!product) throw refuse(404, "NOT_FOUND", "Part not found");
  const before = shownProduct(product);
  const { sheetResult, ...fields } = await productFieldsFrom(req.body || {});
  Object.assign(product, fields);
  await product.save();
  await recordAudit({ req, action: "shop_product_update", entityType: "ShopProduct", entityId: product._id, changes: { before: { price: before.price, stock: before.stock, status: before.status }, after: { price: product.price, stock: product.stock, status: product.status } } });
  res.json({ product: shownProduct(product), sheetResult: sheetResult || null });
});

/** approve: live; reject: with the reason; off / on: hide or show again. */
const setProductStatus = handler(async (req, res) => {
  if (!validId(req.params.productId)) throw refuse(404, "NOT_FOUND", "Part not found");
  const product = await ShopProduct.findById(req.params.productId);
  if (!product) throw refuse(404, "NOT_FOUND", "Part not found");
  const action = str(req.body?.action, { maxLength: 20 });
  const before = product.status;
  if (action === "approve") {
    product.status = "live";
    product.rejectReason = "";
    product.approvedAt = new Date();
    product.approvedBy = req.user?.id || null;
  } else if (action === "reject") {
    const reason = str(req.body?.reason, { maxLength: 500 }).trim();
    if (!reason) throw refuse(400, "MISSING", "Tell the seller why it was refused");
    product.status = "rejected";
    product.rejectReason = reason;
  } else if (action === "off") {
    product.status = "off";
  } else if (action === "on") {
    product.status = "live";
  } else {
    throw refuse(400, "BAD_ACTION", "The action is approve, reject, off or on");
  }
  await product.save();
  await recordAudit({ req, action: `shop_product_${action}`, entityType: "ShopProduct", entityId: product._id, changes: { status: { from: before, to: product.status }, reason: product.rejectReason || undefined } });
  res.json({ product: shownProduct(product) });
});

/** Checks a pasted sheet against the car list without saving anything. */
const checkSheet = handler(async (req, res) => {
  const sheet = str(req.body?.sheet, { maxLength: 200000 });
  const rows = fitment.splitSheet(sheet);
  if (rows.length > MAX_IMPORT_ROWS) throw refuse(400, "TOO_MANY", `At most ${MAX_IMPORT_ROWS} rows at a time`);
  const { fits, unmatched } = await fitment.matchRows(rows);
  res.json({ matched: fits.length, fits, unmatched });
});

/* ------------------------------------------------------------------ */
/* Cars                                                                */
/* ------------------------------------------------------------------ */

const listCars = handler(async (req, res) => {
  res.json(await products.carList());
});

const updateModelYears = handler(async (req, res) => {
  if (!validId(req.params.modelId)) throw refuse(404, "NOT_FOUND", "Model not found");
  const model = await VehicleModel.findById(req.params.modelId);
  if (!model) throw refuse(404, "NOT_FOUND", "Model not found");
  const body = req.body || {};
  const yearFrom = body.yearFrom === null || body.yearFrom === "" ? null : num(body.yearFrom, { min: 1950, max: 2100, integer: true });
  const yearTo = body.yearTo === null || body.yearTo === "" ? null : num(body.yearTo, { min: 1950, max: 2100, integer: true });
  if (body.yearFrom !== undefined && yearFrom === undefined) throw refuse(400, "BAD_YEARS", "Years are four digits");
  if (yearFrom != null && yearTo != null && yearFrom > yearTo) throw refuse(400, "BAD_YEARS", "The first year comes before the last");
  if (body.yearFrom !== undefined) model.yearFrom = yearFrom;
  if (body.yearTo !== undefined) model.yearTo = yearTo;
  await model.save();
  res.json({ model: { id: String(model._id), name: model.modelName, yearFrom: model.yearFrom, yearTo: model.yearTo } });
});

/**
 * Adds makes and models from a pasted sheet of "Make, Model, Years" rows.
 * A make or model we already have is kept; years fill in where empty.
 */
const importCars = handler(async (req, res) => {
  const rows = fitment.splitSheet(str(req.body?.sheet, { maxLength: 400000 }));
  if (!rows.length) throw refuse(400, "EMPTY", "Paste rows of Make, Model, Years");
  if (rows.length > MAX_IMPORT_ROWS) throw refuse(400, "TOO_MANY", `At most ${MAX_IMPORT_ROWS} rows at a time`);
  let addedMakes = 0;
  let addedModels = 0;
  let updatedYears = 0;
  const skipped = [];
  for (const [makeText = "", modelText = "", yearsText = ""] of rows) {
    const makeName = makeText.trim();
    const modelName = modelText.trim();
    if (!makeName) continue;
    let make = await VehicleMake.findOne({ makeName: new RegExp(`^${escapeRegex(makeName)}$`, "i") });
    if (!make) {
      make = await VehicleMake.create({ makeName, isActive: true });
      addedMakes += 1;
    }
    if (!modelName) continue;
    const years = fitment.parseYears(yearsText);
    if (years === null) {
      skipped.push({ row: `${makeName}, ${modelName}, ${yearsText}`, reason: "years" });
      continue;
    }
    let model = await VehicleModel.findOne({ makeId: make._id, modelName: new RegExp(`^${escapeRegex(modelName)}$`, "i") });
    if (!model) {
      model = await VehicleModel.create({ makeId: make._id, modelName, isActive: true, yearFrom: years.yearFrom, yearTo: years.yearTo });
      addedModels += 1;
    } else if ((years.yearFrom != null && model.yearFrom == null) || (years.yearTo != null && model.yearTo == null)) {
      if (model.yearFrom == null) model.yearFrom = years.yearFrom;
      if (model.yearTo == null) model.yearTo = years.yearTo;
      await model.save();
      updatedYears += 1;
    }
  }
  await recordAudit({ req, action: "shop_cars_import", entityType: "VehicleModel", entityId: req.user?.id, changes: { addedMakes, addedModels, updatedYears, skipped: skipped.length } });
  res.json({ addedMakes, addedModels, updatedYears, skipped });
});

/* ------------------------------------------------------------------ */
/* Orders                                                              */
/* ------------------------------------------------------------------ */

function shownOrderRow(o) {
  return {
    id: String(o._id),
    number: o.number,
    seller_id: String(o.seller_id),
    sellerName: o.sellerName || undefined,
    customer: { name: o.customer?.name || "", phone: o.customer?.phone || "" },
    car: o.car ? { makeName: o.car.makeName || "", modelName: o.car.modelName || "", year: o.car.year || null, plate: o.car.plate || "" } : null,
    items: (o.items || []).map((i) => ({ name: i.name, qty: i.qty, category: i.category, unitPrice: i.unitPrice })),
    mode: o.mode,
    status: o.status,
    totals: o.totals,
    payment: o.payment,
    payout: o.payout,
    attention: o.attention?.kind && !o.attention.resolvedAt ? { kind: o.attention.kind, since: o.attention.since, note: o.attention.note } : null,
    readyBy: o.readyBy,
    readyAt: o.readyAt || null,
    slot: o.slot || {},
    source: o.source,
    createdAt: o.createdAt,
    updatedAt: o.updatedAt,
  };
}

function shownOrder(o) {
  const row = shownOrderRow(o);
  return {
    ...row,
    items: o.items || [],
    address: o.address || {},
    pickupCode: o.pickupCode || "",
    job_id: o.job_id ? String(o.job_id) : null,
    technician_id: o.technician_id ? String(o.technician_id) : null,
    claim: o.claim || {},
    commissionDue: o.commissionDue || { status: "none" },
    cancellation: o.cancellation || {},
    movedFrom: o.movedFrom ? String(o.movedFrom) : null,
    events: o.events || [],
    note: o.note || "",
    attentionHistory: o.attention?.kind ? o.attention : null,
    nextSteps: orders.NEXT[o.status] || [],
  };
}

async function withSellerNames(list) {
  const ids = [...new Set(list.map((o) => String(o.seller_id)))];
  const sellers = await ShopSeller.find({ _id: { $in: ids } }).select("name").lean();
  const names = new Map(sellers.map((s) => [String(s._id), s.name]));
  return list.map((o) => ({ ...o, sellerName: names.get(String(o.seller_id)) || "" }));
}

const listOrders = handler(async (req, res) => {
  await orders.flagLateOrders();
  const filter = {};
  if (req.query.status && ORDER_STATUSES.includes(req.query.status)) filter.status = req.query.status;
  if (req.query.open === "true") filter.status = { $in: orders.OPEN_STATUSES };
  if (req.query.seller && validId(req.query.seller)) filter.seller_id = req.query.seller;
  if (req.query.mode && ["delivery", "fitting"].includes(req.query.mode)) filter.mode = req.query.mode;
  if (req.query.attention === "true") {
    filter["attention.kind"] = { $ne: null };
    filter["attention.resolvedAt"] = null;
  }
  const q = str(req.query.q, { maxLength: 100 }).trim();
  if (q) {
    const re = new RegExp(escapeRegex(q), "i");
    filter.$or = [{ number: re }, { "customer.name": re }, { "customer.phone": re }, { "car.plate": re }];
  }
  const limit = Math.min(500, num(req.query.limit, { min: 1, max: 500, integer: true }) || 200);
  const list = await ShopOrder.find(filter).sort({ createdAt: -1 }).limit(limit).lean();
  res.json({ orders: (await withSellerNames(list)).map(shownOrderRow) });
});

const getOrder = handler(async (req, res) => {
  if (!validId(req.params.orderId)) throw refuse(404, "NOT_FOUND", "Order not found");
  const order = await ShopOrder.findById(req.params.orderId).lean();
  if (!order) throw refuse(404, "NOT_FOUND", "Order not found");
  const [named] = await withSellerNames([order]);
  const seller = await ShopSeller.findById(order.seller_id).lean();
  // Other sellers that have the same part live, for "send to another seller".
  const partNumbers = order.items.map((i) => i.partNumber).filter(Boolean);
  const alternatives = partNumbers.length
    ? await ShopProduct.find({ partNumber: { $in: partNumbers }, status: "live", seller_id: { $ne: order.seller_id } }).select("seller_id name price stock partNumber").lean()
    : [];
  const altSellers = await ShopSeller.find({ _id: { $in: alternatives.map((a) => a.seller_id) }, status: { $ne: "paused" } }).select("name").lean();
  const altNames = new Map(altSellers.map((s) => [String(s._id), s.name]));
  res.json({
    order: shownOrder(named),
    seller: seller ? shownSeller(seller) : null,
    alternatives: alternatives
      .filter((a) => altNames.has(String(a.seller_id)))
      .map((a) => ({ sellerId: String(a.seller_id), sellerName: altNames.get(String(a.seller_id)), productId: String(a._id), name: a.name, price: a.price, stock: a.stock })),
  });
});

/** An order placed by the office for a customer who called. */
const createOrder = handler(async (req, res) => {
  const body = req.body || {};
  if (!validId(body.seller_id)) throw refuse(400, "MISSING", "Choose the seller");
  const items = Array.isArray(body.items) ? body.items : [];
  for (const i of items) if (!i || !validId(i.product_id)) throw refuse(400, "BAD_ITEMS", "Each line names a part");
  const customer = body.customer && typeof body.customer === "object" ? body.customer : {};
  const car = body.car && typeof body.car === "object" ? body.car : {};
  const address = body.address && typeof body.address === "object" ? body.address : {};
  const slot = body.slot && typeof body.slot === "object" ? body.slot : {};
  const phone = str(customer.phone, { maxLength: 40 }).trim();
  if (!phone) throw refuse(400, "MISSING", "The customer's phone is needed");
  const order = await orders.createOrder({
    seller_id: body.seller_id,
    items: items.map((i) => ({ product_id: i.product_id, qty: num(i.qty, { min: 1, max: 20, integer: true }) || 1 })),
    mode: body.mode === "delivery" ? "delivery" : "fitting",
    source: "office",
    customer: { name: str(customer.name, { maxLength: 120 }).trim(), phone, email: normaliseEmail(customer.email) },
    car: {
      makeId: validId(car.makeId) ? car.makeId : null,
      modelId: validId(car.modelId) ? car.modelId : null,
      makeName: str(car.makeName, { maxLength: 100 }),
      modelName: str(car.modelName, { maxLength: 100 }),
      year: num(car.year, { min: 1950, max: 2100, integer: true }),
      plate: str(car.plate, { maxLength: 20 }).trim(),
    },
    address: {
      text: str(address.text, { maxLength: 400 }).trim(),
      zone: str(address.zone, { maxLength: 20 }),
      street: str(address.street, { maxLength: 20 }),
      building: str(address.building, { maxLength: 20 }),
      lat: num(address.lat, { min: -90, max: 90 }),
      lng: num(address.lng, { min: -180, max: 180 }),
    },
    slot: { date: str(slot.date, { maxLength: 10 }), from: str(slot.from, { maxLength: 5 }), to: str(slot.to, { maxLength: 5 }) },
    note: str(body.note, { maxLength: 1000 }),
    by: by(req),
  });
  await recordAudit({ req, action: "shop_order_create", entityType: "ShopOrder", entityId: order._id, changes: { number: order.number, totals: order.totals, mode: order.mode } });
  const [named] = await withSellerNames([order.toObject()]);
  res.status(201).json({ order: shownOrder(named) });
});

const actOnOrder = handler(async (req, res) => {
  if (!validId(req.params.orderId)) throw refuse(404, "NOT_FOUND", "Order not found");
  const order = await ShopOrder.findById(req.params.orderId);
  if (!order) throw refuse(404, "NOT_FOUND", "Order not found");
  const body = req.body || {};
  const action = str(body.action, { maxLength: 30 });
  const before = { status: order.status, attention: order.attention?.kind || null, payout: order.payout?.status };
  const args = {
    by: by(req),
    to: ORDER_STATUSES.includes(body.to) ? body.to : undefined,
    note: str(body.note, { maxLength: 500 }).trim(),
    reason: str(body.reason, { maxLength: 500 }).trim(),
    resolution: str(body.resolution, { maxLength: 20 }),
    reference: str(body.reference, { maxLength: 80 }).trim(),
    sellerId: validId(body.sellerId) ? body.sellerId : undefined,
    productId: validId(body.productId) ? body.productId : undefined,
    fee: body.fee === undefined ? undefined : num(body.fee, { min: 0, max: 100000 }),
    photos: Array.isArray(body.photos) ? body.photos.slice(0, 6).map((p) => str(p, { maxLength: 600000 })) : undefined,
  };
  if (action === "status" && !args.to) throw refuse(400, "MISSING", "Say which step the order takes");
  await orders.applyAction(order, action, args);
  await recordAudit({
    req,
    action: `shop_order_${action}`,
    entityType: "ShopOrder",
    entityId: order._id,
    changes: { number: order.number, before, after: { status: order.status, attention: order.attention?.kind || null, payout: order.payout?.status }, note: args.note || args.reason || undefined },
  });
  const [named] = await withSellerNames([order.toObject()]);
  res.json({ order: shownOrder(named) });
});

/* ------------------------------------------------------------------ */
/* Overview and attention                                              */
/* ------------------------------------------------------------------ */

const getOverview = handler(async (req, res) => {
  const [figures, sellers, recent] = await Promise.all([orders.overview(), orders.sellerTable(), ShopOrder.find({}).sort({ createdAt: -1 }).limit(8).lean()]);
  const pendingProducts = await ShopProduct.countDocuments({ status: "pending" });
  // A category with one seller: the store stops when that seller does.
  const perCategory = await ShopProduct.aggregate([{ $match: { status: "live" } }, { $group: { _id: "$category", sellers: { $addToSet: "$seller_id" } } }]);
  const thin = new Set(perCategory.filter((c) => c.sellers.length === 1).map((c) => c._id));
  const thinCategories = SHOP_CATEGORIES.filter((c) => thin.has(c)); // always in the same order
  res.json({ ...figures, pendingProducts, thinCategories, sellers, recent: (await withSellerNames(recent)).map(shownOrderRow) });
});

const listAttention = handler(async (req, res) => {
  await orders.flagLateOrders();
  const list = await ShopOrder.find({ "attention.kind": { $ne: null }, "attention.resolvedAt": null }).sort({ "attention.since": 1 }).lean();
  const named = await withSellerNames(list);
  const groups = Object.fromEntries(ATTENTION_KINDS.map((k) => [k, []]));
  for (const o of named) groups[o.attention.kind].push(shownOrderRow(o));
  const settings = await settingsService.getSettings();
  res.json({ groups, total: list.length, rules: settings.rules });
});

module.exports = {
  getSettings,
  updateSettings,
  previewMargin,
  listSellers,
  createSeller,
  getSeller,
  updateSeller,
  createUser,
  updateUser,
  resetUserPassword,
  listProducts,
  getProduct,
  createProduct,
  updateProduct,
  setProductStatus,
  checkSheet,
  listCars,
  updateModelYears,
  importCars,
  listOrders,
  getOrder,
  createOrder,
  actOnOrder,
  getOverview,
  listAttention,
};
