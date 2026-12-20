/**
 * The Sanad Parts store (step 3 of the shop, 19 Dec 2026): what the public
 * customer website reads and the orders it places, at /api/store.
 *
 * Anyone may browse. To place an order, or see one's orders, a customer
 * signs in with a phone number and a six-digit code sent by text: no
 * account and no password. The code goes out through the technician API,
 * which sends every text (routes/shopTextRoutes.js there).
 *
 * What a customer sees of a product: the customer's price (the seller's
 * price, or its sale price), the seller's name, the warranty, whether it
 * fits the chosen car, and the fitting and delivery fees. Never Sanad's
 * share, the seller's payout, or the pickup code the technician shows.
 *
 * A cart holding parts from two sellers becomes two orders, one per seller,
 * as the order model has it (models/ShopOrder.js). Money is paid when the
 * part arrives (to the seller's courier) or when it is fitted (to the Sanad
 * RSA technician); card payment comes later.
 */
const crypto = require("crypto");
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");
const { ShopProduct, ShopSeller, ShopOrder, VehicleMake, VehicleModel } = require("../../../clicks-shared/models");
const ShopSignInCode = require("../../../clicks-shared/models/ShopSignInCode");
const { SHOP_CATEGORIES } = require("../../../clicks-shared/models/ShopProduct");
const { str, num } = require("../../../clicks-shared/utils/coerce");
const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");
const { normalizePhoneForCountry } = require("../../../clicks-shared/utils/phone");
const { reserveOtpSend } = require("../../../clicks-shared/utils/otpSendGuard");
const registry = require("../../../clicks-shared/services/countryRegistry");
const { continueInCountryScope } = require("../../../clicks-shared/utils/countryContext");
const settingsService = require("../../../clicks-shared/services/shopSettings");
const orders = require("../../../clicks-shared/services/shopOrders");
const fitment = require("../../../clicks-shared/services/shopFitment");
const products = require("../services/shopProducts");

const { refuse, Refusal } = orders;
const { round2 } = settingsService;
const validId = (id) => mongoose.isValidObjectId(id);
const oid = (id) => new mongoose.Types.ObjectId(String(id));
const escapeRegex = (text) => String(text).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const SESSION_TTL = "30d";
const CODE_MINUTES = 10;
const MAX_GUESSES = 5;
const PAGE_MAX = 48;
/** Fitting appointments: two-hour windows, the first one at least this far ahead. */
const SLOT_WINDOWS = [
  ["09:00", "11:00"],
  ["11:00", "13:00"],
  ["16:00", "18:00"],
  ["18:00", "20:00"],
  ["20:00", "22:00"],
];
const SLOT_LEAD_MIN = 120;
const SLOT_DAYS = 4;
/** "Only 3 left" from this many down. */
const FEW_LEFT = 5;
const ORDERS_PER_CHECKOUT = 5;
const LINES_PER_ORDER = 20;
const MAX_QTY = 10;

function handler(fn) {
  return async (req, res) => {
    try {
      await fn(req, res);
    } catch (err) {
      if (err instanceof Refusal || (err && err.status && err.status < 500)) {
        return res.status(err.status).json({ code: err.code || "REFUSED", message: err.message, ...(err.extra || {}) });
      }
      console.error("Store error:", err);
      captureHandledError(err, req);
      res.status(500).json({ code: "SERVER", message: "Something went wrong on our side. Try again." });
    }
  };
}

/* ------------------------------------------------------------------ */
/* The market                                                          */
/* ------------------------------------------------------------------ */

/**
 * Every store request runs in one market: the one the website names
 * (X-Market: QA), else the default. An unknown market is refused rather than
 * shown another country's parts and prices.
 */
async function storeMarket(req, res, next) {
  try {
    const asked = String(req.headers["x-market"] || req.query.market || registry.DEFAULT_COUNTRY_CODE).trim().toUpperCase();
    const country = /^[A-Z]{2}$/.test(asked) ? await registry.getCountry(asked) : null;
    if (!country) return res.status(404).json({ code: "NO_MARKET", message: "The shop is not open in this country yet" });
    req.country = country;
    continueInCountryScope(req, next);
  } catch (err) {
    next(err);
  }
}

