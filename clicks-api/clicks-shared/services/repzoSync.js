/**
 * Sends the finance portal's sales to Repzo Workstation, the accounting
 * system that keeps the books.
 *
 *   an audited job              -> an invoice, and its payment
 *   a refund that went through  -> a credit note, and the money going back
 *   a package bought by card    -> an invoice, paid
 *   an SOS inspection fee paid by card -> an invoice, paid
 *
 * Nothing of a job reaches Repzo before finance audits it (owner, 3 Dec
 * 2026): its inspection fee and its refunds wait for the audit too. The one
 * exception is a cancelled job, which can never be audited: an inspection fee
 * kept on it (and that fee's refund) is sent, or it would never be in the books.
 *
 * Repzo posts the ledger entries itself (invoice: receivable / revenue;
 * payment: cash or bank / receivable), so nothing here writes to a ledger.
 *
 * Nothing calls this from the request path. A sweeper (startRepzoSync) looks
 * for work every couple of minutes, makes one RepzoSyncItem per thing, and
 * sends what is due. A job is sent when finance audits it, not when the
 * technician completes it: Repzo never edits a posted document, so only the
 * signed-off figures go over.
 *
 * Every step first looks in Repzo for what it is about to make (by our
 * reference on the invoice, by what is already paid), so a retry after a
 * crash or a timeout cannot make a second invoice or take a payment twice.
 *
 * Off unless REPZO_SYNC=on, with REPZO_API_KEY and REPZO_SYNC_FROM
 * (YYYY-MM-DD, the first day whose sales belong in Repzo). One market only
 * for now (REPZO_COUNTRY, default QA): a Repzo workspace keeps one
 * company's books.
 */
const Job = require("../models/Job");
const Refund = require("../models/Refund");
const PaymentAttempt = require("../models/PaymentAttempt");
const RepairProcedure = require("../models/RepairProcedure");
const RepzoSyncItem = require("../models/RepzoSyncItem");
const { computeJobPricing } = require("../utils/jobPricing");
const { jobTypeLabel } = require("../constants/jobTypes");
const { acquireLease } = require("./opsLease");
const { repzo, RepzoError, getRepzoConfig, repzoCallCount } = require("./repzoClient");

const QATAR_UTC_OFFSET_MS = 3 * 60 * 60 * 1000;
/** Our reference on Repzo's invoices and contacts: a unique text field. */
const REF_FIELD = "sanad_ref";
const WALK_IN_REF = "walk-in";
const WALK_IN_NAME = "Sanad app customers";
const PARTS_PRODUCT = "Parts and repairs";
const PACKAGE_PRODUCT = "Membership package";
const FEE_PRODUCT = "Inspection fee";
const METHOD_FAWRAN = "Fawran";
const METHOD_LINK = "Payment link";
const METHOD_CARD_MACHINE = "Card machine";
const CASH_PREFIX = "Cash - ";

const CAPTURED = ["paid", "partially_refunded", "refunded"];
/** A card payment that was kept for what it was paid for (not a duplicate). */
const KEPT_OUTCOMES = ["applied", "amount_mismatch", "refunded"];
const PAID_STATUSES = ["paid", "partially_refunded", "refunded"];

const SWEEP_EVERY_MS = 2 * 60 * 1000;
const LEASE_NAME = "repzo-sync";
const LEASE_TTL_MS = 5 * 60 * 1000;
const ENQUEUE_BATCH = 200;
const SEND_BATCH = 25;
/** Repzo allows 120 calls a minute; one sweep stays well under it. */
const CALLS_PER_SWEEP = 90;
const MAX_TEMPORARY_ATTEMPTS = 12;
const MAX_FAULT_ATTEMPTS = 5;
const WAIT_MS = 30 * 60 * 1000;
const FAULT_RETRY_MS = 6 * 60 * 60 * 1000;
const CHANGED_LOOKBACK_MS = 3 * 24 * 60 * 60 * 1000;

/** Something on our side stops this item: said to finance in plain words. */
class SyncProblem extends Error {
  constructor(message, { wait = false, skip = false } = {}) {
    super(message);
    this.name = "SyncProblem";
    this.wait = wait;
    this.skip = skip;
  }
}

function round2(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function money(value) {
  return round2(value).toFixed(2);
}

function tail(id) {
  return String(id || "").slice(-6);
}

function jobDisplayId(job) {
  const reference = String(job?.job_reference || "").trim();
  return reference || `#${tail(job?._id)}`;
}

function iso(value, fallback) {
  const d = value ? new Date(value) : null;
  if (d && Number.isFinite(d.getTime())) return d.toISOString();
  return fallback ? iso(fallback) : new Date().toISOString();
}

function getSyncConfig(env = process.env) {
  const { configured, baseUrl } = getRepzoConfig(env);
  const on = String(env.REPZO_SYNC || "").trim().toLowerCase() === "on";
  const raw = String(env.REPZO_SYNC_FROM || "").trim();
  let from = null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    // The start of that day in Qatar.
    const ms = Date.parse(`${raw}T00:00:00.000Z`) - QATAR_UTC_OFFSET_MS;
    if (Number.isFinite(ms)) from = new Date(ms);
  }
  const country = String(env.REPZO_COUNTRY || "QA").trim().toUpperCase() || "QA";
  const missing = [];
  if (!on) missing.push("REPZO_SYNC is not on");
  if (!configured) missing.push("REPZO_API_KEY is missing");
  if (!from) missing.push("REPZO_SYNC_FROM (the first day to send, YYYY-MM-DD) is missing");
  return { on, configured, from, fromDay: from ? raw : "", country, baseUrl, ready: on && configured && Boolean(from), missing };
}

/** Rows from before markets existed have no countryCode and are Qatar's. */
function countryMatch(country) {
  return country === "QA" ? { $in: ["QA", null] } : country;
}

