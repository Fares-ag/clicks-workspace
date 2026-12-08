/**
 * Packages sold by a technician (owner, 6 Dec 2026).
 *
 * A technician sells a real package (a CustomerSubscription, the same row a
 * purchase in the customer app makes) to any customer, with or without a
 * job. The package records who sold it and how the customer paid:
 *
 * - cash:   paid to the technician. On at once; the amount goes onto the
 *           technician's cash balance and into their settlement as its own
 *           "Package sale" line, so it is handed in with the job cash.
 * - card:   the technician's card machine. On at once; the receipt number
 *           is kept. Nothing is added to the technician's cash.
 * - fawran: the customer sends the money to the company. The package waits
 *           until finance confirms the transfer arrived.
 *
 * Both APIs use this file: the technician API to sell, the admin API for
 * finance's confirmation and the reports.
 *
 * There is no payment link: the owner took it out on 7 Dec 2026.
 */
const CustomerSubscription = require("../models/CustomerSubscription");
const TechnicianEarnings = require("../models/TechnicianEarnings");
const TechnicianSettlement = require("../models/TechnicianSettlement");
const Notification = require("../models/Notification");
const { computeSettlementTotals, roundMoney } = require("../utils/technicianSettlement");
const { activateSubscription, pushHistory, categoryOf } = require("./membershipEntitlement");
const { currentCountryCode } = require("../utils/countryContext");

const SALE_METHODS = ["cash", "card", "fawran"];
const QATAR_UTC_OFFSET_MS = 3 * 60 * 60 * 1000;

const METHOD_LABELS = {
  cash: "Cash",
  card: "Card machine",
  fawran: "Fawran",
};

/** Technicians can sell unless TECHNICIAN_PACKAGE_SALES is switched off. */
function packageSalesEnabled() {
  const raw = String(process.env.TECHNICIAN_PACKAGE_SALES || "").toLowerCase();
  return !["0", "false", "off", "no"].includes(raw);
}

/** The company's Fawran number customers send to. Empty: Fawran is not offered. */
function fawranNumber() {
  return String(process.env.PACKAGE_SALE_FAWRAN_NUMBER || "").trim();
}

function saleLabel(number) {
  const n = Number(number);
  return n > 0 ? `PKG-${String(n).padStart(5, "0")}` : "";
}

function qatarDay(date) {
  if (!date) return "";
  return new Date(new Date(date).getTime() + QATAR_UTC_OFFSET_MS).toISOString().slice(0, 10);
}

/** The package's own status; works on plain objects too. */
function packageStatus(sub, now = new Date()) {
  if (["cancelled", "pending_payment", "paid_duplicate"].includes(sub.status)) return sub.status;
  if (sub.endDate && new Date(sub.endDate) < now) return "expired";
  return sub.status;
}

/**
 * Where a sale stands, in the words the screens use:
 *   waiting_finance  Fawran, finance has not confirmed
 *   paid             the package is (or was) on
 *   not_paid         the offer was cancelled before it was paid
 *   not_received     finance did not receive the Fawran transfer
 *   refunding        paid, but the car already had a package of this kind
 *   cancelled        was on, then cancelled by staff
 */
function saleStatus(sub, now = new Date()) {
  const status = packageStatus(sub, now);
  const method = sub.sale?.method || "";
  if (status === "paid_duplicate") return "refunding";
  if (status === "active" || status === "expired") return "paid";
  if (status === "pending_payment") {
    // Only Fawran waits. Cash and card go on in the same request, so one
    // left waiting was never paid.
    return method === "fawran" ? "waiting_finance" : "not_paid";
  }
  if (sub.sale?.finance_status === "rejected") return "not_received";
  return sub.paid_at ? "cancelled" : "not_paid";
}

function personName(doc) {
  return `${doc?.first_name || ""} ${doc?.last_name || ""}`.trim();
}

