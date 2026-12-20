/**
 * Markets (countries). Head office only for anything that changes one.
 *
 *   GET   /api/countries         Super Admin: every market. Anyone else: the ones
 *                                they work in, home first, each with their `role`.
 *   POST  /api/countries         Super Admin. A new market is always made closed.
 *   PATCH /api/countries/:code   Super Admin. The code never changes.
 */
const Country = require("../../../clicks-shared/models/Country");
const Admin = require("../../../clicks-shared/models/Admin");
const { accessOf } = require("../../../clicks-shared/services/staffAccess");
const {
  getCountry,
  listCountries,
  clearCountryCache,
  normalizeCode,
  cardGatewayAllowed,
  countryId,
  FLAG_KEYS,
} = require("../../../clicks-shared/services/countryRegistry");
const { runUnscoped } = require("../../../clicks-shared/utils/countryContext");
const { isValidTimezone } = require("../../../clicks-shared/utils/businessClock");
const { usdRateOf, usdRateSource } = require("../../../clicks-shared/services/currencyUsd");
const { recordAudit } = require("../utils/auditLog");
const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");

const SUPER_ADMIN = "Super Admin";

function isSuperAdmin(req) {
  return req.user?.role === SUPER_ADMIN;
}

function serialize(country) {
  return {
    code: country.code,
    active: country.active === true,
    brandName: country.brandName,
    legalName: country.legalName,
    names: { en: country.names?.en || "", ar: country.names?.ar || "" },
    timezone: country.timezone,
    callingCode: country.callingCode,
    nationalLength: {
      min: country.nationalLength?.min,
      max: country.nationalLength?.max,
    },
    currency: country.currency,
    mapCenter: { lat: country.mapCenter?.lat, lng: country.mapCenter?.lng },
    supportPhone: country.supportPhone || "",
    // Dollars: the rate head office set, and the one in force (a peg when none is set).
    usdRate: country.usdRate ?? null,
    priceLimits: (country.priceLimits || []).map((l) => ({ service: l.service, min: l.min ?? null, max: l.max ?? null })),
    headOfficeFeePercent: country.headOfficeFeePercent ?? null,
    tax: {
      name: country.tax?.name || "VAT",
      ratePercent: country.tax?.ratePercent ?? null,
      registrationNumber: country.tax?.registrationNumber || "",
    },
    usdRateInForce: usdRateOf(country),
    // Earlier rates, newest first; "0000-00" means "before the first change".
    usdRateHistory: (country.usdRateHistory || [])
      .map((h) => ({ from: h.from, rate: h.rate }))
      .sort((a, b) => (a.from < b.from ? 1 : -1)),
    usdRateSource: usdRateSource(country),
    targets: {
      monthlyRevenue: country.targets?.monthlyRevenue ?? null,
      monthlyJobs: country.targets?.monthlyJobs ?? null,
      assignMinutes: country.targets?.assignMinutes ?? null,
      arriveMinutes: country.targets?.arriveMinutes ?? null,
    },
    paymentAdapter: country.paymentAdapter,
    flagsFromServer: country.flagsFromServer === true,
    flags: Object.fromEntries(FLAG_KEYS.map((k) => [k, country.flags?.[k] === true])),
    createdAt: country.createdAt || null,
    updatedAt: country.updatedAt || null,
  };
}

function bad(res, message, code = "INVALID_COUNTRY") {
  return res.status(400).json({ message, code });
}

/**
 * Reads the editable fields out of a request body. Returns { fields } or
 * { error }. Only what is present is returned, so PATCH changes only that.
 */