// ---------------------------------------------------------------------------
// What Repzo already has: looked up once, remembered for this process.
// ---------------------------------------------------------------------------

let cache = freshCache();
function freshCache() {
  return { fields: false, products: new Map(), methods: null, methodsAt: 0, walkIn: "" };
}
function resetRepzoSyncCache() {
  cache = freshCache();
}

async function ensureFields() {
  if (cache.fields) return;
  for (const entity of ["invoice", "contact"]) {
    const found = await repzo.getProperty(entity, REF_FIELD);
    if (found) continue;
    try {
      await repzo.createProperty(entity, {
        key: REF_FIELD,
        type: "text",
        label: "Sanad reference",
        searchable: true,
        validation: { unique: true },
      });
    } catch (err) {
      if (err instanceof RepzoError && err.status === 409) continue;
      if (err instanceof RepzoError && !err.temporary) {
        throw new SyncProblem(
          `Repzo has no "Sanad reference" field on its ${entity}s and would not let us add it (${err.message}). ` +
            `Add a unique text field with the key ${REF_FIELD} there, or let the key manage custom fields.`
        );
      }
      throw err;
    }
  }
  cache.fields = true;
}

async function productId(name, currency) {
  const key = name.toLowerCase();
  if (cache.products.has(key)) return cache.products.get(key);
  let product = await repzo.findProductByName(name);
  if (!product) {
    product = await repzo.createProduct(
      { name, type: "service", trackInventory: false, unitPrice: 0, currencyCode: currency || "QAR" },
      `product-${key.replace(/[^a-z0-9]+/g, "-")}`
    );
  }
  cache.products.set(key, product.id);
  return product.id;
}

async function paymentMethods() {
  if (cache.methods && Date.now() - cache.methodsAt < 5 * 60 * 1000) return cache.methods;
  const list = (await repzo.listPaymentMethods()).filter((m) => m.isActive !== false && !m.deletedAt);
  cache.methods = list;
  cache.methodsAt = Date.now();
  return list;
}

/** The first of `names` that Repzo has as a payment method. */
async function paymentMethodId(names) {
  const wanted = names.map((n) => n.trim().toLowerCase());
  const pick = (list) => {
    for (const name of wanted) {
      const hit = list.find((m) => String(m.name || "").trim().toLowerCase() === name);
      if (hit) return hit;
    }
    return null;
  };
  let hit = pick(await paymentMethods());
  if (!hit) {
    // It may have been added a minute ago.
    cache.methods = null;
    hit = pick(await paymentMethods());
  }
  if (!hit) {
    throw new SyncProblem(
      `Repzo has no payment method called "${names[0]}". Add it in Repzo and link it to its ledger account, then send it again.`
    );
  }
  return hit.id;
}

async function contactId(ref, makeBody, scope) {
  const found = await repzo.findContactByRef(REF_FIELD, ref);
  if (found) return found.id;
  const made = await repzo.createContact(
    { ...makeBody(), customProperties: { [REF_FIELD]: ref } },
    `${scope}-contact`
  );
  return made.id;
}

async function walkInContactId() {
  if (cache.walkIn) return cache.walkIn;
  cache.walkIn = await contactId(
    WALK_IN_REF,
    () => ({
      firstName: WALK_IN_NAME,
      description: "One customer for everyone who pays on the spot through the Sanad app. The job and the customer's name are in each invoice's notes.",
    }),
    "walk-in"
  );
  return cache.walkIn;
}

/**
 * Who the invoice is for. People who pay on the spot share one customer; a
 * business, and anyone who owes us (pay later, not paid), gets their own, so
 * what they owe can be followed in Repzo.
 */
async function contactForJob(job, item) {
  if (job.business_id) {
    return contactId(
      `business:${job.business_id}`,
      () => {
        const name = String(job.businessName || "").trim() || `Business ${tail(job.business_id)}`;
        return { firstName: name, company: name };
      },
      String(item._id)
    );
  }
  const owes = !PAID_STATUSES.includes(job.payment_status) || job.payment_method === "pay_later";
  if (owes) {
    const phone = String(job.clientMobileNumber || "").replace(/[^\d+]/g, "");
    const ref = job.customer_id ? `customer:${job.customer_id}` : phone ? `phone:${phone}` : "";
    if (ref) {
      return contactId(
        ref,
        () => ({
          firstName: String(job.clientName || "").trim() || "Customer",
          ...(phone ? { mobilePhone: phone } : {}),
        }),
        String(item._id)
      );
    }
  }
  return walkInContactId();
}

// ---------------------------------------------------------------------------
// A job's invoice
// ---------------------------------------------------------------------------

/**
 * The invoice a job makes, from the same pricing the portal audited.
 * Pure: no database, no network.
 *
 * Lines are at their full prices; what a package covered or discounted, and
 * what was waived, comes off as one fixed discount, so the total is exactly
 * what the customer was charged.
 *
 * @returns {{ lines: Array<{ kind: "service"|"part", name: string, quantity: number, unitPrice: number }>, discount: number, total: number, revenue: number, waived: number, remarks: string[] }}
 */
