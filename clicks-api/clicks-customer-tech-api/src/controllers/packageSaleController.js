/**
 * Technician app: sell a package (Settings > Sell a package).
 *
 * The technician finds the customer by phone (or adds a new one with their
 * car), picks a car and a package, and chooses how the customer pays: cash,
 * the card machine, or Fawran. The rules live in
 * clicks-shared/services/packageSales.js.
 */
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const crypto = require("crypto");
const { randomUUID } = require("crypto");
const {
  Customer,
  CustomerVehicle,
  CustomerSubscription,
  SubscriptionPlan,
  Technician,
  TechnicianEarnings,
  VehicleMake,
  VehicleModel,
  VehicleType,
  Job,
} = require("../../../clicks-shared/models");
const {
  SALE_METHODS,
  SALE_POPULATE,
  SaleError,
  packageSalesEnabled,
  fawranNumber,
  saleStatus,
  packageStatus,
  serializeSale,
  carLabel,
  personName,
  receiptSmsText,
  smsLanguage,
  activatePaidToTechnician,
} = require("../../../clicks-shared/services/packageSales");
const {
  findInterval,
  PACKAGE_CATEGORIES,
} = require("../../../clicks-shared/services/membershipPlans");
const {
  pushHistory,
  categoryOf,
  categoryFilter,
} = require("../../../clicks-shared/services/membershipEntitlement");
const { formatAmount } = require("../../../clicks-shared/utils/skipcash");
const { getLaunchFlags } = require("../utils/featureFlags");
const { acquireLease, PROCESS_HOLDER } = require("../../../clicks-shared/services/opsLease");
const { nextSequence } = require("../../../clicks-shared/services/sequence");
const { getPhonePolicy } = require("../../../clicks-shared/services/opsSettings");
const {
  normalizePhoneE164,
  phoneAllowedByPolicy,
  findCustomerByPhone,
} = require("../../../clicks-shared/utils/phone");
const { placeholderEmail } = require("../../../clicks-shared/utils/staffAccount");
const { currentCountryCode } = require("../../../clicks-shared/utils/countryContext");
const { roundMoney } = require("../../../clicks-shared/utils/technicianSettlement");
const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");

const E164_RE = /^\+[1-9]\d{7,14}$/;
const SALE_LOCK_MS = 20 * 1000;
const LIST_LIMIT = 100;
/** A job counts as "the job it was sold during" for this long after it moved. */
const JOB_LINK_WINDOW_MS = 6 * 60 * 60 * 1000;
const QATAR_UTC_OFFSET_MS = 3 * 60 * 60 * 1000;

const isId = (value) => mongoose.isValidObjectId(String(value || ""));

function fail(res, status, code, message, extra = {}) {
  return res.status(status).json({ error: message, code, ...extra });
}

function handle(res, req, err, fallback) {
  const status = err.status || 500;
  if (status >= 500) captureHandledError(err, req);
  return res.status(status).json({
    error: status >= 500 ? fallback : err.message,
    code: err.code || "PACKAGE_SALE_FAILED",
    ...(err.extra || {}),
  });
}

/** Selling is on: the switch is not off and this market sells packages. */
function sellingOn() {
  return packageSalesEnabled() && getLaunchFlags().customerMembership;
}

function requireSelling(req, res, next) {
  if (!sellingOn()) {
    return fail(res, 503, "PACKAGE_SALES_OFF", "Selling packages is switched off right now.");
  }
  return next();
}

/** Tests replace the sender through app.set("sendSms"). */
function smsSenderFor(req) {
  return req.app.get("sendSms") || require("../services/smsService").sendSMS;
}