/** A signed-in customer: the phone number the code was sent to. */
function authenticateShopper(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token) return res.status(401).json({ code: "SIGN_IN", message: "Sign in with your phone number" });
  let payload;
  try {
    payload = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ["HS256"] });
  } catch {
    return res.status(401).json({ code: "SIGN_IN", message: "Sign in with your phone number" });
  }
  if (payload.role !== "shopper" || !payload.phone) {
    return res.status(401).json({ code: "SIGN_IN", message: "Sign in with your phone number" });
  }
  // A session from one market never reads another market's orders.
  if (payload.mk && req.country?.code && payload.mk !== req.country.code) {
    return res.status(401).json({ code: "SIGN_IN", message: "Sign in with your phone number" });
  }
  req.shopper = { phone: payload.phone };
  next();
}

/* ------------------------------------------------------------------ */
/* Times                                                               */
/* ------------------------------------------------------------------ */

function wallClock(tz, date = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(date)
      .map((p) => [p.type, p.value])
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, minutes: Number(parts.hour) * 60 + Number(parts.minute) };
}

const minutesOf = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** The fitting windows a customer may pick: today's that are far enough ahead, then the next days'. */
function fittingSlots(tz, now = new Date()) {
  const days = [];
  for (let d = 0; d < SLOT_DAYS; d += 1) {
    const { date, minutes } = wallClock(tz, new Date(now.getTime() + d * 24 * 60 * 60 * 1000));
    const windows = SLOT_WINDOWS.filter(([from]) => d > 0 || minutesOf(from) >= minutes + SLOT_LEAD_MIN).map(([from, to]) => ({ from, to }));
    if (windows.length) days.push({ date, windows });
  }
  return days;
}

/* ------------------------------------------------------------------ */
/* Products as the store shows them                                    */
/* ------------------------------------------------------------------ */

const customerPrice = (p) => (p.salePrice != null && p.salePrice < p.price ? p.salePrice : p.price);

function tyreSizeOf(specs = {}) {
  const get = (k) => String(specs[k] ?? specs[k[0].toUpperCase() + k.slice(1)] ?? "").trim();
  const [w, pr, rim] = [get("width"), get("profile"), get("rim").replace(/^r/i, "")];
  return w && pr && rim ? `${w}/${pr} R${rim}` : "";
}

/** "265/65 R17", "265/65R17", "265 65 17" → { width, profile, rim }. */
function parseTyreSize(text) {
  const m = String(text || "").match(/(\d{3})\s*[/ ]\s*(\d{2})\s*(?:z?r)?\s*(\d{2})/i);
  return m ? { width: m[1], profile: m[2], rim: m[3] } : null;
}

/** Specs a customer reads: everything but the tyre size, shown on its own. */
function shownSpecs(specs = {}) {
  const out = {};
  for (const [k, v] of Object.entries(specs || {})) {
    if (["width", "profile", "rim"].includes(k.toLowerCase())) continue;
    if (String(v ?? "").trim()) out[k] = String(v);
  }
  return out;
}

function storeProduct(p, { seller, settings, car }) {
  const price = customerPrice(p);
  const fittingOffered = settingsService.fittingOffered(settings, p.category);
  const photoCount = p.photoCount != null ? p.photoCount : (p.photos || []).length;
  return {
    id: String(p._id),
    category: p.category,
    name: p.name,
    nameAr: p.nameAr || "",
    brand: p.brand || "",
    partNumber: p.partNumber || "",
    quality: p.quality,
    warrantyMonths: p.warrantyMonths || 0,
    price: round2(price),
    wasPrice: price < p.price ? round2(p.price) : null,
    inStock: (p.stock || 0) > 0,
    fewLeft: p.stock > 0 && p.stock <= FEW_LEFT ? p.stock : null,
    photoCount,
    photoVersion: new Date(p.updatedAt || 0).getTime(),
    specs: shownSpecs(p.specs),
    tyreSize: p.fitmentMode === "tyre_size" ? tyreSizeOf(p.specs) : "",
    fitmentMode: p.fitmentMode,
    fitsCar: car?.makeId ? (p.fitmentMode === "tyre_size" ? null : fitment.productFitsCar(p, car)) : null,
    seller: seller ? { id: String(seller._id), name: seller.name, nameAr: seller.nameAr || "" } : null,
    delivery: seller ? seller.hasCourier !== false : true,
    fittingFee: fittingOffered ? settingsService.fittingFeeFor(settings, p.category) : null,
    fittingPerUnit: p.category === "tyre",
    soldCount: p.soldCount || 0,
  };
}

/** The car a request names: ?makeId=&modelId=&year=. */
function carOf(source) {
  const makeId = validId(source?.makeId) ? String(source.makeId) : "";
  const modelId = validId(source?.modelId) ? String(source.modelId) : "";
  const year = num(source?.year, { min: 1950, max: 2100 });
  if (!makeId || !modelId) return null;
  return { makeId, modelId, year: year == null ? null : Math.floor(year) };
}