function buildJobInvoice(job, repairs) {
  const list = Array.isArray(repairs) ? repairs : [];
  const pricing = computeJobPricing(job, list);
  const live = round2(pricing.total);
  const revenue = job.finance_revenue == null ? live : round2(job.finance_revenue);
  if (Math.abs(live - revenue) > 0.005) {
    throw new SyncProblem(
      `The job's lines now add up to ${money(live)} but it was audited at ${money(revenue)}. Audit it again, then send it again.`
    );
  }

  const remarks = [];
  const cover = job.membership?.cover || "none";
  const included = cover === "included" || job.membership?.included === true;
  const lines = [];
  const service = included
    ? 0
    : round2((Number(pricing.basePrice) || 0) + (Number(pricing.distanceFee) || 0) + (Number(pricing.timeFee) || 0));
  if (service > 0) {
    lines.push({ kind: "service", name: serviceName(job), quantity: 1, unitPrice: service });
  }
  if (included) remarks.push("The service itself was covered by the customer's package.");
  for (const repair of list) {
    const unitPrice = round2(repair.price);
    const quantity = Number(repair.quantity) || 1;
    if (unitPrice <= 0) continue;
    lines.push({ kind: "part", name: String(repair.name || "").trim() || PARTS_PRODUCT, quantity, unitPrice });
  }
  const gross = round2(lines.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0));
  const packageDiscount = round2(gross - revenue);
  if (packageDiscount < -0.005) {
    throw new SyncProblem(
      `The job's lines add up to ${money(gross)}, less than its audited revenue of ${money(revenue)}. Check the job, audit it again, then send it again.`
    );
  }
  if (packageDiscount > 0.005 && cover === "discounted") {
    remarks.push(`Package discount of ${Number(job.membership?.discountPercent) || 0}%: ${money(packageDiscount)}.`);
  }
  const waived =
    job.payment_method === "waived" ? round2(Math.max(revenue - (Number(job.paid_amount) || 0), 0)) : 0;
  if (waived > 0.005) remarks.push(`Waived: ${money(waived)}.`);
  const discount = round2(Math.max(packageDiscount, 0) + waived);
  const total = round2(gross - discount);
  return { lines, discount, total, revenue, waived, remarks };
}

function serviceName(job) {
  const label = String(jobTypeLabel(job.jobType) || "").replace(/\s*\(legacy\)\s*$/i, "").trim();
  return label || "Service";
}

function technicianName(tech) {
  if (!tech || typeof tech !== "object") return "";
  return `${tech.firstName || ""} ${tech.lastName || ""}`.trim();
}

/** Repzo's payment method for how this job was paid, and the reference to show. */
async function jobPaymentRoute(job) {
  const method = job.payment_method;
  const display = jobDisplayId(job);
  const ownRef = `${display} · ${tail(job._id)}`;
  if (method === "cash") {
    let tech = job.assignedTechnician;
    if (job.paid_by?.type === "technician" && job.paid_by.id && String(job.paid_by.id) !== String(tech?._id || tech || "")) {
      const Technician = require("../models/Technician");
      tech = (await Technician.findById(job.paid_by.id).select("firstName lastName").lean()) || tech;
    }
    const full = technicianName(tech);
    if (!full) {
      throw new SyncProblem("This job was paid in cash but has no technician, so the cash account is unknown. Record its payment in Repzo by hand, then mark it handled.");
    }
    const first = String(tech.firstName || "").trim();
    const names = [`${CASH_PREFIX}${full}`];
    if (first && first !== full) names.push(`${CASH_PREFIX}${first}`);
    return { methodId: await paymentMethodId(names), reference: ownRef };
  }
  if (method === "fawran") {
    const typed = String(job.payment_reference || "").trim();
    return { methodId: await paymentMethodId([METHOD_FAWRAN]), reference: typed ? `${typed} · ${display}` : ownRef };
  }
  if (method === "card" || method === "wallet") {
    const skipcashId = String(job.skipcash?.transaction_id || job.skipcash?.payment_id || "").trim();
    if (skipcashId || job.paid_attempt_id) {
      return { methodId: await paymentMethodId([METHOD_LINK]), reference: skipcashId || ownRef };
    }
    return { methodId: await paymentMethodId([METHOD_CARD_MACHINE]), reference: ownRef };
  }
  return null;
}

async function loadJob(id) {
  return Job.findById(id)
    .select(
      "countryCode currency job_reference clientName clientMobileNumber customer_id jobType price distance_km dateTime " +
        "membership assignedTechnician payment_status payment_method paid_amount paid_at refunded_amount paid_attempt_id " +
        "payment_reference paid_by skipcash business_id businessName finance_status finance_revenue finance_audited_at completed_at"
    )
    .populate("assignedTechnician", "firstName lastName")
    .lean();
}

function expectTotal(invoice, total, what) {
  if (Math.abs(Number(invoice.total) - total) > 0.005) {
    throw new SyncProblem(
      `Repzo's invoice ${invoice.invoiceNumber} is ${money(invoice.total)} but ${what} is ${money(total)}. ` +
        "Repzo never changes a posted invoice: correct it there (void and reissue), then mark this one handled."
    );
  }
}

async function findOrCreateInvoice(item, ref, body) {
  let invoice = item.repzo?.invoice_id ? await repzo.getInvoice(item.repzo.invoice_id) : null;
  if (!invoice) invoice = await repzo.findInvoiceByRef(REF_FIELD, ref);
  if (!invoice) {
    invoice = await repzo.createInvoice(
      { ...body, status: "open", customProperties: { [REF_FIELD]: ref } },
      `${item._id}-invoice`
    );
  }
  item.repzo.invoice_id = invoice.id;
  item.repzo.invoice_number = invoice.invoiceNumber || "";
  if (invoice.status === "voided") {
    throw new SyncProblem(
      `Repzo's invoice ${invoice.invoiceNumber} was voided there. If it was reissued by hand, mark this one handled.`
    );
  }
  return invoice;
}

/** Records `amount` against the invoice unless it is already paid that far. */
async function payInvoice(item, invoice, { amount, methodId, date, reference, notes }, step = "payment") {
  const due = round2(invoice.amountDue);
  const paid = round2(invoice.amountPaid);
  if (paid >= amount - 0.005 || due <= 0.005) return;
  const body = {
    amount: round2(Math.min(amount - paid, due)),
    paymentDate: date,
    customPaymentMethodId: methodId,
    referenceNumber: String(reference || "").slice(0, 120),
  };
  if (notes) body.notes = notes;
  const payment = await repzo.addInvoicePayment(invoice.id, body, `${item._id}-${step}`);
  item.repzo.payment_id = payment?.id || item.repzo.payment_id;
}