function carLabel(vehicle) {
  if (!vehicle || typeof vehicle !== "object") return "";
  return `${vehicle.vehicle_make?.makeName || ""} ${vehicle.vehicle_model?.modelName || ""}`.trim();
}

/**
 * Why an offer that was never paid ended: "technician" (they cancelled it)
 * or "" (anything else).
 */
function endedReason(o, status) {
  if (status !== "not_paid") return "";
  if (o.cancelled_by?.type === "technician") return "technician";
  return "";
}

/** What to load with a sale so serializeSale() has names to show. */
const SALE_POPULATE = [
  { path: "customer_id", select: "first_name last_name phone_number app_language account_origin claimed_at" },
  {
    path: "customer_vehicle_id",
    select: "vehicle_make vehicle_model plate_number year",
    populate: [
      { path: "vehicle_make", select: "makeName" },
      { path: "vehicle_model", select: "modelName" },
    ],
  },
];

/** One sale as the technician app and the portals read it. */
function serializeSale(sub, { now = new Date() } = {}) {
  const o = sub.toObject ? sub.toObject() : sub;
  const sale = o.sale || {};
  const customer = o.customer_id && typeof o.customer_id === "object" && o.customer_id._id ? o.customer_id : null;
  const vehicle =
    o.customer_vehicle_id && typeof o.customer_vehicle_id === "object" && o.customer_vehicle_id._id
      ? o.customer_vehicle_id
      : null;
  const status = saleStatus(o, now);
  return {
    id: String(o._id),
    number: saleLabel(sale.number),
    status,
    package_status: packageStatus(o, now),
    plan: {
      id: String(o.plan_id || ""),
      code: o.planCode || "",
      name: o.planName || "",
      name_ar: o.planNameAr || "",
      category: categoryOf(o),
    },
    interval: o.interval,
    duration_months: o.durationMonths,
    price: Number(o.priceQar) || 0,
    currency: o.currency || "QAR",
    customer: customer
      ? {
          id: String(customer._id),
          name: personName(customer),
          first_name: customer.first_name || "",
          phone: customer.phone_number || "",
          // An account staff made that its owner has not signed in to yet.
          has_app: !(customer.account_origin === "staff" && !customer.claimed_at),
        }
      : { id: String(o.customer_id || ""), name: "", first_name: "", phone: "", has_app: true },
    vehicle: vehicle
      ? {
          id: String(vehicle._id),
          label: carLabel(vehicle),
          plate: vehicle.plate_number || "",
          year: vehicle.year || null,
        }
      : { id: String(o.customer_vehicle_id || ""), label: "", plate: "", year: null },
    method: sale.method || "",
    method_label: METHOD_LABELS[sale.method] || "",
    reference: sale.reference || "",
    sold_by: { id: sale.sold_by ? String(sale.sold_by) : "", name: sale.sold_by_name || "" },
    job: sale.job_id ? { id: String(sale.job_id), reference: sale.job_reference || "" } : null,
    created_at: o.createdAt || null,
    paid_at: o.paid_at || null,
    ended_reason: endedReason(o, status),
    valid_until: o.endDate || null,
    finance: {
      status: sale.finance_status || "",
      by_name: sale.finance_by_name || "",
      at: sale.finance_at || null,
      note: sale.finance_note || "",
    },
    cash_credited: Number(sale.cash_credited) || 0,
    settlement_id: sale.settlement_id ? String(sale.settlement_id) : null,
  };
}

// ---------------------------------------------------------------------------
// Text messages
// ---------------------------------------------------------------------------

const ARABIC_DIGITS = "٠١٢٣٤٥٦٧٨٩";

function arabicDigits(text) {
  return String(text).replace(/[0-9]/g, (d) => ARABIC_DIGITS[Number(d)]);
}

function moneyText(amount) {
  const n = roundMoney(amount);
  return Number.isInteger(n) ? String(n) : n.toFixed(2);
}