/** Products that fit a car (or any car), and not one it was returned from as a wrong fit. */
function carFilter(car) {
  // The same test as shopFitment.rowCovers: a row without a model covers every
  // model of the make, and a row without years covers every year.
  const rowMatch = {
    makeId: oid(car.makeId),
    $and: [
      { $or: [{ modelId: null }, { modelId: oid(car.modelId) }] },
      ...(car.year
        ? [{ $or: [{ yearFrom: null }, { yearFrom: { $lte: car.year } }] }, { $or: [{ yearTo: null }, { yearTo: { $gte: car.year } }] }]
        : []),
    ],
  };
  return {
    $and: [
      { $or: [{ fitmentMode: { $in: ["universal", "tyre_size"] } }, { fits: { $elemMatch: rowMatch } }] },
      { excluded: { $not: { $elemMatch: rowMatch } } },
    ],
  };
}

/** Sellers whose parts show: everyone not paused. */
async function openSellers() {
  const list = await ShopSeller.find({ status: { $ne: "paused" } })
    .select("_id name nameAr hasCourier commissionPct status")
    .lean();
  return new Map(list.map((s) => [String(s._id), s]));
}

const effectivePrice = { $cond: [{ $and: [{ $ne: ["$salePrice", null] }, { $lt: ["$salePrice", "$price"] }] }, "$salePrice", "$price"] };

/* ------------------------------------------------------------------ */
/* Browsing                                                            */
/* ------------------------------------------------------------------ */

/** GET /api/store/meta: the market, the categories, the fees, the fitting times and the shop's own details. */
const meta = handler(async (req, res) => {
  const [settings, sellers] = await Promise.all([settingsService.getSettings(), openSellers()]);
  const perCategory = await ShopProduct.aggregate([
    { $match: { status: "live", stock: { $gt: 0 }, seller_id: { $in: [...sellers.keys()].map(oid) } } },
    { $group: { _id: "$category", count: { $sum: 1 }, from: { $min: effectivePrice } } },
  ]);
  const byKey = new Map(perCategory.map((c) => [c._id, c]));
  const country = req.country || {};
  res.json({
    market: {
      code: country.code,
      name: { en: country.names?.en || "", ar: country.names?.ar || "" },
      currency: country.currency,
      timezone: country.timezone,
      callingCode: country.callingCode,
      nationalLength: country.nationalLength,
    },
    categories: SHOP_CATEGORIES.map((key) => ({
      key,
      count: byKey.get(key)?.count || 0,
      fromPrice: byKey.get(key) ? round2(byKey.get(key).from) : null,
      fittingFee: settingsService.fittingOffered(settings, key) ? settingsService.fittingFeeFor(settings, key) : null,
      fittingPerUnit: key === "tyre",
    })),
    deliveryFee: round2(settings.deliveryFee || 0),
    slots: fittingSlots(country.timezone || "Asia/Qatar"),
    claimWindowDays: settings.payouts?.claimWindowDays ?? 7,
    // Charged when an order is cancelled after the part was collected.
    cancellationFee: round2(settings.rules?.cancellationFee || 0),
    store: {
      phone: settings.store?.phone || "",
      licenceNumber: settings.store?.licenceNumber || "",
      commercialRegistration: settings.store?.commercialRegistration || "",
    },
    sellerCentreUrl: process.env.SELLER_CENTRE_URL || "https://sellers.sanadparts.qa",
  });
});

/** GET /api/store/cars: makes and models with their years, for the car picker. */
const cars = handler(async (_req, res) => {
  const list = await products.carList({ activeOnly: true });
  res.json({
    makes: list.makes.map((m) => ({ id: m.id, name: m.name, models: m.models.map((mo) => ({ id: mo.id, name: mo.name, years: mo.years })) })),
  });
});

/**
 * GET /api/store/products
 *   category, makeId, modelId, year, tyre (265/65 R17), q, brand (a,b),
 *   quality, fitting=1, sale=1, sort (match | price | price_desc | popular | new), page, limit
 */