async function sendJob(item) {
  const job = await loadJob(item.ref_id);
  if (!job) throw new SyncProblem("The job no longer exists.", { skip: true });
  if (job.finance_status !== "audited") {
    throw new SyncProblem("The job's audit was reopened. It is sent once it is audited again.", { wait: true });
  }
  const repairs = await RepairProcedure.find({ job_id: job._id }).select("name quantity price cost").lean();
  const built = buildJobInvoice(job, repairs);
  const display = jobDisplayId(job);
  item.label = display;
  item.customer_name = String(job.clientName || job.businessName || "").trim();
  item.amount = built.total;
  item.currency = job.currency || "QAR";
  item.doc_date = job.completed_at || job.finance_audited_at || null;
  item.job_id = job._id;
  if (built.total <= 0.005) {
    throw new SyncProblem(
      built.revenue <= 0.005 ? "Nothing was charged for this job, so there is no invoice." : "The whole bill was waived, so there is no invoice.",
      { skip: true }
    );
  }

  await ensureFields();
  const currency = job.currency || "QAR";
  const items = [];
  for (const line of built.lines) {
    items.push({
      productId: await productId(line.kind === "service" ? line.name : PARTS_PRODUCT, currency),
      productName: line.name,
      quantity: line.quantity,
      unitPrice: line.unitPrice,
    });
  }
  const when = iso(job.completed_at, job.finance_audited_at);
  const tech = technicianName(job.assignedTechnician);
  const notes = [
    `Sanad job ${display}`,
    serviceName(job),
    item.customer_name ? `Customer: ${item.customer_name}` : "",
    tech ? `Technician: ${tech}` : "",
    ...built.remarks,
  ]
    .filter(Boolean)
    .join(" · ");
  const body = {
    contactId: item.repzo.contact_id || (await contactForJob(job, item)),
    currency,
    issueDate: when,
    dueDate: when,
    notes,
    items,
  };
  item.repzo.contact_id = body.contactId;
  if (built.discount > 0.005) {
    body.cartDiscountType = "fixed";
    body.cartDiscountValue = built.discount;
  }
  const invoice = await findOrCreateInvoice(item, `job:${job._id}`, body);
  expectTotal(invoice, built.total, "the job");

  const paidAmount = round2(job.paid_amount);
  const isPaid = PAID_STATUSES.includes(job.payment_status) && paidAmount > 0.005;
  item.paid_recorded = isPaid ? paidAmount : 0;
  if (!isPaid) {
    item.payment_open = true;
    item.note = job.payment_method === "pay_later" ? "Pay later: the invoice is open in Repzo until the customer pays." : "Not paid yet: the invoice is open in Repzo.";
    return;
  }
  const route = await jobPaymentRoute(job);
  if (!route) {
    item.payment_open = true;
    item.note = `The invoice is in Repzo, but how it was paid ("${job.payment_method || "not set"}") has no account there: its payment is not recorded.`;
    return;
  }
  const amount = Math.min(paidAmount, built.total);
  await payInvoice(item, invoice, {
    amount,
    methodId: route.methodId,
    date: iso(job.paid_at, job.completed_at),
    reference: route.reference,
  });
  item.payment_open = paidAmount < built.total - 0.005;
  if (paidAmount > built.total + 0.005) {
    item.note = `The customer paid ${money(paidAmount)}, more than the bill of ${money(built.total)}: only the bill is in Repzo.`;
  } else if (item.payment_open) {
    item.note = `Paid ${money(paidAmount)} of ${money(built.total)}: the rest is open in Repzo.`;
  } else {
    item.note = "";
  }
}

// ---------------------------------------------------------------------------
// Card payments that are not a job's bill: packages and inspection fees
// ---------------------------------------------------------------------------

async function sendCardSale(item) {
  const attempt = await PaymentAttempt.findById(item.ref_id)
    .select("kind subscription_id fee_job_id amount currency status outcome paid_at createdAt provider_payment_id transaction_id")
    .lean();
  if (!attempt) throw new SyncProblem("The card payment no longer exists.", { skip: true });
  if (!CAPTURED.includes(attempt.status) || !KEPT_OUTCOMES.includes(attempt.outcome)) {
    throw new SyncProblem("This card payment was not kept (a duplicate or an unfinished payment), so there is no invoice.", { skip: true });
  }
  const amount = round2(attempt.amount);
  const currency = attempt.currency || "QAR";
  const isFee = item.kind === "inspection_fee";
  let lineName;
  let notes;
  if (isFee) {
    const job = attempt.fee_job_id
      ? await Job.findById(attempt.fee_job_id).select("job_reference clientName job_status finance_status").lean()
      : null;
    if (job && !jobBooksOpen(job, { feeOrItsRefund: true })) {
      throw new SyncProblem(WAIT_FOR_AUDIT, { wait: true });
    }
    lineName = FEE_PRODUCT;
    item.label = job ? `Inspection fee · ${jobDisplayId(job)}` : "Inspection fee";
    item.customer_name = String(job?.clientName || "").trim();
    item.job_id = job?._id || null;
    notes = [job ? `Sanad SOS inspection fee for job ${jobDisplayId(job)}` : "Sanad SOS inspection fee", item.customer_name ? `Customer: ${item.customer_name}` : ""];
  } else {
    const CustomerSubscription = require("../models/CustomerSubscription");
    const sub = attempt.subscription_id
      ? await CustomerSubscription.findById(attempt.subscription_id).select("planName").lean()
      : null;
    const plan = String(sub?.planName || "").trim();
    lineName = plan ? `Package: ${plan}` : PACKAGE_PRODUCT;
    item.label = lineName;
    notes = [plan ? `Sanad package "${plan}"` : "Sanad package"];
  }
  notes.push(`SkipCash payment ${attempt.provider_payment_id}`);
  item.amount = amount;
  item.currency = currency;
  item.doc_date = attempt.paid_at || attempt.createdAt;
  if (amount <= 0.005) throw new SyncProblem("Nothing was charged.", { skip: true });

  await ensureFields();
  const when = iso(attempt.paid_at, attempt.createdAt);
  const invoice = await findOrCreateInvoice(item, `${isFee ? "fee" : "package"}:${attempt._id}`, {
    contactId: item.repzo.contact_id || (await walkInContactId()),
    currency,
    issueDate: when,
    dueDate: when,
    notes: notes.filter(Boolean).join(" · "),
    items: [
      {
        productId: await productId(isFee ? FEE_PRODUCT : PACKAGE_PRODUCT, currency),
        productName: lineName,
        quantity: 1,
        unitPrice: amount,
      },
    ],
  });
  item.repzo.contact_id = invoice.contactId || item.repzo.contact_id;
  expectTotal(invoice, amount, "the card payment");
  await payInvoice(item, invoice, {
    amount,
    methodId: await paymentMethodId([METHOD_LINK]),
    date: when,
    reference: String(attempt.transaction_id || attempt.provider_payment_id || "").trim(),
  });
  item.payment_open = false;
  item.note = "";
}