function readFields(body, { code }) {
  const out = {};
  const text = (key, max = 80) => {
    if (body[key] === undefined) return null;
    const value = String(body[key] ?? "").trim();
    if (!value || value.length > max) return `${key} must be 1 to ${max} characters`;
    out[key] = value;
    return null;
  };
  for (const key of ["brandName", "legalName"]) {
    const problem = text(key);
    if (problem) return { error: problem };
  }
  if (body.names !== undefined) {
    out.names = {
      en: String(body.names?.en ?? "").trim().slice(0, 80),
      ar: String(body.names?.ar ?? "").trim().slice(0, 80),
    };
  }
  if (body.timezone !== undefined) {
    const zone = String(body.timezone || "").trim();
    if (!isValidTimezone(zone)) return { error: "timezone must be an IANA name such as Africa/Cairo" };
    out.timezone = zone;
  }
  if (body.callingCode !== undefined) {
    const calling = String(body.callingCode || "").trim();
    if (!/^\+[1-9]\d{0,3}$/.test(calling)) return { error: "callingCode must look like +20" };
    out.callingCode = calling;
  }
  if (body.nationalLength !== undefined) {
    const min = Number(body.nationalLength?.min);
    const max = Number(body.nationalLength?.max);
    if (!Number.isInteger(min) || !Number.isInteger(max) || min < 4 || max > 15 || min > max) {
      return { error: "nationalLength must be { min, max } between 4 and 15" };
    }
    out.nationalLength = { min, max };
  }
  if (body.currency !== undefined) {
    const currency = String(body.currency || "").trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(currency)) return { error: "currency must be a 3-letter code such as EGP" };
    out.currency = currency;
  }
  if (body.mapCenter !== undefined) {
    const lat = Number(body.mapCenter?.lat);
    const lng = Number(body.mapCenter?.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      return { error: "mapCenter must be { lat, lng }" };
    }
    out.mapCenter = { lat, lng };
  }
  if (body.supportPhone !== undefined) {
    const phone = String(body.supportPhone || "").replace(/[\s()-]/g, "").trim();
    if (phone && !/^\+[1-9]\d{7,14}$/.test(phone)) {
      return { error: "supportPhone must be a full number such as +201012345678" };
    }
    out.supportPhone = phone;
  }
  if (body.usdRate !== undefined) {
    // "" or null takes the rate off again (a pegged currency then uses its peg).
    if (body.usdRate === null || body.usdRate === "") {
      out.usdRate = null;
    } else {
      const rate = Number(body.usdRate);
      if (!Number.isFinite(rate) || rate <= 0 || rate > 1000000) {
        return { error: "usdRate must be how many units of the currency make one US dollar" };
      }
      out.usdRate = rate;
    }
    out.usdRateSetAt = out.usdRate == null ? null : new Date();
  }
  if (body.targets !== undefined) {
    const target = (value) => {
      if (value === null || value === "" || value === undefined) return null;
      const n = Number(value);
      return Number.isFinite(n) && n >= 0 ? n : NaN;
    };
    const monthlyRevenue = target(body.targets?.monthlyRevenue);
    const monthlyJobs = target(body.targets?.monthlyJobs);
    const assignMinutes = target(body.targets?.assignMinutes);
    const arriveMinutes = target(body.targets?.arriveMinutes);
    if ([monthlyRevenue, monthlyJobs, assignMinutes, arriveMinutes].some((v) => Number.isNaN(v))) {
      return { error: "targets must be { monthlyRevenue, monthlyJobs, assignMinutes, arriveMinutes }, zero or more" };
    }
    out.targets = { monthlyRevenue, monthlyJobs, assignMinutes, arriveMinutes };
  }
  if (body.priceLimits !== undefined) {
    if (!Array.isArray(body.priceLimits) || body.priceLimits.length > 60) return { error: "priceLimits must be a list" };
    const limits = [];
    for (const row of body.priceLimits) {
      const service = String(row?.service || "").trim().slice(0, 80);
      const read = (v) => (v === null || v === "" || v === undefined ? null : Number(v));
      const min = read(row?.min);
      const max = read(row?.max);
      if (!service) return { error: "Each price limit names its service" };
      if ([min, max].some((v) => v !== null && (!Number.isFinite(v) || v < 0))) return { error: "A price limit must be a number, zero or more" };
      if (min !== null && max !== null && min > max) return { error: `${service}: the lowest price is above the highest` };
      if (min === null && max === null) continue;
      limits.push({ service, min, max });
    }
    out.priceLimits = limits;
  }
  if (body.headOfficeFeePercent !== undefined) {
    const fee = body.headOfficeFeePercent === null || body.headOfficeFeePercent === "" ? null : Number(body.headOfficeFeePercent);
    if (fee !== null && (!Number.isFinite(fee) || fee < 0 || fee > 100)) return { error: "The head-office fee is a percent between 0 and 100" };
    out.headOfficeFeePercent = fee;
  }
  if (body.tax !== undefined) {
    const rate = body.tax?.ratePercent === null || body.tax?.ratePercent === "" || body.tax?.ratePercent === undefined ? null : Number(body.tax.ratePercent);
    if (rate !== null && (!Number.isFinite(rate) || rate < 0 || rate > 50)) return { error: "The tax rate is a percent between 0 and 50" };
    out.tax = {
      name: String(body.tax?.name || "VAT").trim().slice(0, 20) || "VAT",
      ratePercent: rate,
      registrationNumber: String(body.tax?.registrationNumber || "").trim().slice(0, 40),
    };
  }
  if (body.paymentAdapter !== undefined) {
    const adapter = String(body.paymentAdapter || "").trim();
    if (!Country.PAYMENT_ADAPTERS.includes(adapter)) {
      return { error: `paymentAdapter must be one of: ${Country.PAYMENT_ADAPTERS.join(", ")}` };
    }
    // The card gateway is Qatar's until other markets get one of their own.
    if (adapter !== "cash_only" && !cardGatewayAllowed(code)) {
      return { error: "Card payment is not available for this market yet", code: "PAYMENT_ADAPTER_NOT_ALLOWED" };
    }
    out.paymentAdapter = adapter;
  }
  if (body.flags !== undefined) {
    if (!body.flags || typeof body.flags !== "object" || Array.isArray(body.flags)) {
      return { error: "flags must be an object" };
    }
    const unknown = Object.keys(body.flags).filter((k) => !FLAG_KEYS.includes(k));
    if (unknown.length) return { error: `Unknown flags: ${unknown.join(", ")}` };
    out.flags = {};
    for (const key of Object.keys(body.flags)) out.flags[key] = body.flags[key] === true;
  }
  return { fields: out };
}