async function waitForLease(name, ttlMs, waitMs = 4000) {
  const holder = `${PROCESS_HOLDER}:${randomUUID()}`;
  const deadline = Date.now() + waitMs;
  for (;;) {
    const lease = await acquireLease(name, ttlMs, { holder });
    if (lease) return lease;
    if (Date.now() >= deadline) return null;
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
}

function startOfQatarMonth(now = new Date()) {
  const q = new Date(now.getTime() + QATAR_UTC_OFFSET_MS);
  return new Date(Date.UTC(q.getUTCFullYear(), q.getUTCMonth(), 1) - QATAR_UTC_OFFSET_MS);
}

function technicianName(tech) {
  return `${tech?.firstName || ""} ${tech?.lastName || ""}`.trim();
}

function vehiclePayload(vehicle) {
  return {
    id: String(vehicle._id),
    label: carLabel(vehicle),
    plate: vehicle.plate_number || "",
    year: vehicle.year || null,
  };
}

function customerPayload(customer, carsCount) {
  return {
    id: String(customer._id),
    name: personName(customer),
    first_name: customer.first_name || "",
    phone: customer.phone_number || "",
    // An account staff made that its owner has not signed in to yet.
    has_app: !(customer.account_origin === "staff" && !customer.claimed_at),
    cars_count: carsCount,
  };
}

const VEHICLE_POPULATE = [
  { path: "vehicle_make", select: "makeName" },
  { path: "vehicle_model", select: "modelName" },
];

/** The customer's cars, each with the packages on it and any sale waiting. */
async function carsWithPackages(customerId) {
  const [vehicles, subs] = await Promise.all([
    CustomerVehicle.find({ customer_id: customerId }).populate(VEHICLE_POPULATE).sort({ createdAt: 1 }),
    CustomerSubscription.find({
      customer_id: customerId,
      status: { $in: ["active", "pending_payment"] },
    }),
  ]);
  const now = new Date();
  return vehicles.map((vehicle) => {
    const mine = subs.filter((sub) => String(sub.customer_vehicle_id) === String(vehicle._id));
    const packages = mine
      .filter((sub) => packageStatus(sub, now) === "active")
      .map((sub) => ({
        plan_name: sub.planName || "",
        plan_name_ar: sub.planNameAr || "",
        category: categoryOf(sub),
        ends_at: sub.endDate || null,
      }));
    const waiting = mine.find(
      (sub) =>
        sub.source === "technician" &&
        saleStatus(sub, now) === "waiting_finance"
    );
    return {
      ...vehiclePayload(vehicle),
      packages,
      waiting_sale: waiting
        ? { id: String(waiting._id), status: saleStatus(waiting, now), plan_name: waiting.planName || "" }
        : null,
    };
  });
}

/** GET /package-sales/summary — the line under "My package sales" in Settings. */
async function getSummary(req, res) {
  try {
    if (!sellingOn()) return res.json({ enabled: false, month_count: 0, waiting_finance: 0 });
    const technicianId = req.user.id;
    const [monthCount, waitingFinance] = await Promise.all([
      CustomerSubscription.countDocuments({
        source: "technician",
        "sale.sold_by": technicianId,
        paid_at: { $gte: startOfQatarMonth() },
        status: { $in: ["active", "expired"] },
      }),
      CustomerSubscription.countDocuments({
        source: "technician",
        "sale.sold_by": technicianId,
        status: "pending_payment",
        "sale.method": "fawran",
      }),
    ]);
    res.json({ enabled: true, month_count: monthCount, waiting_finance: waitingFinance });
  } catch (err) {
    handle(res, req, err, "Could not load your package sales.");
  }
}

/** GET /package-sales/customer?phone= — find the customer and their cars. */
async function lookupCustomer(req, res) {
  try {
    const phone = normalizePhoneE164(String(req.query.phone || ""));
    if (!phone || !E164_RE.test(phone)) {
      return fail(res, 400, "PHONE_INVALID", "Enter the customer's full mobile number.");
    }
    const customer = await findCustomerByPhone(Customer, phone, {}, "+deleted_at");
    if (!customer) return res.json({ found: false, phone });
    if (customer.deleted_at) {
      return fail(
        res,
        409,
        "CUSTOMER_DELETED",
        "This number belongs to a deleted account. The customer can bring it back by signing up in the app again."
      );
    }
    const vehicles = await carsWithPackages(customer._id);
    res.json({
      found: true,
      phone: customer.phone_number || phone,
      customer: customerPayload(customer, vehicles.length),
      vehicles,
    });
  } catch (err) {
    handle(res, req, err, "Could not look up this number.");
  }
}

/** Check one car as typed and return the fields to store. Throws SaleError. */
async function resolveVehicle(raw) {
  const makeId = isId(raw?.vehicle_make) ? raw.vehicle_make : null;
  const modelId = isId(raw?.vehicle_model) ? raw.vehicle_model : null;
  if (!makeId || !modelId) {
    throw new SaleError(400, "VEHICLE_FIELDS_REQUIRED", "Choose the car's make and model.");
  }
  const [make, model] = await Promise.all([
    VehicleMake.findById(makeId).select("_id").lean(),
    VehicleModel.findById(modelId).select("_id makeId").lean(),
  ]);
  if (!make) throw new SaleError(400, "VEHICLE_MAKE_UNKNOWN", "That make is not in the list.");
  if (!model || String(model.makeId) !== String(make._id)) {
    throw new SaleError(400, "VEHICLE_MODEL_UNKNOWN", "That model does not belong to the make.");
  }
  const year = Math.trunc(Number(raw?.year));
  const latest = new Date().getUTCFullYear() + 1;
  if (!Number.isFinite(year) || year < 1950 || year > latest) {
    throw new SaleError(400, "VEHICLE_YEAR_INVALID", `Enter a year between 1950 and ${latest}.`);
  }
  const plate = String(raw?.plate_number || "").trim().slice(0, 20);
  if (!plate) throw new SaleError(400, "VEHICLE_PLATE_REQUIRED", "Enter the plate number.");
  // Same rule as the customer app: one account per plate.
  const owner = await CustomerVehicle.findOne({ plate_number: plate }).select("_id").lean();
  if (owner) {
    throw new SaleError(409, "PLATE_ALREADY_REGISTERED", `Plate ${plate} is already on another account.`);
  }
  const type = await VehicleType.findOne({ isActive: true }).sort({ typeName: 1 }).select("_id").lean();
  if (!type) throw new SaleError(400, "VEHICLE_TYPE_MISSING", "No vehicle type is set up yet.");
  return {
    vehicle_make: makeId,
    vehicle_model: modelId,
    vehicle_type: type._id,
    year,
    plate_number: plate,
  };
}

/** "Ahmed Mohamed" → first and last name; one word is not enough. */
function splitName(body) {
  const first = String(body?.first_name || "").trim();
  const last = String(body?.last_name || "").trim();
  if (first && last) return { first, last };
  const words = String(body?.name || `${first} ${last}`).trim().split(/\s+/).filter(Boolean);
  if (words.length < 2) return null;
  return { first: words[0], last: words.slice(1).join(" ") };
}

/**
 * POST /package-sales/customers — a customer who is not in Sanad RSA yet.
 * Makes their account (they take it over later by signing in to the app
 * with a code sent to this number) and their first car.
 */
async function createCustomer(req, res) {
  let customer = null;
  try {
    const phone = normalizePhoneE164(String(req.body?.phone || ""));
    if (!phone || !E164_RE.test(phone)) {
      return fail(res, 400, "PHONE_INVALID", "Enter the customer's full mobile number.");
    }
    const name = splitName(req.body);
    if (!name || name.first.length > 50 || name.last.length > 50) {
      return fail(res, 400, "NAME_INVALID", "Enter the customer's first and last name.");
    }
    if (!phoneAllowedByPolicy(phone, await getPhonePolicy())) {
      return fail(res, 400, "PHONE_COUNTRY_NOT_ALLOWED", "Numbers from this country are not open for sign-up.");
    }
    const existing = await findCustomerByPhone(Customer, phone, {}, "+deleted_at");
    if (existing) {
      return fail(
        res,
        409,
        existing.deleted_at ? "CUSTOMER_DELETED" : "PHONE_ALREADY_REGISTERED",
        existing.deleted_at
          ? "This number belongs to a deleted account. The customer can bring it back by signing up in the app again."
          : "This number already has an account.",
        existing.deleted_at ? {} : { customer_id: String(existing._id) }
      );
    }
    const vehicleFields = await resolveVehicle(req.body?.vehicle);
    const technician = await Technician.findById(req.user.id).select("countryCode").lean();

    const customerId = new mongoose.Types.ObjectId();
    customer = await Customer.create({
      _id: customerId,
      countryCode: currentCountryCode() || technician?.countryCode || "QA",
      phone_number: phone,
      first_name: name.first,
      last_name: name.last,
      email: placeholderEmail(customerId),
      // Nobody knows this value. The owner chooses a password when they sign
      // in to the app with the code sent to this number.
      password: await bcrypt.hash(crypto.randomBytes(32).toString("hex"), 10),
      status: "Active",
      account_origin: "staff",
      claimed_at: null,
      created_by_technician: req.user.id,
    });
    const vehicle = await CustomerVehicle.create({ ...vehicleFields, customer_id: customer._id });
    await vehicle.populate(VEHICLE_POPULATE);
    res.status(201).json({
      found: true,
      created: true,
      phone,
      customer: customerPayload(customer, 1),
      vehicles: [{ ...vehiclePayload(vehicle), packages: [], waiting_sale: null }],
    });
  } catch (err) {
    // Undo the half that was written: an account with no car cannot be sold to.
    if (customer) {
      await Promise.allSettled([
        CustomerVehicle.deleteMany({ customer_id: customer._id }),
        Customer.deleteOne({ _id: customer._id }),
      ]);
    }
    if (err.code === 11000) {
      return fail(res, 409, "PHONE_ALREADY_REGISTERED", "This number already has an account.");
    }
    handle(res, req, err, "Could not add the customer.");
  }
}

/** POST /package-sales/customers/:customerId/vehicles — another car. */
async function addVehicle(req, res) {
  try {
    const { customerId } = req.params;
    if (!isId(customerId)) return fail(res, 404, "CUSTOMER_NOT_FOUND", "Customer not found.");
    const customer = await Customer.findById(customerId).select("+deleted_at");
    if (!customer || customer.deleted_at) {
      return fail(res, 404, "CUSTOMER_NOT_FOUND", "Customer not found.");
    }
    const vehicleFields = await resolveVehicle(req.body?.vehicle || req.body);
    await CustomerVehicle.create({ ...vehicleFields, customer_id: customer._id });
    const vehicles = await carsWithPackages(customer._id);
    res.status(201).json({
      found: true,
      phone: customer.phone_number,
      customer: customerPayload(customer, vehicles.length),
      vehicles,
    });
  } catch (err) {
    handle(res, req, err, "Could not add the car.");
  }
}

/** The customer and car a request names; the car must be the customer's. */
async function loadCar(vehicleId) {
  if (!isId(vehicleId)) throw new SaleError(404, "SERVICE_VEHICLE_NOT_FOUND", "Car not found.");
  const vehicle = await CustomerVehicle.findById(vehicleId).populate(VEHICLE_POPULATE);
  if (!vehicle) throw new SaleError(404, "SERVICE_VEHICLE_NOT_FOUND", "Car not found.");
  const customer = await Customer.findById(vehicle.customer_id).select("+deleted_at");
  if (!customer || customer.deleted_at) {
    throw new SaleError(404, "CUSTOMER_NOT_FOUND", "Customer not found.");
  }
  return { vehicle, customer };
}

/**
 * GET /package-sales/plans?vehicle_id= — what this car can be sold, at the
 * fixed prices, and the ways the customer can pay.
 */
async function listPlans(req, res) {
  try {
    const { vehicle, customer } = await loadCar(req.query.vehicle_id);
    const registry = require("../../../clicks-shared/services/countryRegistry");
    const market = await registry.getCountry(customer.countryCode || currentCountryCode() || "QA");
    const [plans, subs, earnings] = await Promise.all([
      SubscriptionPlan.find({ active: true, ...registry.countryMatch(market?.code || "QA") }).sort({
        sortOrder: 1,
        code: 1,
      }),
      CustomerSubscription.find({
        customer_vehicle_id: vehicle._id,
        status: { $in: ["active", "pending_payment"] },
      }),
      TechnicianEarnings.findOne({ technician_id: req.user.id }).select("cash_balance").lean(),
    ]);
    const now = new Date();
    const live = subs.filter((sub) => packageStatus(sub, now) === "active");
    const waiting = subs.filter(
      (sub) =>
        sub.source === "technician" &&
        saleStatus(sub, now) === "waiting_finance"
    );
    const rows = plans.map((plan) => {
      const category = categoryOf(plan);
      const has = live.find((sub) => categoryOf(sub) === category);
      const pending = waiting.find((sub) => categoryOf(sub) === category);
      let blocked = "";
      if (has) blocked = String(has.plan_id) === String(plan._id) ? "on_this_car" : "kind_taken";
      else if (pending) blocked = "sale_waiting";
      return {
        id: String(plan._id),
        code: plan.code,
        name_en: plan.name_en,
        name_ar: plan.name_ar || "",
        category,
        description_en: plan.description_en || "",
        description_ar: plan.description_ar || "",
        discount_percent: Number(plan.discountPercent || 0),
        intervals: (plan.intervals || []).map((row) => ({
          interval: row.interval,
          duration_months: row.durationMonths,
          price: Number(row.priceQar) || 0,
          included: (row.included || []).map((inc) => ({
            service_types: inc.serviceTypes || [],
            quota: inc.quota,
            per: inc.per || "period",
          })),
        })),
        available: !blocked,
        blocked,
        blocked_until: has?.endDate || null,
        waiting_sale_id: pending ? String(pending._id) : null,
      };
    });
    const inUse = new Set(rows.map((row) => row.category));
    const number = fawranNumber();
    res.json({
      customer: customerPayload(customer, 0),
      vehicle: vehiclePayload(vehicle),
      plans: rows,
      categories: PACKAGE_CATEGORIES.filter((c) => inUse.has(c.code)),
      currency: market?.currency || "QAR",
      methods: {
        cash: true,
        card: true,
        fawran: Boolean(number),
      },
      fawran_number: number,
      cash_balance: roundMoney(earnings?.cash_balance),
    });
  } catch (err) {
    handle(res, req, err, "Could not load the packages.");
  }
}

/** The technician's recent job for this customer, when there is one. */
async function jobSoldDuring(technicianId, customerId, jobId) {
  const filter = { assignedTechnician: technicianId, job_status: { $ne: "cancelled" } };
  if (isId(jobId)) {
    return Job.findOne({ ...filter, _id: jobId }).select("_id job_reference").lean();
  }
  return Job.findOne({
    ...filter,
    customer_id: customerId,
    updatedAt: { $gte: new Date(Date.now() - JOB_LINK_WINDOW_MS) },
  })
    .sort({ updatedAt: -1 })
    .select("_id job_reference")
    .lean();
}

async function loadSale(id, technicianId) {
  if (!isId(id)) return null;
  return CustomerSubscription.findOne({
    _id: id,
    source: "technician",
    "sale.sold_by": technicianId,
  }).populate(SALE_POPULATE);
}

/** Text the receipt for a package that is now on. Never throws. */
async function textReceipt(req, sub, { lang } = {}) {
  try {
    const sale = serializeSale(sub);
    if (!sale.customer.phone || sale.status !== "paid") return false;
    const language = smsLanguage(sub.customer_id, lang || sub.sale.sms_lang);
    await smsSenderFor(req)(sale.customer.phone, receiptSmsText(sale, { lang: language }));
    return true;
  } catch (err) {
    console.error("[package-sale] receipt text failed:", err.message);
    return false;
  }
}

/**
 * POST /package-sales — sell `plan_id` (+ `interval`) for `vehicle_id`,
 * paid by `method`.
 */
async function createSale(req, res) {
  let lease = null;
  let created = null;
  try {
    const { plan_id, interval, method } = req.body || {};
    const lang = req.body?.lang === "ar" ? "ar" : "en";
    if (!SALE_METHODS.includes(method)) {
      return fail(res, 400, "PACKAGE_SALE_METHOD", "Choose how the customer pays.");
    }
    if (!["month", "year"].includes(interval) || !isId(plan_id)) {
      return fail(res, 400, "MEMBERSHIP_CHECKOUT_INVALID", "Choose a package.");
    }
    const reference = String(req.body?.reference || "").trim().slice(0, 80);
    if (method === "card" && !reference) {
      return fail(res, 400, "PACKAGE_SALE_RECEIPT_REQUIRED", "Enter the receipt number from the card machine.");
    }
    if (method === "fawran" && !fawranNumber()) {
      return fail(res, 400, "PACKAGE_SALE_METHOD", "Fawran is not available for package sales yet.");
    }

    const { vehicle, customer } = await loadCar(req.body?.vehicle_id);
    const plan = await SubscriptionPlan.findOne({ _id: plan_id, active: true });
    if (!plan) return fail(res, 404, "MEMBERSHIP_PLAN_NOT_FOUND", "This package is not sold any more.");
    const sku = findInterval(plan, interval);
    const amount = sku ? formatAmount(sku.priceQar) : null;
    if (!sku || !amount) {
      return fail(res, 400, "MEMBERSHIP_INTERVAL_UNAVAILABLE", "This package is not sold for that period.");
    }
    const registry = require("../../../clicks-shared/services/countryRegistry");
    const planCountry = await registry.countryOf(plan);

    // One sale per car at a time: a double tap waits for the first.
    lease = await waitForLease(`membership-checkout:${vehicle._id}`, SALE_LOCK_MS);
    if (!lease) {
      return fail(res, 409, "CHECKOUT_BUSY", "A sale is already in progress for this car.");
    }

    const sameKind = await CustomerSubscription.find({
      customer_vehicle_id: vehicle._id,
      status: { $in: ["active", "pending_payment"] },
      ...categoryFilter(plan.category),
    });
    const now = new Date();
    for (const other of sameKind) {
      if (other.status === "active") {
        if (other.resolveStatus(now) === "active") {
          return fail(res, 409, "MEMBERSHIP_ALREADY_ACTIVE", "This car already has a package of this kind.", {
            ends_at: other.endDate || null,
          });
        }
        other.status = "expired";
        await other.save();
        continue;
      }
      if (other.source !== "technician") continue;
      if (saleStatus(other, now) === "waiting_finance") {
        return fail(
          res,
          409,
          "PACKAGE_SALE_WAITING",
          "A package of this kind is already waiting for finance on this car.",
          { sale_id: String(other._id) }
        );
      }
    }

    const technician = await Technician.findById(req.user.id).select("firstName lastName").lean();
    const job = await jobSoldDuring(req.user.id, customer._id, req.body?.job_id);
    const number = await nextSequence("package_sale");

    created = await CustomerSubscription.create({
      countryCode: planCountry.code,
      currency: planCountry.currency,
      customer_id: customer._id,
      customer_vehicle_id: vehicle._id,
      plan_id: plan._id,
      planCode: plan.code,
      planName: plan.name_en,
      planNameAr: plan.name_ar || "",
      category: categoryOf(plan),
      interval,
      durationMonths: sku.durationMonths,
      priceQar: sku.priceQar,
      discountPercent: plan.discountPercent,
      included: sku.included || [],
      eligibleServiceTypes: plan.eligibleServiceTypes || [],
      status: "pending_payment",
      source: "technician",
      sale: {
        number,
        sold_by: req.user.id,
        sold_by_name: technicianName(technician),
        job_id: job?._id || null,
        job_reference: job?.job_reference || "",
        method,
        reference,
        sms_lang: lang,
        finance_status: method === "fawran" ? "waiting" : "",
      },
      history: [
        {
          action: "technician_sale_started",
          by_type: "technician",
          by_id: req.user.id,
          note: method,
        },
      ],
    });
    let sub = created;

    if (method === "cash" || method === "card") {
      pushHistory(sub, method === "cash" ? "cash_received" : "card_machine_paid", {
        by_type: "technician",
        by_id: req.user.id,
        note: reference,
      });
      sub = await activatePaidToTechnician(sub);
      const fresh = await CustomerSubscription.findById(sub._id).populate(SALE_POPULATE);
      const [texted, earnings] = await Promise.all([
        textReceipt(req, fresh, { lang }),
        TechnicianEarnings.findOne({ technician_id: req.user.id }).select("cash_balance").lean(),
      ]);
      return res.status(201).json({
        sale: serializeSale(fresh),
        sms_sent: texted,
        cash_balance: roundMoney(earnings?.cash_balance),
      });
    }

    // Fawran: waits for finance.
    await sub.populate(SALE_POPULATE);
    return res.status(201).json({
      sale: serializeSale(sub),
      sms_sent: false,
      fawran_number: fawranNumber(),
    });
  } catch (err) {
    handle(res, req, err, "Could not start the sale.");
  } finally {
    if (lease?.release) await lease.release().catch(() => {});
  }
}

/** GET /package-sales — my sales, newest first, with this month's totals. */
async function listSales(req, res) {
  try {
    const technicianId = req.user.id;
    const now = new Date();
    const rows = await CustomerSubscription.find({
      source: "technician",
      "sale.sold_by": technicianId,
    })
      .sort({ createdAt: -1 })
      .limit(LIST_LIMIT)
      .populate(SALE_POPULATE);
    const sales = rows.map((row) => serializeSale(row, { now }));
    const monthStart = startOfQatarMonth(now);
    const paidThisMonth = sales.filter(
      (sale) => sale.status === "paid" && sale.paid_at && new Date(sale.paid_at) >= monthStart
    );
    res.json({
      sales,
      summary: {
        month_count: paidThisMonth.length,
        month_total: roundMoney(paidThisMonth.reduce((sum, sale) => sum + sale.price, 0)),
        waiting_finance: sales.filter((sale) => sale.status === "waiting_finance").length,
        currency: sales[0]?.currency || "QAR",
      },
    });
  } catch (err) {
    handle(res, req, err, "Could not load your package sales.");
  }
}

/** GET /package-sales/:id — one sale. */
async function getSale(req, res) {
  try {
    const sub = await loadSale(req.params.id, req.user.id);
    if (!sub) return fail(res, 404, "PACKAGE_SALE_NOT_FOUND", "Sale not found.");
    res.json({ sale: serializeSale(sub) });
  } catch (err) {
    handle(res, req, err, "Could not load the sale.");
  }
}

/**
 * POST /package-sales/:id/cancel — take back a Fawran offer that finance has
 * not confirmed. Finance no longer sees it waiting.
 */
async function cancelSale(req, res) {
  try {
    const sub = await loadSale(req.params.id, req.user.id);
    if (!sub) return fail(res, 404, "PACKAGE_SALE_NOT_FOUND", "Sale not found.");
    const status = saleStatus(sub);
    if (status === "not_paid" || status === "not_received") {
      return res.json({ sale: serializeSale(sub) });
    }
    if (status !== "waiting_finance") {
      return fail(res, 409, "PACKAGE_SALE_NOT_WAITING", "This sale was already paid.");
    }
    sub.status = "cancelled";
    sub.cancelled_at = new Date();
    sub.cancel_reason = "technician_cancelled";
    sub.cancelled_by = { type: "technician", id: req.user.id };
    if (sub.sale.method === "fawran") sub.sale.finance_status = "";
    pushHistory(sub, "cancelled", {
      by_type: "technician",
      by_id: req.user.id,
      note: "offer cancelled by the technician",
    });
    await sub.save();
    res.json({ sale: serializeSale(sub) });
  } catch (err) {
    handle(res, req, err, "Could not cancel the offer.");
  }
}

/**
 * POST /internal/package-sale-updated — the admin API (finance confirmed or
 * refused a Fawran sale) asks this API to
 * tell the technician: the socket event for an open app, a push for one in
 * the background, and the customer's receipt text after a Fawran confirm.
 */
async function notifyPackageSaleUpdated(req, res) {
  try {
    const { technician_id, sale_id, event, status, title, body } = req.body || {};
    if (!isId(technician_id) || !isId(sale_id)) {
      return res.status(400).json({ message: "technician_id and sale_id are required" });
    }
    await deliverToTechnician(req.app, {
      technician_id: String(technician_id),
      sale_id: String(sale_id),
      event: String(event || ""),
      status: String(status || ""),
      title: String(title || ""),
      body: String(body || ""),
    });
    if (event === "fawran_confirmed") {
      // Claimed first, so an outbox retry does not text the customer twice.
      const claimed = await CustomerSubscription.findOneAndUpdate(
        { _id: sale_id, source: "technician", "sale.sms_sent_at": null },
        { $set: { "sale.sms_sent_at": new Date() }, $inc: { "sale.sms_count": 1 } },
        { new: true }
      ).populate(SALE_POPULATE);
      if (claimed) await textReceipt(req, claimed);
    }
    res.json({ message: "Technician told" });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to tell the technician" });
  }
}

/** The socket event and the push for one sale update. */
async function deliverToTechnician(app, { technician_id, sale_id, event, status, title, body }) {
  const notifyTechnicianJobEvent = app.get("notifyTechnicianJobEvent");
  if (notifyTechnicianJobEvent) {
    await notifyTechnicianJobEvent(technician_id, "packageSaleUpdated", { sale_id, event, status });
  }
  if (!title) return;
  try {
    const tech = await Technician.findById(technician_id).select("fcm_token").lean();
    if (tech?.fcm_token) {
      const { sendPackageSalePush } = require("../services/fcmService");
      sendPackageSalePush(tech, {
        sale_id,
        status,
        title: title.slice(0, 120),
        body: body.slice(0, 300),
      }).catch(() => {});
    }
  } catch (pushErr) {
    console.error("[package-sale-updated] push failed:", pushErr.message);
  }
}

module.exports = {
  requireSelling,
  getSummary,
  lookupCustomer,
  createCustomer,
  addVehicle,
  listPlans,
  createSale,
  listSales,
  getSale,
  cancelSale,
  notifyPackageSaleUpdated,
  deliverToTechnician,
};