// ---------------------------------------------------------------------------
// Refunds: a credit note against the invoice, and the money going back
// ---------------------------------------------------------------------------

/**
 * Which lines a credit note of `amount` takes back. Repzo returns quantities,
 * not amounts, so a part refund has to be an exact share of one line.
 * @returns {null | {}} | { items: Array<{ invoiceItemId: string, quantity: number }> }}
 */
function pickReturnLines(invoice, amount, hasEarlierReturns) {
  if (!hasEarlierReturns && Math.abs(Number(invoice.total) - amount) <= 0.005) return {};
  const lines = [...(invoice.items || [])].sort((a, b) => Number(b.lineTotal) - Number(a.lineTotal));
  for (const line of lines) {
    const lineTotal = Number(line.lineTotal);
    const quantity = Number(line.quantity);
    if (!(lineTotal > 0) || !(quantity > 0)) continue;
    const share = Math.round((amount / lineTotal) * quantity * 100) / 100;
    if (share <= 0 || share > quantity + 1e-9) continue;
    if (Math.abs((share * lineTotal) / quantity - amount) < 0.00005) {
      return { items: [{ invoiceItemId: line.id, quantity: share }] };
    }
  }
  return null;
}

async function parentOfRefund(refund) {
  if (refund.attempt_id) {
    const attempt = await PaymentAttempt.findById(refund.attempt_id).select("kind").lean();
    if (attempt && attempt.kind !== "job") {
      return {
        kind: attempt.kind === "inspection_fee" ? "inspection_fee" : "package",
        ref_id: refund.attempt_id,
      };
    }
  }
  if (refund.job_id) return { kind: "job", ref_id: refund.job_id };
  return null;
}

async function sendRefund(item) {
  const refund = await Refund.findById(item.ref_id).lean();
  if (!refund) throw new SyncProblem("The refund no longer exists.", { skip: true });
  if (refund.status !== "succeeded") {
    throw new SyncProblem("The refund has not gone through.", { wait: true });
  }
  const amount = round2(refund.amount);
  item.amount = amount;
  item.currency = refund.currency || "QAR";
  item.doc_date = refund.completed_at || refund.createdAt;
  item.job_id = refund.job_id || item.job_id || null;

  const parentKey = await parentOfRefund(refund);
  const parent = parentKey ? await RepzoSyncItem.findOne(parentKey).lean() : null;
  if (parent && parent.label) item.label = `Refund · ${parent.label}`;
  if (parent) item.customer_name = parent.customer_name || "";
  if (!parent || ["pending", "waiting", "failed"].includes(parent.status) || !parent.repzo?.invoice_id) {
    if (parent && parent.status === "skipped") {
      throw new SyncProblem("What this refund is for has no invoice in Repzo (it was skipped). Record the refund in Repzo by hand, then mark it handled.");
    }
    throw new SyncProblem(
      parent
        ? "Waiting for its invoice, which has not gone to Repzo yet."
        : parentKey && parentKey.kind === "job"
          ? "Waiting for the job to be audited and its invoice sent."
          : "Waiting for the invoice this refund is for.",
      { wait: true }
    );
  }

  const marker = `[refund:${refund._id}]`;
  const returns = await repzo.listReturns(parent.repzo.invoice_id);
  let note = returns.find((r) => String(r.returnReason || "").includes(marker)) || null;
  if (!note) {
    const invoice = await repzo.getInvoice(parent.repzo.invoice_id);
    const lines = pickReturnLines(invoice, amount, returns.length > 0);
    if (!lines) {
      throw new SyncProblem(
        `A refund of ${money(amount)} is not an even share of a line on invoice ${invoice.invoiceNumber}, and Repzo's credit notes take back quantities, not amounts. ` +
          "Make the credit note in Repzo by hand, then mark this one handled."
      );
    }
    const reason = `${marker} ${String(refund.reason || "Refund").trim()}`.slice(0, 500);
    note = await repzo.createReturn(invoice.id, { reason, ...lines }, `${item._id}-return`);
  }
  item.repzo.invoice_id = parent.repzo.invoice_id;
  item.repzo.invoice_number = parent.repzo.invoice_number || "";
  item.repzo.credit_note_id = note.id;
  item.repzo.credit_note_number = note.invoiceNumber || "";
  if (Math.abs(Number(note.total) - amount) > 0.005) {
    throw new SyncProblem(
      `Repzo's credit note ${note.invoiceNumber} is ${money(note.total)} but the refund was ${money(amount)}. Correct it in Repzo, then mark this one handled.`
    );
  }

  if (refund.method !== "provider") {
    item.payment_open = true;
    item.note = `Credit note ${note.invoiceNumber} is in Repzo. The money was given back by hand: record how in Repzo.`;
    return;
  }
  await payInvoice(
    item,
    note,
    {
      amount,
      methodId: await paymentMethodId([METHOD_LINK]),
      date: iso(refund.completed_at, refund.createdAt),
      reference: String(refund.provider_refund_id || "").trim() || `Refund ${tail(refund._id)}`,
    },
    "refund-payment"
  );
  item.payment_open = false;
  item.note = "";
}