/**
 * The countries a login that is not head office works in, home first, each
 * with its role there (services/staffAccess.js). Countries that no longer
 * exist are left out.
 */
async function staffCountries(req) {
  const admin =
    req.adminAccount ||
    (await Admin.findById(req.user?.id).select("role countryCode access").lean());
  if (!admin) return [];
  const out = [];
  for (const entry of accessOf("admin", admin)) {
    const country = await getCountry(entry.countryCode);
    if (country) out.push({ ...serialize(country), role: entry.role });
  }
  return out;
}

// GET /api/countries
async function listAll(req, res) {
  try {
    if (!isSuperAdmin(req)) {
      // Everyone else sees the countries they work in, and only those.
      return res.json({ countries: await staffCountries(req) });
    }
    clearCountryCache();
    const countries = await runUnscoped(() => listCountries());
    res.json({ countries: countries.map(serialize) });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to load countries" });
  }
}

// POST /api/countries
async function create(req, res) {
  try {
    const body = req.body || {};
    const code = normalizeCode(body.code);
    if (!/^[A-Z]{2}$/.test(code)) return bad(res, "code must be a 2-letter country code such as EG");
    const required = [
      "brandName",
      "legalName",
      "timezone",
      "callingCode",
      "nationalLength",
      "currency",
      "mapCenter",
    ];
    const missing = required.filter((k) => body[k] === undefined || body[k] === null || body[k] === "");
    if (missing.length) return bad(res, `Missing: ${missing.join(", ")}`);
    const read = readFields(body, { code });
    if (read.error) return bad(res, read.error, read.code);
    if (await Country.exists({ code })) {
      return res.status(409).json({ message: "This country already exists", code: "COUNTRY_EXISTS" });
    }

    const flags = Object.fromEntries(FLAG_KEYS.map((k) => [k, read.fields.flags?.[k] === true]));
    const country = await Country.create({
      // One row per code, even where the unique index has not been built.
      _id: countryId(code),
      ...read.fields,
      code,
      // A new market is made closed. Opening it is a separate, deliberate step.
      active: false,
      paymentAdapter: read.fields.paymentAdapter || "cash_only",
      flagsFromServer: false,
      flags,
    });
    clearCountryCache();
    await recordAudit({
      req,
      action: "country.create",
      entityType: "Country",
      entityId: country._id,
      changes: { code: { from: null, to: code } },
    });
    res.status(201).json({ country: serialize(country.toObject()) });
  } catch (err) {
    if (err?.code === 11000) {
      return res.status(409).json({ message: "This country already exists", code: "COUNTRY_EXISTS" });
    }
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to create the country" });
  }
}