const listProducts = handler(async (req, res) => {
  const [settings, sellers] = await Promise.all([settingsService.getSettings(), openSellers()]);
  const q = req.query;
  const car = carOf(q);
  const and = [{ status: "live" }, { stock: { $gt: 0 } }, { seller_id: { $in: [...sellers.keys()].map(oid) } }];
  if (SHOP_CATEGORIES.includes(q.category)) and.push({ category: q.category });
  if (car) and.push(carFilter(car));
  const tyre = parseTyreSize(q.tyre);
  if (tyre) {
    and.push({ fitmentMode: "tyre_size" });
    for (const [k, v] of Object.entries(tyre)) {
      const cap = k[0].toUpperCase() + k.slice(1);
      and.push({ $or: [{ [`specs.${k}`]: v }, { [`specs.${cap}`]: v }, { [`specs.${k}`]: Number(v) }, { [`specs.${cap}`]: Number(v) }] });
    }
  }
  const text = str(q.q, { maxLength: 80 }).trim();
  if (text) {
    const rx = new RegExp(escapeRegex(text), "i");
    and.push({ $or: [{ name: rx }, { nameAr: rx }, { brand: rx }, { partNumber: rx }] });
  }
  if (["original", "standard"].includes(q.quality)) and.push({ quality: q.quality });
  if (q.sale === "1") and.push({ salePrice: { $ne: null } }, { $expr: { $lt: ["$salePrice", "$price"] } });
  if (q.fitting === "1") {
    const fitted = SHOP_CATEGORIES.filter((c) => settingsService.fittingOffered(settings, c));
    and.push({ category: { $in: fitted } });
  }
  const base = { $and: and };
  const brands = str(q.brand, { maxLength: 400 })
    .split(",")
    .map((b) => b.trim())
    .filter(Boolean)
    .slice(0, 20);
  const match = brands.length ? { $and: [...and, { brand: { $in: brands } }] } : base;

  const SORTS = {
    price: { effPrice: 1, _id: 1 },
    price_desc: { effPrice: -1, _id: 1 },
    popular: { soldCount: -1, _id: 1 },
    new: { createdAt: -1, _id: 1 },
    match: { saleFirst: -1, soldCount: -1, effPrice: 1, _id: 1 },
  };
  const sort = SORTS[q.sort] || SORTS.match;
  const limit = Math.min(PAGE_MAX, Math.max(1, Math.floor(num(q.limit, { min: 1, max: PAGE_MAX }) || 24)));
  const page = Math.max(1, Math.floor(num(q.page, { min: 1, max: 1000 }) || 1));

  const [found] = await ShopProduct.aggregate([
    { $match: match },
    {
      $addFields: {
        effPrice: effectivePrice,
        saleFirst: { $cond: [{ $lt: [effectivePrice, "$price"] }, 1, 0] },
        photoCount: { $size: { $ifNull: ["$photos", []] } },
      },
    },
    { $project: { photos: 0, description: 0, descriptionAr: 0, unmatchedRows: 0 } },
    {
      $facet: {
        rows: [{ $sort: sort }, { $skip: (page - 1) * limit }, { $limit: limit }],
        total: [{ $count: "n" }],
        sellers: [{ $group: { _id: "$seller_id" } }, { $count: "n" }],
      },
    },
  ]);
  // Brands are counted over everything else chosen, so ticking one brand does not hide the others.
  const brandCounts = await ShopProduct.aggregate([{ $match: base }, { $group: { _id: "$brand", count: { $sum: 1 } } }, { $sort: { count: -1, _id: 1 } }, { $limit: 30 }]);

  res.json({
    products: found.rows.map((p) => storeProduct(p, { seller: sellers.get(String(p.seller_id)), settings, car })),
    total: found.total[0]?.n || 0,
    sellerCount: found.sellers[0]?.n || 0,
    page,
    limit,
    brands: brandCounts.filter((b) => b._id).map((b) => ({ name: b._id, count: b.count })),
  });
});

const partKey = (p) => String(p.partNumber || "").toUpperCase().replace(/[^A-Z0-9]/g, "");