// ---------------------------------------------------------------------------
// The queue
// ---------------------------------------------------------------------------

const WAIT_FOR_AUDIT = "Waiting for the job to be audited. Nothing of a job goes to Repzo before its audit.";

/**
 * Whether a job's money may be in Repzo yet: once finance has audited it.
 * A cancelled job can never be audited, so an inspection fee kept on it, and
 * that fee's refund, may go regardless.
 */
function jobBooksOpen(job, { feeOrItsRefund = false } = {}) {
  if (!job) return true;
  if (job.finance_status === "audited") return true;
  return feeOrItsRefund && job.job_status === "cancelled";
}

/**
 * Pipeline stages keeping only rows whose job (at `jobField`) may be in Repzo
 * yet, by the rule above. Run before notYetQueued, so rows still waiting for
 * an audit never take up a batch. `feeField` (a boolean field on the row)
 * says the row is an inspection fee or its refund.
 */
function onlyBooksOpen(jobField, feeField = null) {
  const cancelledOk = feeField
    ? [{ [feeField]: true, "book_job.job_status": "cancelled" }]
    : [];
  return [
    {
      $lookup: {
        from: Job.collection.name,
        let: { id: `$${jobField}` },
        pipeline: [
          { $match: { $expr: { $eq: ["$_id", "$$id"] } } },
          { $project: { finance_status: 1, job_status: 1 } },
        ],
        as: "book_job",
      },
    },
    {
      $match: {
        $or: [
          { [jobField]: null },
          { book_job: { $size: 0 } },
          { "book_job.finance_status": "audited" },
          ...cancelledOk,
        ],
      },
    },
  ];
}

function notYetQueued(kind) {
  return [
    {
      $lookup: {
        from: RepzoSyncItem.collection.name,
        let: { id: "$_id" },
        pipeline: [
          { $match: { $expr: { $and: [{ $eq: ["$kind", kind] }, { $eq: ["$ref_id", "$$id"] }] } } },
          { $project: { _id: 1 } },
        ],
        as: "queued",
      },
    },
    { $match: { queued: { $size: 0 } } },
    { $limit: ENQUEUE_BATCH },
  ];
}

async function queue(rows, now) {
  let made = 0;
  for (const row of rows) {
    try {
      const out = await RepzoSyncItem.updateOne(
        { kind: row.kind, ref_id: row.ref_id },
        { $setOnInsert: { ...row, status: "pending", next_attempt_at: now } },
        { upsert: true }
      );
      if (out.upsertedCount) made += 1;
    } catch (err) {
      if (!(err && err.code === 11000)) throw err;
    }
  }
  return made;
}

/** Makes a queue row for everything that belongs in Repzo and has none yet. */
async function enqueueNew(cfg, now) {
  const country = countryMatch(cfg.country);
  const jobs = await Job.aggregate([
    { $match: { finance_status: "audited", completed_at: { $gte: cfg.from }, countryCode: country } },
    ...notYetQueued("job"),
    { $project: { job_reference: 1, clientName: 1, businessName: 1, finance_revenue: 1, completed_at: 1, currency: 1 } },
  ]);
  let made = await queue(
    jobs.map((job) => ({
      kind: "job",
      ref_id: job._id,
      job_id: job._id,
      countryCode: cfg.country,
      label: jobDisplayId(job),
      customer_name: String(job.clientName || job.businessName || "").trim(),
      amount: job.finance_revenue == null ? null : round2(job.finance_revenue),
      currency: job.currency || "QAR",
      doc_date: job.completed_at,
    })),
    now
  );

  for (const [attemptKind, kind, label] of [
    ["membership", "package", "Package"],
    ["inspection_fee", "inspection_fee", "Inspection fee"],
  ]) {
    const attempts = await PaymentAttempt.aggregate([
      {
        $match: {
          kind: attemptKind,
          status: { $in: CAPTURED },
          outcome: { $in: KEPT_OUTCOMES },
          paid_at: { $gte: cfg.from },
          countryCode: country,
        },
      },
      ...(kind === "inspection_fee"
        ? [{ $addFields: { book_fee: true } }, ...onlyBooksOpen("fee_job_id", "book_fee")]
        : []),
      ...notYetQueued(kind),
      { $project: { amount: 1, currency: 1, paid_at: 1, fee_job_id: 1 } },
    ]);
    made += await queue(
      attempts.map((attempt) => ({
        kind,
        ref_id: attempt._id,
        job_id: attempt.fee_job_id || null,
        countryCode: cfg.country,
        label,
        amount: round2(attempt.amount),
        currency: attempt.currency || "QAR",
        doc_date: attempt.paid_at,
      })),
      now
    );
  }

  const refunds = await Refund.aggregate([
    { $match: { status: "succeeded", completed_at: { $gte: cfg.from }, countryCode: country } },
    // The job a refund belongs to: the fee's job for a refunded inspection
    // fee, else the refund's own job. It waits for that job's audit.
    {
      $lookup: {
        from: PaymentAttempt.collection.name,
        let: { id: "$attempt_id" },
        pipeline: [
          { $match: { $expr: { $eq: ["$_id", "$$id"] } } },
          { $project: { kind: 1, fee_job_id: 1 } },
        ],
        as: "book_attempt",
      },
    },
    {
      $addFields: {
        book_fee: { $eq: [{ $arrayElemAt: ["$book_attempt.kind", 0] }, "inspection_fee"] },
      },
    },
    {
      $addFields: {
        book_job_id: {
          $cond: ["$book_fee", { $arrayElemAt: ["$book_attempt.fee_job_id", 0] }, "$job_id"],
        },
      },
    },
    ...onlyBooksOpen("book_job_id", "book_fee"),
    ...notYetQueued("refund"),
    { $project: { job_id: 1, amount: 1, currency: 1, completed_at: 1 } },
  ]);
  made += await queue(
    refunds.map((refund) => ({
      kind: "refund",
      ref_id: refund._id,
      job_id: refund.job_id || null,
      countryCode: cfg.country,
      label: "Refund",
      amount: round2(refund.amount),
      currency: refund.currency || "QAR",
      doc_date: refund.completed_at,
    })),
    now
  );
  return made;
}

