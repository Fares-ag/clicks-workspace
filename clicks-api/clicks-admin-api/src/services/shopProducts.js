/**
 * Sanad Parts: a product's fields as typed in a form, checked and cleaned,
 * and a product as the sites show it. Shared by the admin's Shop section
 * (controllers/shopAdminController.js) and the seller centre
 * (controllers/sellerPortalController.js), so both accept the same things.
 */
const mongoose = require("mongoose");
const { VehicleMake, VehicleModel } = require("../../../clicks-shared/models");
const { SHOP_CATEGORIES } = require("../../../clicks-shared/models/ShopProduct");
const { str, num } = require("../../../clicks-shared/utils/coerce");
const settingsService = require("../../../clicks-shared/services/shopSettings");
const fitment = require("../../../clicks-shared/services/shopFitment");
const { refuse } = require("../../../clicks-shared/services/shopOrders");

const validId = (id) => mongoose.isValidObjectId(id);

function amountOf(body, key, { max = 1000000, min = 0 } = {}) {
  if (body[key] === undefined) return undefined;
  const n = num(body[key] === "" || body[key] === null ? 0 : body[key], { min, max });
  if (n == null) throw refuse(400, "BAD_NUMBER", `${key} is a number, ${min} or more`);
  return n;
}

function shownProduct(p) {
  const o = p.toObject ? p.toObject() : p;
  return {
    id: String(o._id),
    seller_id: String(o.seller_id),
    sellerName: o.sellerName || undefined,
    category: o.category,
    name: o.name,
    nameAr: o.nameAr || "",
    brand: o.brand || "",
    partNumber: o.partNumber || "",
    quality: o.quality,
    warrantyMonths: o.warrantyMonths || 0,
    price: o.price,
    salePrice: o.salePrice == null ? null : o.salePrice,
    stock: o.stock || 0,
    photos: o.photos || [],
    description: o.description || "",
    descriptionAr: o.descriptionAr || "",
    specs: o.specs || {},
    fitmentMode: o.fitmentMode,
    fits: o.fits || [],
    excluded: o.excluded || [],
    unmatchedRows: o.unmatchedRows || [],
    status: o.status,
    rejectReason: o.rejectReason || "",
    approvedAt: o.approvedAt || null,
    soldCount: o.soldCount || 0,
    returnCount: o.returnCount || 0,
    createdAt: o.createdAt,
    updatedAt: o.updatedAt,
  };
}

function fitRowsFrom(list) {
  if (!Array.isArray(list)) throw refuse(400, "BAD_FITS", "The cars are a list");
  return list.slice(0, 2000).map((r) => {
    if (!r || !validId(r.makeId) || !validId(r.modelId)) throw refuse(400, "BAD_FITS", "Each car names a make and a model from the list");
    return {
      makeId: r.makeId,
      modelId: r.modelId,
      makeName: str(r.makeName, { maxLength: 100 }),
      modelName: str(r.modelName, { maxLength: 100 }),
      yearFrom: num(r.yearFrom, { min: 1950, max: 2100, integer: true }),
      yearTo: num(r.yearTo, { min: 1950, max: 2100, integer: true }),
    };
  });
}

async function namedFits(rows) {
  // Fill in the names so lists and sheets need no lookup later.
  const makeIds = [...new Set(rows.map((r) => String(r.makeId)))];
  const modelIds = [...new Set(rows.map((r) => String(r.modelId)))];
  const [makes, models] = await Promise.all([
    VehicleMake.find({ _id: { $in: makeIds } }).select("makeName").lean(),
    VehicleModel.find({ _id: { $in: modelIds } }).select("modelName makeId").lean(),
  ]);
  const makeName = new Map(makes.map((m) => [String(m._id), m.makeName]));
  const modelRow = new Map(models.map((m) => [String(m._id), m]));
  return rows.map((r) => {
    const model = modelRow.get(String(r.modelId));
    if (!model || String(model.makeId) !== String(r.makeId)) throw refuse(400, "BAD_FITS", "A model must belong to its make");
    return { ...r, makeName: makeName.get(String(r.makeId)) || r.makeName, modelName: model.modelName };
  });
}