function durationText(months, lang) {
  const n = Math.max(Math.trunc(Number(months) || 1), 1);
  if (lang === "ar") {
    if (n === 1) return "شهر";
    if (n === 2) return "شهرين";
    if (n === 12) return "سنة";
    return `${arabicDigits(n)} ${n <= 10 ? "أشهر" : "شهرًا"}`;
  }
  if (n === 12) return "1 year";
  return n === 1 ? "1 month" : `${n} months`;
}

function currencyText(currency, lang) {
  const code = String(currency || "QAR").toUpperCase();
  if (lang === "ar" && code === "QAR") return "ر.ق";
  return code;
}

function dateText(date, lang) {
  const d = new Date(new Date(date).getTime() + QATAR_UTC_OFFSET_MS);
  const day = d.getUTCDate();
  const year = d.getUTCFullYear();
  if (lang === "ar") {
    const months = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
    return `${arabicDigits(day)} ${months[d.getUTCMonth()]} ${arabicDigits(year)}`;
  }
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${day} ${months[d.getUTCMonth()]} ${year}`;
}

function smsFacts(sale, lang) {
  const car = [sale.vehicle.label, sale.vehicle.plate].filter(Boolean).join(" ");
  const price = moneyText(sale.price);
  return {
    plan: lang === "ar" ? sale.plan.name_ar || sale.plan.name : sale.plan.name,
    car,
    price: lang === "ar" ? arabicDigits(price) : price,
    currency: currencyText(sale.currency, lang),
    duration: durationText(sale.duration_months, lang),
  };
}

/** The receipt for a package paid to the technician or by Fawran. */
function receiptSmsText(sale, { lang = "en" } = {}) {
  const f = smsFacts(sale, lang);
  const until = sale.valid_until ? dateText(sale.valid_until, lang) : "";
  if (lang === "ar") {
    const how = { cash: "نقدًا", card: "بالبطاقة", fawran: "عبر فورا" }[sale.method] || "";
    const forCar = f.car ? ` لسيارتك ${f.car}` : "";
    return `سند: باقة ${f.plan}${forCar} مفعّلة${until ? ` حتى ${until}` : ""}. تم دفع ${f.price} ${f.currency}${how ? ` ${how}` : ""}، المرجع ${sale.number}. تجدها في تطبيق سند: سجّل الدخول بهذا الرقم.`;
  }
  const how = { cash: "cash", card: "card", fawran: "Fawran" }[sale.method] || "";
  const forCar = f.car ? ` for ${f.car}` : "";
  return `Sanad RSA: your ${f.plan} package${forCar} is active${until ? ` until ${until}` : ""}. Paid ${f.currency} ${f.price}${how ? ` (${how})` : ""}, ref ${sale.number}. See it in the Sanad RSA app: sign in with this number.`;
}

/** The customer's app language when known, else what the technician's app is in. */
function smsLanguage(customer, fallback) {
  const own = customer?.app_language;
  if (own === "ar" || own === "en") return own;
  return fallback === "ar" ? "ar" : "en";
}

// ---------------------------------------------------------------------------
// Cash: the technician's balance and settlement
// ---------------------------------------------------------------------------

/**
 * A cash sale: the amount goes onto the technician's cash balance, once.
 * Returns what was added (0 when it had been added before).
 */
async function creditSaleCash(sub) {
  const amount = roundMoney(sub.priceQar);
  const technicianId = sub.sale?.sold_by;
  if (!(amount > 0) || !technicianId) return 0;
  // Claim first, so two confirmations of one sale add the cash once.
  const claimed = await CustomerSubscription.updateOne(
    { _id: sub._id, "sale.method": "cash", "sale.cash_credited": { $in: [0, null] } },
    { $set: { "sale.cash_credited": amount } }
  );
  if (!claimed.modifiedCount) return 0;
  try {
    await TechnicianEarnings.findOneAndUpdate(
      { technician_id: technicianId },
      { $inc: { cash_balance: amount }, $set: { updated_at: new Date() } },
      { upsert: true, new: true }
    );
  } catch (err) {
    await CustomerSubscription.updateOne({ _id: sub._id }, { $set: { "sale.cash_credited": 0 } });
    throw err;
  }
  if (sub.sale) sub.sale.cash_credited = amount;
  return amount;
}

/** The settlement line a cash sale puts in. */
function settlementEntryFor(sub) {
  const sale = serializeSale(sub);
  const car = [sale.vehicle.label, sale.vehicle.plate].filter(Boolean).join(" ");
  const what = [sale.plan.name, durationText(sale.duration_months, "en"), car].filter(Boolean).join(" · ");
  return {
    type: "package_sale_cash",
    amount: roundMoney(sub.priceQar),
    date: qatarDay(sub.paid_at || sub.createdAt),
    note: `${sale.number}: ${what}`.slice(0, 500),
    package_sale_id: sub._id,
  };
}

/**
 * Appends the lines of `sales` to a draft settlement. Guarded on the draft's
 * revision and bumped, so a finance user who has it open is told it changed
 * instead of saving over the new line. Returns the updated settlement, or
 * null when it was closed or kept changing.
 */
async function appendSalesToDraft(settlementId, sales) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const current = await TechnicianSettlement.findById(settlementId).lean();
    if (!current || current.status !== "draft") return null;
    const already = new Set(
      (current.entries || [])
        .map((entry) => (entry.package_sale_id ? String(entry.package_sale_id) : ""))
        .filter(Boolean)
    );
    const added = sales.filter((sub) => !already.has(String(sub._id))).map(settlementEntryFor);
    if (!added.length) return current;
    const entries = [...(current.entries || []), ...added];
    const updated = await TechnicianSettlement.findOneAndUpdate(
      { _id: current._id, status: "draft", revision: current.revision },
      {
        $set: { entries, totals: computeSettlementTotals(current.jobs, entries) },
        $inc: { revision: 1 },
      },
      { new: true, lean: true }
    );
    if (updated) return updated;
  }
  return null;
}

/**
 * Puts a cash sale's line into the technician's open settlement: the draft
 * whose period holds the day it was paid, else their newest draft. Without
 * one, the sale waits for the next settlement created.
 * Returns { id, number } of the settlement used, or null.
 */
async function addCashSaleToSettlement(sub) {
  if (sub.sale?.method !== "cash" || !sub.sale?.sold_by) return null;
  const drafts = await TechnicianSettlement.find({
    technician_id: sub.sale.sold_by,
    status: "draft",
  })
    .sort({ period_to: -1, number: -1 })
    .select("_id number period_from period_to")
    .lean();
  const day = qatarDay(sub.paid_at || sub.createdAt);
  const inPeriod = (draft) => day && draft.period_from <= day && day <= draft.period_to;
  const ordered = [...drafts.filter(inPeriod), ...drafts.filter((draft) => !inPeriod(draft))];
  const loaded = sub.populated?.("customer_vehicle_id") ? sub : await CustomerSubscription.findById(sub._id).populate(SALE_POPULATE);
  for (const draft of ordered) {
    const updated = await appendSalesToDraft(draft._id, [loaded]);
    if (!updated) continue;
    await CustomerSubscription.updateOne(
      { _id: sub._id },
      { $set: { "sale.settlement_id": updated._id } }
    );
    return { id: String(updated._id), number: updated.number };
  }
  return null;
}

/**
 * A settlement was just created: the technician's cash sales that are in no
 * settlement yet go into it. Returns the settlement as it is now.
 */
async function attachWaitingCashSales(settlement) {
  const waiting = await CustomerSubscription.find({
    source: "technician",
    "sale.sold_by": settlement.technician_id,
    "sale.method": "cash",
    "sale.cash_credited": { $gt: 0 },
    "sale.settlement_id": null,
  })
    .sort({ paid_at: 1 })
    .populate(SALE_POPULATE);
  if (!waiting.length) return settlement;
  const updated = await appendSalesToDraft(settlement._id, waiting);
  if (!updated) return settlement;
  await CustomerSubscription.updateMany(
    { _id: { $in: waiting.map((sub) => sub._id) }, "sale.settlement_id": null },
    { $set: { "sale.settlement_id": updated._id } }
  );
  return updated;
}

/** A draft settlement was deleted: its cash sales go into the next one. */
async function releaseSalesFromSettlement(settlementId) {
  await CustomerSubscription.updateMany(
    { "sale.settlement_id": settlementId },
    { $set: { "sale.settlement_id": null } }
  );
}

// ---------------------------------------------------------------------------
// Switching a paid sale on
// ---------------------------------------------------------------------------

class SaleError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

/**
 * Cash or card machine: the technician has the money, so the package goes
 * on now. Throws when the car got a package of this kind in the meantime.
 */
async function activatePaidToTechnician(sub) {
  const result = await activateSubscription(sub, null);
  if (result.outcome !== "activated") {
    // Nothing was paid to the company for a row that could not go on.
    await CustomerSubscription.updateOne(
      { _id: sub._id },
      {
        $set: {
          status: "cancelled",
          cancelled_at: new Date(),
          cancel_reason: "superseded",
          paid_at: null,
        },
      }
    );
    throw new SaleError(409, "MEMBERSHIP_ALREADY_ACTIVE", "This car already has a package of this kind");
  }
  if (sub.sale?.method === "cash") {
    await creditSaleCash(result.subscription);
    await addCashSaleToSettlement(result.subscription).catch((err) => {
      // The line is added to the next settlement created instead.
      console.error("[package-sale] settlement line failed:", err.message);
    });
  }
  return result.subscription;
}

/**
 * Finance says the Fawran transfer arrived: the package goes on.
 * @returns {Promise<{ subscription: object, outcome: string }>}
 */
async function confirmFawran(subscriptionId, actor = {}, note = "") {
  const sub = await CustomerSubscription.findOneAndUpdate(
    {
      _id: subscriptionId,
      source: "technician",
      status: "pending_payment",
      "sale.method": "fawran",
      "sale.finance_status": "waiting",
    },
    {
      $set: {
        "sale.finance_status": "confirmed",
        "sale.finance_by": actor.id || null,
        "sale.finance_by_name": actor.name || "",
        "sale.finance_at": new Date(),
        "sale.finance_note": String(note || "").slice(0, 500),
      },
    },
    { new: true }
  );
  if (!sub) {
    throw new SaleError(409, "PACKAGE_SALE_NOT_WAITING", "This sale is not waiting for finance any more");
  }
  pushHistory(sub, "fawran_confirmed", {
    by_type: "finance",
    by_id: actor.id || null,
    note: String(note || "").slice(0, 200),
  });
  const result = await activateSubscription(sub, null);
  return { subscription: result.subscription, outcome: result.outcome };
}

/** Finance did not receive the transfer: the offer ends, nothing goes on. */
async function rejectFawran(subscriptionId, actor = {}, note = "") {
  const now = new Date();
  const sub = await CustomerSubscription.findOneAndUpdate(
    {
      _id: subscriptionId,
      source: "technician",
      status: "pending_payment",
      "sale.method": "fawran",
      "sale.finance_status": "waiting",
    },
    {
      $set: {
        status: "cancelled",
        cancelled_at: now,
        cancel_reason: "fawran_not_received",
        cancelled_by: { type: "finance", id: actor.id || null },
        "sale.finance_status": "rejected",
        "sale.finance_by": actor.id || null,
        "sale.finance_by_name": actor.name || "",
        "sale.finance_at": now,
        "sale.finance_note": String(note || "").slice(0, 500),
      },
      $push: {
        history: {
          action: "fawran_not_received",
          by_type: "finance",
          by_id: actor.id || null,
          note: String(note || "").slice(0, 200),
          at: now,
        },
      },
    },
    { new: true }
  );
  if (!sub) {
    throw new SaleError(409, "PACKAGE_SALE_NOT_WAITING", "This sale is not waiting for finance any more");
  }
  return sub;
}

// ---------------------------------------------------------------------------
// Telling the technician
// ---------------------------------------------------------------------------

let saleNotifier = null;

/**
 * How this process reaches the technician's phone. The technician API sends
 * the socket event and the push itself; the admin API posts to it.
 * @param {(payload: { technician_id: string, sale_id: string, event: string, status: string, title: string, body: string }) => Promise<void>} fn
 */
function setSaleNotifier(fn) {
  saleNotifier = typeof fn === "function" ? fn : null;
}

function technicianCopy(sale, event) {
  const who = sale.customer.first_name || sale.customer.name || "The customer";
  const money = `${sale.currency} ${moneyText(sale.price)}`;
  if (event === "fawran_confirmed") {
    return {
      title: "Fawran confirmed",
      body: `Finance confirmed ${money}. ${sale.plan.name} is on for ${who} (${sale.number}).`,
    };
  }
  if (event === "fawran_rejected") {
    const why = sale.finance.note ? ` ${sale.finance.note}` : "";
    return {
      title: "Fawran not received",
      body: `Finance did not receive ${money} for ${sale.number}.${why}`.trim(),
    };
  }
  if (event === "refunding") {
    return {
      title: "Package paid twice",
      body: `${who} paid ${money}, but the car already has a package of this kind. The payment is being refunded (${sale.number}).`,
    };
  }
  return null;
}

/**
 * Tells the selling technician what happened to a sale: a row in their
 * inbox, then the socket event and push. Never throws.
 */
async function tellTechnician(subscriptionId, event) {
  try {
    const sub = await CustomerSubscription.findById(subscriptionId).populate(SALE_POPULATE);
    if (!sub || sub.source !== "technician" || !sub.sale?.sold_by) return false;
    const sale = serializeSale(sub);
    const copy = technicianCopy(sale, event);
    if (!copy) return false;
    try {
      await Notification.create({
        countryCode: sub.countryCode || currentCountryCode() || "QA",
        audience: "technician",
        technician_id: sub.sale.sold_by,
        type: "package_sale",
        title: copy.title,
        body: copy.body.slice(0, 500),
        data: { sale_id: sale.id, status: sale.status, event },
        read: false,
        dedupe_key: `package_sale:${sale.id}:${event}`,
      });
    } catch (err) {
      // The same event told twice (a retried request): one inbox row is enough.
      if (err.code === 11000) return false;
      console.error("[package-sale] inbox row failed:", err.message);
    }
    if (saleNotifier) {
      await saleNotifier({
        technician_id: String(sub.sale.sold_by),
        sale_id: sale.id,
        event,
        status: sale.status,
        title: copy.title,
        body: copy.body.slice(0, 300),
      });
    }
    return true;
  } catch (err) {
    console.error("[package-sale] telling the technician failed:", err.message);
    return false;
  }
}

module.exports = {
  SALE_METHODS,
  METHOD_LABELS,
  SALE_POPULATE,
  SaleError,
  packageSalesEnabled,
  fawranNumber,
  saleLabel,
  saleStatus,
  packageStatus,
  serializeSale,
  carLabel,
  personName,
  qatarDay,
  receiptSmsText,
  smsLanguage,
  creditSaleCash,
  addCashSaleToSettlement,
  attachWaitingCashSales,
  releaseSalesFromSettlement,
  activatePaidToTechnician,
  confirmFawran,
  rejectFawran,
  setSaleNotifier,
  tellTechnician,
};