/** A job sent while unpaid is looked at again once it has been paid. */
async function requeuePaidJobs(now) {
  const open = await RepzoSyncItem.find({ kind: "job", status: "sent", payment_open: true })
    .select("ref_id")
    .limit(500)
    .lean();
  if (!open.length) return 0;
  const paid = await Job.find({
    _id: { $in: open.map((row) => row.ref_id) },
    payment_status: { $in: PAID_STATUSES },
    payment_method: { $in: ["cash", "fawran", "card", "wallet"] },
    paid_amount: { $gt: 0 },
  })
    .select("_id paid_amount")
    .lean();
  let count = 0;
  for (const job of paid) {
    // Paid in part and already recorded that far: nothing new to send.
    const item = await RepzoSyncItem.findOne({ kind: "job", ref_id: job._id });
    if (!item || item.status !== "sent") continue;
    if (Math.abs((Number(item.paid_recorded) || 0) - round2(job.paid_amount)) < 0.005) continue;
    item.status = "pending";
    item.next_attempt_at = now;
    await item.save();
    count += 1;
  }
  return count;
}

/** Marks sent jobs whose audited total has changed since: finance must look. */
async function flagChangedJobs(now) {
  const recent = await Job.find({
    finance_status: "audited",
    finance_audited_at: { $gte: new Date(now.getTime() - CHANGED_LOOKBACK_MS) },
  })
    .select("_id finance_revenue payment_method paid_amount")
    .limit(2000)
    .lean();
  if (!recent.length) return 0;
  const items = await RepzoSyncItem.find({
    kind: "job",
    status: "sent",
    ref_id: { $in: recent.map((job) => job._id) },
  });
  const byId = new Map(recent.map((job) => [String(job._id), job]));
  let flagged = 0;
  for (const item of items) {
    const job = byId.get(String(item.ref_id));
    if (!job || job.finance_revenue == null || item.amount == null) continue;
    const revenue = round2(job.finance_revenue);
    const waived = job.payment_method === "waived" ? round2(Math.max(revenue - (Number(job.paid_amount) || 0), 0)) : 0;
    const changed = Math.abs(round2(revenue - waived) - item.amount) > 0.005;
    if (changed === Boolean(item.changed_after_sent)) continue;
    item.changed_after_sent = changed;
    await item.save();
    if (changed) flagged += 1;
  }
  return flagged;
}

const SENDERS = {
  job: sendJob,
  refund: sendRefund,
  package: sendCardSale,
  inspection_fee: sendCardSale,
};

function backoffMs(attempts) {
  return Math.min(60, 2 ** Math.max(attempts - 1, 0)) * 60 * 1000;
}

/**
 * Sends one item and records how it went. Never throws for a fault with the
 * item; returns "sent" | "skipped" | "waiting" | "failed" | "retry" | "throttled".
 */
async function processItem(item, now = new Date()) {
  item.last_tried_at = now;
  if (!item.repzo) item.repzo = {};
  try {
    await SENDERS[item.kind](item);
    item.status = "sent";
    item.sent_at = item.sent_at || now;
    item.last_error = "";
    item.next_attempt_at = null;
    item.changed_after_sent = false;
    await item.save();
    return "sent";
  } catch (err) {
    let outcome;
    if (err instanceof SyncProblem && err.skip) {
      item.status = "skipped";
      item.note = err.message;
      item.last_error = "";
      item.next_attempt_at = null;
      outcome = "skipped";
    } else if (err instanceof SyncProblem && err.wait) {
      item.status = "waiting";
      item.last_error = err.message;
      item.next_attempt_at = new Date(now.getTime() + WAIT_MS);
      outcome = "waiting";
    } else if (err instanceof RepzoError && err.status === 429) {
      item.next_attempt_at = new Date(now.getTime() + (err.retryAfterMs || 60000));
      item.last_error = "Repzo asked us to slow down. It is tried again shortly.";
      outcome = "throttled";
    } else if (err instanceof RepzoError && err.temporary) {
      item.attempts += 1;
      item.last_error = err.message;
      if (item.attempts >= MAX_TEMPORARY_ATTEMPTS) {
        item.status = "failed";
        item.next_attempt_at = null;
        outcome = "failed";
      } else {
        item.status = "pending";
        item.next_attempt_at = new Date(now.getTime() + backoffMs(item.attempts));
        outcome = "retry";
      }
    } else {
      // Repzo refused it, or something is missing on either side. These are
      // put right by a person, so they are only looked at again a few times.
      item.attempts += 1;
      item.status = "failed";
      item.last_error = String(err instanceof RepzoError ? `Repzo refused it: ${err.message}` : err.message || err).slice(0, 600);
      item.next_attempt_at = item.attempts < MAX_FAULT_ATTEMPTS ? new Date(now.getTime() + FAULT_RETRY_MS) : null;
      outcome = "failed";
      if (!(err instanceof SyncProblem) && !(err instanceof RepzoError)) {
        console.error(`[repzo-sync] ${item.kind} ${item.ref_id} failed:`, err);
      }
    }
    await item.save();
    return outcome;
  }
}