async function productFieldsFrom(body, { creating = false } = {}) {
  const out = {};
  if (body.category !== undefined || creating) {
    if (!SHOP_CATEGORIES.includes(body.category)) throw refuse(400, "BAD_CATEGORY", "Choose battery, tyre, oil or part");
    out.category = body.category;
  }
  if (body.name !== undefined || creating) {
    const name = str(body.name, { maxLength: 200 }).trim();
    if (!name) throw refuse(400, "MISSING", "The part needs a name");
    out.name = name;
  }
  if (body.nameAr !== undefined) out.nameAr = str(body.nameAr, { maxLength: 200 }).trim();
  if (body.brand !== undefined) out.brand = str(body.brand, { maxLength: 100 }).trim();
  if (body.partNumber !== undefined) out.partNumber = str(body.partNumber, { maxLength: 80 }).trim();
  if (body.quality !== undefined) out.quality = body.quality === "original" ? "original" : "standard";
  if (body.warrantyMonths !== undefined) out.warrantyMonths = amountOf(body, "warrantyMonths", { max: 120 });
  if (body.price !== undefined || creating) {
    const price = num(body.price, { min: 0, max: 10000000 });
    if (price == null) throw refuse(400, "BAD_PRICE", "The price is a number, 0 or more");
    out.price = price;
  }
  if (body.salePrice !== undefined) out.salePrice = body.salePrice === null || body.salePrice === "" ? null : amountOf(body, "salePrice");
  if (body.stock !== undefined) out.stock = amountOf(body, "stock", { max: 1000000 });
  if (body.description !== undefined) out.description = str(body.description, { maxLength: 4000 });
  if (body.descriptionAr !== undefined) out.descriptionAr = str(body.descriptionAr, { maxLength: 4000 });
  if (body.photos !== undefined) {
    if (!Array.isArray(body.photos)) throw refuse(400, "BAD_PHOTOS", "Photos are a list");
    out.photos = body.photos.slice(0, 6).map((p) => str(p, { maxLength: 600000 }));
  }
  if (body.specs !== undefined) {
    if (!body.specs || typeof body.specs !== "object" || Array.isArray(body.specs)) throw refuse(400, "BAD_SPECS", "Specs are a set of name and value");
    const specs = {};
    for (const [k, v] of Object.entries(body.specs).slice(0, 30)) specs[str(k, { maxLength: 40 })] = str(v, { maxLength: 120 });
    out.specs = specs;
  }
  if (body.fitmentMode !== undefined) {
    if (!["cars", "tyre_size", "universal"].includes(body.fitmentMode)) throw refuse(400, "BAD_FITMENT", "Fitment is cars, tyre_size or universal");
    out.fitmentMode = body.fitmentMode;
  }
  if (body.fits !== undefined) out.fits = await namedFits(fitRowsFrom(body.fits));
  if (body.sheet !== undefined) {
    // A pasted sheet of "Make, Model, Years" rows, matched against our car list.
    const { fits, unmatched } = await fitment.matchRows(str(body.sheet, { maxLength: 200000 }));
    out.fits = [...(out.fits || []), ...fits];
    out.unmatchedRows = unmatched.map((u) => (u.suggestion ? `${u.row} → ${u.suggestion}` : u.row));
    out.sheetResult = { matched: fits.length, unmatched };
  }
  return out;
}

/** The car list: makes with their models and the years each model is sold for. */
async function carList({ activeOnly = false } = {}) {
  const settings = await settingsService.getSettings();
  const [makes, models] = await Promise.all([
    VehicleMake.find({}).sort({ makeName: 1 }).lean(),
    VehicleModel.find({}).sort({ modelName: 1 }).lean(),
  ]);
  const byMake = new Map(
    makes
      .filter((m) => !activeOnly || m.isActive !== false)
      .map((m) => [String(m._id), { id: String(m._id), name: m.makeName, isActive: m.isActive !== false, models: [] }])
  );
  for (const mo of models) {
    const make = byMake.get(String(mo.makeId));
    if (!make || (activeOnly && mo.isActive === false)) continue;
    make.models.push({
      id: String(mo._id),
      name: mo.modelName,
      isActive: mo.isActive !== false,
      yearFrom: mo.yearFrom ?? null,
      yearTo: mo.yearTo ?? null,
      years: fitment.yearsFor(mo, settings),
    });
  }
  const list = [...byMake.values()];
  return { makes: activeOnly ? list.filter((m) => m.models.length) : list, defaultYears: { from: settings.cars.yearFrom, to: settings.cars.yearTo } };
}

module.exports = { amountOf, shownProduct, fitRowsFrom, namedFits, productFieldsFrom, carList, SHOP_CATEGORIES };