// PATCH /api/countries/:code
async function update(req, res) {
  try {
    const code = normalizeCode(req.params.code);
    const body = req.body || {};
    if (body.code !== undefined && normalizeCode(body.code) !== code) {
      return bad(res, "A country's code cannot be changed", "COUNTRY_CODE_IMMUTABLE");
    }
    const country = await Country.findOne({ code });
    if (!country) return res.status(404).json({ message: "Country not found", code: "COUNTRY_NOT_FOUND" });

    const read = readFields(body, { code });
    if (read.error) return bad(res, read.error, read.code);
    const fields = read.fields;
    // A new dollar rate starts this month. Months already reported keep the
    // rate they were reported at.
    if (fields.usdRate !== undefined) {
      const before = usdRateOf(country);
      const after = usdRateOf({ currency: country.currency, usdRate: fields.usdRate });
      if (before !== after) {
        const month = new Date().toISOString().slice(0, 7);
        const history = (country.usdRateHistory || [])
          .map((h) => ({ from: h.from, rate: h.rate, setAt: h.setAt || null }))
          .filter((h) => h.from !== month);
        if (!history.length && before) history.push({ from: "0000-00", rate: before, setAt: null });
        if (after) history.push({ from: month, rate: after, setAt: new Date() });
        country.set("usdRateHistory", history);
      }
    }
    if (body.active !== undefined) {
      if (typeof body.active !== "boolean") return bad(res, "active must be true or false");
      fields.active = body.active;
    }
    if (!Object.keys(fields).length) return bad(res, "Nothing to change");

    const changes = {};
    for (const [key, value] of Object.entries(fields)) {
      if (key === "flags") {
        for (const [flag, on] of Object.entries(value)) {
          const before = country.flags?.[flag] === true;
          if (before !== on) changes[`flags.${flag}`] = { from: before, to: on };
          country.set(`flags.${flag}`, on);
        }
        continue;
      }
      const before = country.get(key);
      const beforePlain = before && typeof before.toObject === "function" ? before.toObject() : before;
      if (JSON.stringify(beforePlain) !== JSON.stringify(value)) {
        changes[key] = { from: beforePlain ?? null, to: value };
      }
      country.set(key, value);
    }
    await country.save();
    clearCountryCache();
    if (Object.keys(changes).length) {
      await recordAudit({
        req,
        action: changes.active ? (fields.active ? "country.open" : "country.pause") : "country.update",
        entityType: "Country",
        entityId: country._id,
        changes,
      });
    }
    res.json({ country: serialize(country.toObject()) });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to update the country" });
  }
}

module.exports = { listAll, create, update, serialize, isSuperAdmin, SUPER_ADMIN };