/** GET /api/store/products/:id: the product, the cars it fits, its other sellers, and what goes with it. */
const getProduct = handler(async (req, res) => {
  if (!validId(req.params.id)) throw refuse(404, "NOT_FOUND", "This part is not on the shop");
  const [settings, sellers] = await Promise.all([settingsService.getSettings(), openSellers()]);
  const p = await ShopProduct.findOne({ _id: req.params.id, status: "live" }).select("-photos").lean();
  const seller = p && sellers.get(String(p.seller_id));
  if (!p || !seller) throw refuse(404, "NOT_FOUND", "This part is not on the shop");
  const [withCount] = await ShopProduct.aggregate([{ $match: { _id: p._id } }, { $project: { n: { $size: { $ifNull: ["$photos", []] } } } }]);
  p.photoCount = withCount?.n || 0;
  const car = carOf(req.query);

  // The same part from other sellers: same category and part number.
  let others = [];
  const key = partKey(p);
  if (key.length >= 3) {
    const same = await ShopProduct.find({
      _id: { $ne: p._id },
      status: "live",
      stock: { $gt: 0 },
      category: p.category,
      seller_id: { $in: [...sellers.keys()].map(oid) },
      partNumber: { $regex: new RegExp(`^${key.split("").map(escapeRegex).join("[^A-Za-z0-9]*")}$`, "i") },
    })
      .select("-photos")
      .limit(10)
      .lean();
    others = same
      .map((o) => storeProduct(o, { seller: sellers.get(String(o.seller_id)), settings, car }))
      .sort((a, b) => a.price - b.price);
  }

  // "You may also need": popular parts of the other kinds that fit the same car.
  const alsoMatch = {
    $and: [
      { status: "live" },
      { stock: { $gt: 0 } },
      { category: { $ne: p.category } },
      { seller_id: { $in: [...sellers.keys()].map(oid) } },
      ...(car ? [carFilter(car)] : [{ fitmentMode: "universal" }]),
    ],
  };
  const also = await ShopProduct.aggregate([
    { $match: alsoMatch },
    { $addFields: { photoCount: { $size: { $ifNull: ["$photos", []] } } } },
    { $project: { photos: 0, description: 0, descriptionAr: 0 } },
    { $sort: { soldCount: -1, _id: 1 } },
    { $limit: 6 },
  ]);

  res.json({
    product: {
      ...storeProduct(p, { seller, settings, car }),
      description: p.description || "",
      descriptionAr: p.descriptionAr || "",
      fits: (p.fits || []).map((f) => ({ make: f.makeName, model: f.modelName, yearFrom: f.yearFrom ?? null, yearTo: f.yearTo ?? null })),
    },
    others,
    also: also.map((o) => storeProduct(o, { seller: sellers.get(String(o.seller_id)), settings, car })),
    deliveryFee: round2(settings.deliveryFee || 0),
  });
});

/**
 * GET /api/store/products/:id/photos/:n: one picture of a live product. The
 * pictures are kept in the database as data: addresses for now (step 5 moves
 * them to file storage); sent here as an image the browser can cache, so a
 * page of parts does not carry every picture in its answer.
 */
const productPhoto = handler(async (req, res) => {
  const n = Math.floor(Number(req.params.n));
  if (!validId(req.params.id) || !Number.isInteger(n) || n < 0 || n > 20) return res.status(404).end();
  const p = await ShopProduct.findOne({ _id: req.params.id, status: "live" }, { photos: { $slice: [n, 1] } }).lean();
  const photo = p?.photos?.[0];
  if (!photo) return res.status(404).end();
  if (/^https:\/\//i.test(photo)) return res.redirect(302, photo);
  const m = String(photo).match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!m) return res.status(404).end();
  res.set("Content-Type", m[1]);
  res.set("Cache-Control", "public, max-age=86400");
  res.set("X-Content-Type-Options", "nosniff");
  res.send(Buffer.from(m[2], "base64"));
});

/* ------------------------------------------------------------------ */
/* Sign-in by text                                                     */
/* ------------------------------------------------------------------ */

const hashCode = (phone, code) => crypto.createHmac("sha256", process.env.JWT_SECRET || "store").update(`${phone}:${code}`).digest("hex");

function phoneOf(req, raw) {
  const phone = normalizePhoneForCountry(str(raw, { maxLength: 30 }), req.country);
  const digits = phone.replace(/\D/g, "");
  const code = String(req.country?.callingCode || "").replace(/\D/g, "");
  const local = code && digits.startsWith(code) ? digits.slice(code.length) : "";
  const min = Number(req.country?.nationalLength?.min) || 7;
  const max = Number(req.country?.nationalLength?.max) || 12;
  if (!local || local.length < min || local.length > max) {
    throw refuse(400, "BAD_PHONE", "Type a mobile number of this country");
  }
  return `+${digits}`;
}

/** Sends the text through the technician API (tests and the local demo put their own sender on the app). */
async function sendCodeText(req, { to, code, lang }) {
  const own = req.app.get("sendShopCodeText");
  if (own) return own({ to, code, lang });
  const secret = process.env.INTERNAL_API_SECRET;
  if (!secret) throw new Error("INTERNAL_API_SECRET missing");
  const base = process.env.CUSTOMER_TECH_API_URL || "http://localhost:5001";
  const answer = await fetch(`${base}/api/internal/shop-code-text`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-internal-secret": secret },
    body: JSON.stringify({ to, code, lang }),
    signal: AbortSignal.timeout(8000),
  });
  if (!answer.ok) throw new Error(`Code text returned ${answer.status}`);
}