/**
 * One pass: queue what is new, then send what is due. Safe to call from
 * several instances and from a request: only the lease holder works.
 */
let sweeping = false;
async function runRepzoSweep(options = {}) {
  const cfg = getSyncConfig();
  if (!cfg.ready) return { ran: false, reason: cfg.missing.join("; ") };
  // The lease is held per process, so two passes in one process would both
  // get it: only one runs at a time here.
  if (sweeping) return { ran: false, reason: "already sending" };
  sweeping = true;
  try {
    return await sweepOnce(cfg, options);
  } finally {
    sweeping = false;
  }
}

/** @param {{ now?: Date, limit?: number, only?: string }} options  only: send just this item */
async function sweepOnce(cfg, { now = new Date(), limit = SEND_BATCH, only = null } = {}) {
  const { runUnscoped } = require("../utils/countryContext");
  return runUnscoped(async () => {
    const lease = await acquireLease(LEASE_NAME, LEASE_TTL_MS);
    if (!lease) return { ran: false, reason: "another instance is sending" };
    const result = { ran: true, queued: 0, requeued: 0, flagged: 0, sent: 0, skipped: 0, waiting: 0, failed: 0, retry: 0, throttled: 0 };
    try {
      if (!only) {
        result.queued = await enqueueNew(cfg, now);
        result.requeued = await requeuePaidJobs(now);
        result.flagged = await flagChangedJobs(now);
      }
      const due = await RepzoSyncItem.find(
        only
          ? { _id: only, status: { $in: ["pending", "waiting", "failed"] } }
          : { status: { $in: ["pending", "waiting", "failed"] }, next_attempt_at: { $lte: now } }
      )
        .sort({ next_attempt_at: 1 })
        .limit(limit);
      // A refund needs its invoice: everything else goes first.
      due.sort((a, b) => Number(a.kind === "refund") - Number(b.kind === "refund"));
      const startCalls = repzoCallCount();
      for (const item of due) {
        if (repzoCallCount() - startCalls >= CALLS_PER_SWEEP) break;
        const outcome = await processItem(item, now);
        result[outcome] += 1;
        if (outcome === "throttled") break;
        await lease.renew();
      }
      return result;
    } finally {
      await lease.release();
    }
  });
}

function startRepzoSync(intervalMs = SWEEP_EVERY_MS) {
  const cfg = getSyncConfig();
  if (!cfg.ready) {
    if (cfg.on) console.warn(`[repzo-sync] on, but not sending: ${cfg.missing.join("; ")}`);
    return null;
  }
  let busy = false;
  const tick = () => {
    if (busy) return;
    busy = true;
    runRepzoSweep()
      .then((out) => {
        if (out.ran && (out.queued || out.sent || out.failed || out.skipped)) {
          console.log(`[repzo-sync] queued ${out.queued}, sent ${out.sent}, skipped ${out.skipped}, failed ${out.failed}`);
        }
      })
      .catch((err) => console.error("[repzo-sync] sweep failed:", err.message))
      .finally(() => {
        busy = false;
      });
  };
  const handle = setInterval(tick, intervalMs);
  if (typeof handle.unref === "function") handle.unref();
  console.log(`[repzo-sync] sending ${cfg.country} sales from ${cfg.fromDay} to Repzo`);
  return handle;
}

function stopRepzoSync(handle) {
  if (handle) clearInterval(handle);
}

/**
 * What the portal's set-up panel shows: can we reach Repzo, and does it have
 * what the sync relies on. Reads only.
 */
async function checkRepzoSetup() {
  const cfg = getSyncConfig();
  const out = { on: cfg.on, configured: cfg.configured, from: cfg.fromDay, country: cfg.country, missing: cfg.missing, reachable: false, error: "", payment_methods: [], needed_methods: [METHOD_FAWRAN, METHOD_LINK, METHOD_CARD_MACHINE], missing_methods: [], cash_methods: [], fields: { invoice: false, contact: false } };
  if (!cfg.configured) return out;
  try {
    cache.methods = null;
    const methods = await paymentMethods();
    out.reachable = true;
    out.payment_methods = methods.map((m) => m.name);
    const have = new Set(methods.map((m) => String(m.name || "").trim().toLowerCase()));
    out.missing_methods = out.needed_methods.filter((name) => !have.has(name.toLowerCase()));
    out.cash_methods = out.payment_methods.filter((name) => String(name).toLowerCase().startsWith(CASH_PREFIX.toLowerCase()));
    out.fields.invoice = Boolean(await repzo.getProperty("invoice", REF_FIELD));
    out.fields.contact = Boolean(await repzo.getProperty("contact", REF_FIELD));
  } catch (err) {
    out.error = err.message || "Repzo could not be reached";
  }
  return out;
}

module.exports = {
  getSyncConfig,
  buildJobInvoice,
  pickReturnLines,
  processItem,
  runRepzoSweep,
  startRepzoSync,
  stopRepzoSync,
  checkRepzoSetup,
  resetRepzoSyncCache,
  SyncProblem,
  REF_FIELD,
  SWEEP_EVERY_MS,
};