/** POST /api/store/auth/code { phone, lang } */
const sendCode = handler(async (req, res) => {
  const phone = phoneOf(req, req.body?.phone);
  const allowed = await reserveOtpSend(phone, { purpose: "shop", ip: req.ip });
  if (!allowed.ok) throw refuse(allowed.status, allowed.code, allowed.error);
  const code = String(crypto.randomInt(100000, 1000000));
  await ShopSignInCode.deleteMany({ phone });
  await ShopSignInCode.create({ phone, codeHash: hashCode(phone, code), expiresAt: new Date(Date.now() + CODE_MINUTES * 60 * 1000) });
  try {
    await sendCodeText(req, { to: phone, code, lang: req.body?.lang === "ar" ? "ar" : "en" });
  } catch (err) {
    console.error("Store sign-in text not sent:", err.message);
    captureHandledError(err, req);
    await ShopSignInCode.deleteMany({ phone });
    throw refuse(502, "TEXT_FAILED", "The text could not be sent. Try again in a minute.");
  }
  res.json({ sent: true, phone, minutes: CODE_MINUTES });
});

/** POST /api/store/auth/verify { phone, code } → a session for this phone. */
const verifyCode = handler(async (req, res) => {
  const phone = phoneOf(req, req.body?.phone);
  const code = str(req.body?.code, { maxLength: 6 });
  const wrong = () => refuse(400, "WRONG_CODE", "That code is not right, or it has expired. Ask for a new one.");
  if (!/^\d{6}$/.test(code)) throw wrong();
  // Looked up by phone alone; the typed code never goes into the query. The
  // guess is counted before it is checked, so guesses sent all at once still
  // get five tries between them.
  const row = await ShopSignInCode.findOneAndUpdate(
    { phone, expiresAt: { $gt: new Date() }, attempts: { $lt: MAX_GUESSES } },
    { $inc: { attempts: 1 } },
    { new: true }
  );
  if (!row) throw wrong();
  const expected = Buffer.from(row.codeHash, "hex");
  const given = Buffer.from(hashCode(phone, code), "hex");
  if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) {
    if (row.attempts >= MAX_GUESSES) await ShopSignInCode.deleteOne({ _id: row._id });
    throw wrong();
  }
  // Used once.
  const used = await ShopSignInCode.deleteOne({ _id: row._id });
  if (!used.deletedCount) throw wrong();
  const token = jwt.sign({ role: "shopper", phone, mk: req.country?.code || registry.DEFAULT_COUNTRY_CODE }, process.env.JWT_SECRET, {
    expiresIn: SESSION_TTL,
  });
  const last = await ShopOrder.findOne({ "customer.phone": phone }).sort({ createdAt: -1 }).select("customer address car").lean();
  res.json({
    token,
    phone,
    // What they typed last time, so the checkout is filled in.
    last: last
      ? {
          name: last.customer?.name || "",
          address: { text: last.address?.text || "", zone: last.address?.zone || "", street: last.address?.street || "", building: last.address?.building || "" },
        }
      : null,
  });
});

/* ------------------------------------------------------------------ */
/* Orders                                                              */
/* ------------------------------------------------------------------ */

const STEPS = {
  delivery: ["new", "preparing", "ready", "out_for_delivery", "delivered"],
  fitting: ["new", "preparing", "ready", "collected", "fitted"],
};

/** An order as its customer sees it: no pickup code, no share, no payout. */
function customerOrder(o, seller) {
  const reached = {};
  for (const e of o.events || []) {
    if (STEPS[o.mode].includes(e.status) && !reached[e.status]) reached[e.status] = e.at;
  }
  if (["delivered", "fitted", "completed"].includes(o.status)) {
    const last = o.mode === "delivery" ? "delivered" : "fitted";
    if (!reached[last]) reached[last] = o.updatedAt;
  }
  return {
    number: o.number,
    status: o.status === "completed" ? (o.mode === "delivery" ? "delivered" : "fitted") : o.status,
    mode: o.mode,
    createdAt: o.createdAt,
    seller: seller ? { name: seller.name, nameAr: seller.nameAr || "", phone: o.mode === "delivery" ? seller.phone || "" : "" } : null,
    items: (o.items || []).map((l) => ({ productId: String(l.product_id), name: l.name, category: l.category, qty: l.qty, unitPrice: l.unitPrice })),
    totals: { parts: o.totals?.parts || 0, fitting: o.totals?.fitting || 0, delivery: o.totals?.delivery || 0, total: o.totals?.total || 0 },
    payment: { method: o.payment?.method, status: o.payment?.status },
    car: o.car?.makeName ? { make: o.car.makeName, model: o.car.modelName, year: o.car.year || null } : null,
    address: { text: o.address?.text || "", zone: o.address?.zone || "", street: o.address?.street || "", building: o.address?.building || "" },
    slot: o.slot?.date ? { date: o.slot.date, from: o.slot.from, to: o.slot.to } : null,
    steps: STEPS[o.mode].map((s) => ({ status: s, at: reached[s] || null })),
    canCancel: ["new", "preparing"].includes(o.status),
    cancellation: o.status === "cancelled" ? { at: o.cancellation?.at || null, by: o.cancellation?.by || "", fee: o.cancellation?.fee || 0 } : null,
  };
}

async function sellersById(ids) {
  const list = await ShopSeller.find({ _id: { $in: ids } })
    .select("name nameAr phone")
    .lean();
  return new Map(list.map((s) => [String(s._id), s]));
}

function checkSlot(slot, tz) {
  const date = str(slot?.date, { maxLength: 10 });
  const from = str(slot?.from, { maxLength: 5 });
  const to = str(slot?.to, { maxLength: 5 });
  const offered = fittingSlots(tz);
  const ok = offered.some((d) => d.date === date && d.windows.some((w) => w.from === from && w.to === to));
  if (!ok) throw refuse(400, "BAD_SLOT", "Pick one of the fitting times shown");
  return { date, from, to };
}

/**
 * POST /api/store/orders
 *   { name, car {makeId, modelId, year}, address {text, zone, street, building, lat, lng},
 *     slot {date, from, to}, note, groups [{ sellerId, mode, items [{ productId, qty }] }] }
 * One order per group (one seller, one way of getting it).
 */
const placeOrders = handler(async (req, res) => {
  const body = req.body || {};
  const name = str(body.name, { maxLength: 120 }).trim();
  if (!name) throw refuse(400, "NO_NAME", "Type your name");
  const address = {
    text: str(body.address?.text, { maxLength: 400 }).trim(),
    zone: str(body.address?.zone, { maxLength: 10 }).trim(),
    street: str(body.address?.street, { maxLength: 10 }).trim(),
    building: str(body.address?.building, { maxLength: 10 }).trim(),
    lat: num(body.address?.lat, { min: -90, max: 90 }),
    lng: num(body.address?.lng, { min: -180, max: 180 }),
  };
  if (!address.text && !(address.zone && address.street && address.building)) {
    throw refuse(400, "NO_ADDRESS", "Type your address, or the zone, street and building numbers");
  }
  const groups = Array.isArray(body.groups) ? body.groups.slice(0, ORDERS_PER_CHECKOUT + 1) : [];
  if (!groups.length) throw refuse(400, "EMPTY", "Your cart is empty");
  if (groups.length > ORDERS_PER_CHECKOUT) throw refuse(400, "TOO_MANY", `Up to ${ORDERS_PER_CHECKOUT} sellers in one checkout`);

  // The car, by its ids, named from the car list.
  let car = null;
  const asked = carOf(body.car);
  if (asked) {
    const [make, model] = await Promise.all([VehicleMake.findById(asked.makeId).lean(), VehicleModel.findById(asked.modelId).lean()]);
    if (!make || !model || String(model.makeId) !== String(make._id)) throw refuse(400, "BAD_CAR", "Pick your car again");
    car = { makeId: make._id, modelId: model._id, makeName: make.makeName, modelName: model.modelName, year: asked.year, plate: "" };
  }

  const wanted = groups.map((g) => ({
    sellerId: validId(g?.sellerId) ? String(g.sellerId) : "",
    mode: g?.mode === "fitting" ? "fitting" : "delivery",
    items: (Array.isArray(g?.items) ? g.items : []).slice(0, LINES_PER_ORDER).map((i) => ({
      product_id: validId(i?.productId) ? String(i.productId) : "",
      qty: Math.min(MAX_QTY, Math.max(1, Math.floor(num(i?.qty, { min: 1, max: MAX_QTY }) || 1))),
    })),
  }));
  if (wanted.some((g) => !g.sellerId || !g.items.length || g.items.some((i) => !i.product_id))) {
    throw refuse(400, "BAD_CART", "Your cart has a part that is no longer on the shop. Open the cart again.");
  }

  const fitting = wanted.some((g) => g.mode === "fitting");
  let slot = null;
  if (fitting) {
    if (!car || !car.year) throw refuse(400, "NO_CAR", "For fitting, pick your car with its year");
    slot = checkSlot(body.slot, req.country?.timezone || "Asia/Qatar");
    // The technician fits it to this car: a part that does not fit is refused here, not at the door.
    const ids = wanted.filter((g) => g.mode === "fitting").flatMap((g) => g.items.map((i) => i.product_id));
    const list = await ShopProduct.find({ _id: { $in: ids } }).select("name fitmentMode fits excluded").lean();
    const misfit = list.find((p) => !fitment.productFitsCar(p, { makeId: String(car.makeId), modelId: String(car.modelId), year: car.year }));
    if (misfit) throw refuse(400, "NOT_FOR_YOUR_CAR", `"${misfit.name}" does not fit your car, so it cannot be fitted`, { productId: String(misfit._id) });
  }

  const note = str(body.note, { maxLength: 500 }).trim();
  const customer = { name, phone: req.shopper.phone };
  const placed = [];
  try {
    for (const g of wanted) {
      const order = await orders.createOrder({
        seller_id: g.sellerId,
        items: g.items,
        mode: g.mode,
        customer,
        car: car || {},
        address,
        slot: g.mode === "fitting" ? slot : {},
        source: "website",
        note,
        by: { kind: "customer", id: req.shopper.phone },
      });
      placed.push(order);
    }
  } catch (err) {
    // All or nothing: an order already written for another seller is taken back.
    for (const o of placed) {
      try {
        await orders.ACTIONS.cancel(o, { reason: "Checkout did not finish", by: { kind: "system" } });
      } catch (undoErr) {
        captureHandledError(undoErr, req);
      }
    }
    if (err instanceof Refusal && err.code === "PRODUCT_UNAVAILABLE") {
      throw refuse(409, "PRODUCT_UNAVAILABLE", "A part in your cart is no longer on the shop. Open the cart again.");
    }
    throw err;
  }
  const sellers = await sellersById(placed.map((o) => o.seller_id));
  res.status(201).json({ orders: placed.map((o) => customerOrder(o.toObject(), sellers.get(String(o.seller_id)))) });
});

/** GET /api/store/orders: this phone's orders, newest first. */
const myOrders = handler(async (req, res) => {
  const list = await ShopOrder.find({ "customer.phone": req.shopper.phone }).sort({ createdAt: -1 }).limit(50).lean();
  const sellers = await sellersById([...new Set(list.map((o) => String(o.seller_id)))]);
  res.json({ orders: list.map((o) => customerOrder(o, sellers.get(String(o.seller_id)))) });
});

async function ownOrder(req) {
  const number = str(req.params.number, { maxLength: 20 }).toUpperCase();
  const order = /^SH-\d+$/.test(number) ? await ShopOrder.findOne({ number, "customer.phone": req.shopper.phone }) : null;
  if (!order) throw refuse(404, "NOT_FOUND", "No order with that number for this phone");
  return order;
}

/** GET /api/store/orders/:number */
const myOrder = handler(async (req, res) => {
  const order = await ownOrder(req);
  const sellers = await sellersById([order.seller_id]);
  res.json({ order: customerOrder(order.toObject(), sellers.get(String(order.seller_id))) });
});

/** POST /api/store/orders/:number/cancel: free while the seller has not made it ready. */
const cancelOrder = handler(async (req, res) => {
  const order = await ownOrder(req);
  if (!["new", "preparing"].includes(order.status)) {
    throw refuse(409, "TOO_LATE", "The part is already on its way. Call us to cancel.");
  }
  await orders.ACTIONS.cancel(order, { reason: "Cancelled by the customer", by: { kind: "customer", id: req.shopper.phone } });
  const sellers = await sellersById([order.seller_id]);
  res.json({ order: customerOrder(order.toObject(), sellers.get(String(order.seller_id))) });
});

module.exports = {
  storeMarket,
  authenticateShopper,
  meta,
  cars,
  listProducts,
  getProduct,
  productPhoto,
  sendCode,
  verifyCode,
  placeOrders,
  myOrders,
  myOrder,
  cancelOrder,
  // For tests.
  fittingSlots,
  parseTyreSize,
};
