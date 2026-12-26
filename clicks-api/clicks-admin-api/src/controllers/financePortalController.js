const { comparePassword } = require("../utils/authUtils");
const financeSession = require("../services/financeSession");
const FinanceUser = require("../models/FinanceUser");
const staffAccess = require("../../../clicks-shared/services/staffAccess");
const Job = require("../models/Job");
const Technician = require("../models/Technician");
const {
  RepairProcedure,
  FinanceAuditLog,
  Vendor,
  VendorPurchase,
  Source,
} = require("../../../clicks-shared/models");
const TechnicianSettlement = require("../../../clicks-shared/models/TechnicianSettlement");
const { computeFinancePreview } = require("../../../clicks-shared/utils/financeJobPreview");
const {
  parsePurchaseRows,
  syncJobPurchases,
  listActivePurchasesForJob,
  decoratePurchases,
  summarisePurchaseTotals,
} = require("./financePurchaseController");
const { cachedCount } = require("../../../clicks-shared/utils/cachedCount");
const { escapeRegex } = require("../../../clicks-shared/utils/escapeRegex");
const { str, num, objectId } = require("../../../clicks-shared/utils/coerce");
const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");
const MoneyRequest = require("../../../clicks-shared/models/MoneyRequest");
const {
  JOB_REFERENCE_MAX,
  cleanJobReference,
  findJobReferenceRepeat,
} = require("../../../clicks-shared/services/jobReference");
const {
  parseFinanceIssueInput,
  openIssueAttentionTypes,
} = require("../../../clicks-shared/constants/financeJobIssues");

const AUDITED_LOCK_MESSAGE = "Job is audited and locked. Reopen it first.";
const PAYMENT_METHODS = ["card", "wallet", "cash", "fawran", "pay_later"];
const REFUNDED_STATUSES = ["partially_refunded", "refunded"];
const REAUDIT_REASON_MIN = 10;
const REAUDIT_REASON_MAX = 1000;
const CSV_MAX_ROWS = 10000;
// Upper bound on ?page=. skip((page - 1) * limit) is a linear walk, so an
// unbounded page number is a cheap way for one request to pin the database.
const MAX_PAGE = 100000;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
/** Qatar is UTC+3 all year — there is no DST, so the offset is a constant. */
const QATAR_UTC_OFFSET = "+03:00";
const QATAR_UTC_OFFSET_MS = 3 * 60 * 60 * 1000;

async function appendFinanceAuditLog({
  jobId,
  action,
  revenue,
  costTotal,
  netProfit,
  financeUserId,
  notes,
  reason,
  price_before,
  price_after,
  job_price_before,
  job_price_after,
  repair_price_changes,
  payment_method_before,
  payment_method_after,
  issue_type,
  issue_note,
  issue_id,
}) {
  await FinanceAuditLog.create({
    job_id: jobId,
    action,
    finance_revenue: revenue ?? null,
    finance_cost_total: costTotal ?? null,
    finance_net_profit: netProfit ?? null,
    finance_user_id: financeUserId,
    notes: notes != null ? String(notes).slice(0, 2000) : undefined,
    reason: reason != null ? String(reason).slice(0, REAUDIT_REASON_MAX) : undefined,
    price_before: price_before ?? null,
    price_after: price_after ?? null,
    job_price_before: job_price_before ?? null,
    job_price_after: job_price_after ?? null,
    payment_method_before: payment_method_before ?? null,
    payment_method_after: payment_method_after ?? null,
    issue_type: issue_type ?? null,
    issue_note: issue_note != null ? String(issue_note).slice(0, 500) : null,
    issue_id: issue_id != null ? String(issue_id) : null,
    ...(Array.isArray(repair_price_changes) && repair_price_changes.length
      ? { repair_price_changes }
      : {}),
  });
}

/**
 * First instant of a Qatar-local calendar day.
 * Built from an explicit +03:00 offset rather than a local-midnight Date: on a
 * server running in UTC (or anything west of Doha) the latter lands on the
 * previous day once it is read back as a date.
 */
function qatarDayStart(value) {
  if (!ISO_DATE_RE.test(value)) return null;
  const at = new Date(`${value}T00:00:00.000${QATAR_UTC_OFFSET}`);
  if (Number.isNaN(at.getTime())) return null;
  // ISO_DATE_RE only checks the shape: "2026-02-31" parses and rolls over to
  // 2026-03-03, silently shifting the window by three days on both the jobs
  // list and the export. Only accept a date that reads back as the same day.
  return qatarDateString(at) === value ? at : null;
}

/** Last instant of a Qatar-local calendar day (inclusive `to` filter). */
function qatarDayEnd(value) {
  if (!ISO_DATE_RE.test(value)) return null;
  const at = new Date(`${value}T23:59:59.999${QATAR_UTC_OFFSET}`);
  if (Number.isNaN(at.getTime())) return null;
  return qatarDateString(at) === value ? at : null;
}

/** YYYY-MM-DD for an instant, read in Qatar local time. */
function qatarDateString(value) {
  const ms = (value instanceof Date ? value : new Date(value)).getTime();
  if (!Number.isFinite(ms)) return "";
  return new Date(ms + QATAR_UTC_OFFSET_MS).toISOString().slice(0, 10);
}

/** YYYY-MM-DD HH:mm for an instant, read in Qatar local time. */
function qatarDateTimeString(value) {
  if (value === null || value === undefined || value === "") return "";
  const ms = (value instanceof Date ? value : new Date(value)).getTime();
  if (!Number.isFinite(ms)) return "";
  return new Date(ms + QATAR_UTC_OFFSET_MS).toISOString().slice(0, 16).replace("T", " ");
}

/**
 * Display name for a job: the Job ID the technician typed in at completion,
 * falling back to a short id tail for jobs completed before the field existed.
 */
function jobDisplayId(job) {
  const reference = String(job?.job_reference || "").trim();
  if (reference) return reference;
  return `#${String(job?._id || "").slice(-6)}`;
}

function technicianDisplayName(job) {
  const tech = job?.assignedTechnician;
  if (tech && typeof tech === "object") {
    const name = `${tech.firstName || ""} ${tech.lastName || ""}`.trim();
    if (name) return name;
  }
  const legacy = String(job?.legacyTechnicianName || "").trim();
  if (legacy) return legacy;
  return "";
}

const normalizePhone = (raw) => {
  let phone = String(raw || "").trim().replace(/[\s-]/g, "");
  if (phone && !phone.startsWith("+") && /^\d+$/.test(phone)) {
    phone = `+${phone}`;
  }
  return phone;
};

/**
 * Validate + normalise the extra cost rows. Amounts are rejected rather than
 * coerced: `Number(x) || 0` silently turned "abc" and -50 into a cost of 0,
 * which then rode into the persisted revenue/cost/profit snapshot.
 * Returns { rows } or { error }.
 */
function parseExtraCostRows(rows) {
  if (!Array.isArray(rows)) return { rows: [] };
  const parsed = [];
  for (const row of rows) {
    const label = str(row?.label, { maxLength: 200 }).trim();
    const rawAmount = row?.amount;
    const amount =
      rawAmount === null || rawAmount === undefined || rawAmount === ""
        ? 0
        : Number(rawAmount);
    if (!Number.isFinite(amount) || amount < 0) {
      return { error: "Invalid extra cost amount" };
    }
    // An unusable id is stored as null rather than rejected — the row's money
    // still matters even when the vendor link is stale.
    const vendorId = row?.vendor_id ? objectId(row.vendor_id) : null;
    if (!label && !amount && !vendorId) continue;
    const receiptRef = str(row?.receipt_ref ?? row?.receiptRef, { maxLength: 120 }).trim();
    // `amount` is already after the discount; the discount is kept for display.
    const discount = Number(row?.discount);
    parsed.push({
      label,
      amount,
      vendor_id: vendorId,
      receipt_ref: receiptRef,
      discount: Number.isFinite(discount) && discount > 0 ? roundMoney(discount) : 0,
    });
  }
  return { rows: parsed };
}

/**
 * Drop vendor links that do not resolve to a real Vendor, so a cost row can
 * never persist a dangling reference. One query for the whole batch.
 */
async function resolveExtraCostVendors(rows) {
  const ids = [...new Set(rows.map((row) => row.vendor_id).filter(Boolean))];
  if (!ids.length) return rows;
  const found = await Vendor.find({ _id: { $in: ids } }).select("_id").lean();
  const known = new Set(found.map((vendor) => String(vendor._id)));
  return rows.map((row) => ({
    ...row,
    vendor_id: row.vendor_id && known.has(String(row.vendor_id)) ? row.vendor_id : null,
  }));
}

/** Attach { _id, name } for every linked vendor on a job's extra cost rows. */
async function decorateExtraCostsWithVendors(rows) {
  const list = Array.isArray(rows) ? rows : [];
  const plain = list.map((row) => ({
    _id: row._id,
    label: row.label ?? "",
    amount: Number(row.amount) || 0,
    vendor_id: row.vendor_id ?? null,
    receipt_ref: row.receipt_ref || "",
    discount: Number(row.discount) || 0,
    vendor: null,
  }));

  const ids = [...new Set(plain.map((row) => row.vendor_id).filter(Boolean).map(String))];
  if (!ids.length) return plain;

  const vendors = await Vendor.find({ _id: { $in: ids } }).select("name").lean();
  const byId = new Map(vendors.map((vendor) => [String(vendor._id), { _id: vendor._id, name: vendor.name }]));

  return plain.map((row) => ({
    ...row,
    vendor: row.vendor_id ? byId.get(String(row.vendor_id)) || null : null,
  }));
}

/** Distinct vendor names on a job: its "other cost" rows and its purchases. */
function vendorNamesForJob(job, namesById, purchaseVendorIds = []) {
  const seen = new Set();
  for (const row of job.finance_extra_costs || []) {
    const name = row.vendor_id ? namesById.get(String(row.vendor_id)) : null;
    if (name) seen.add(name);
  }
  for (const id of purchaseVendorIds || []) {
    const name = namesById.get(String(id));
    if (name) seen.add(name);
  }
  return [...seen].join("; ");
}

/**
 * Validate the submitted repair rows BEFORE anything is committed. A non-24-hex
 * id (or a non-numeric cost) raises a CastError from inside the write loop, and
 * the loop runs after the job's own finance fields have already been claimed —
 * so an unchecked row left the save half applied. Returns { rows } or { error }.
 */
const MAX_JOB_PRICE = () => Number(process.env.MAX_TECHNICIAN_JOB_PRICE || 100000);

function parseRepairCostRows(repairCosts) {
  if (!Array.isArray(repairCosts)) return { rows: [] };
  const rows = [];
  const maxPrice = MAX_JOB_PRICE();
  for (const row of repairCosts) {
    if (!row?.id) continue;
    const id = objectId(row.id);
    if (!id) return { error: "Invalid repair procedure id" };
    const cost = row.cost != null && row.cost !== "" ? Number(row.cost) : 0;
    if (!Number.isFinite(cost) || cost < 0) return { error: "Invalid repair cost" };
    const parsed = { id, cost };
    if (row.price != null && row.price !== "") {
      const price = Number(row.price);
      if (!Number.isFinite(price) || price < 0) return { error: "Invalid repair price" };
      if (price > maxPrice) return { error: `Repair price cannot exceed ${maxPrice} QAR` };
      parsed.price = roundMoney(price);
    }
    rows.push(parsed);
  }
  return { rows };
}

/**
 * Optional charged price on the job itself. Omitted means leave job.price
 * alone, so older clients that only send costs keep working. Present-and-0
 * is a real correction (the paper receipt showed nothing charged).
 */
function parseJobPriceField(body) {
  if (!body || !Object.prototype.hasOwnProperty.call(body, "price")) {
    return { present: false };
  }
  const raw = body.price;
  if (raw === null || raw === "") return { present: true, value: 0 };
  const price = Number(raw);
  if (!Number.isFinite(price) || price < 0) return { error: "Invalid price" };
  const maxPrice = MAX_JOB_PRICE();
  if (price > maxPrice) return { error: `Price cannot exceed ${maxPrice} QAR` };
  return { present: true, value: roundMoney(price) };
}

/** How the customer paid. Omitted means leave job.payment_method alone. */
function parsePaymentMethodField(body) {
  if (!body || !Object.prototype.hasOwnProperty.call(body, "payment_method")) {
    return { present: false };
  }
  const value = str(body.payment_method).trim();
  if (!PAYMENT_METHODS.includes(value)) {
    return { error: "Invalid payment method" };
  }
  return { present: true, value };
}

function paymentMethodLogFields(before, after) {
  const from = str(before).trim();
  const to = str(after).trim();
  if (!to || from === to) return {};
  return {
    payment_method_before: from || null,
    payment_method_after: to,
  };
}

/**
 * Apply a finance payment-method correction onto a $set document. Pay Later
 * means the customer has not paid, so a paid job is unmarked — receipts stay.
 */
function applyPaymentMethodToSet(set, parsed, job) {
  if (!parsed.present) return null;
  const status = job?.payment_status || "unpaid";
  if (parsed.value === "pay_later" && REFUNDED_STATUSES.includes(status)) {
    return { error: "A refunded job cannot be marked Pay Later" };
  }
  set.payment_method = parsed.value;
  if (parsed.value === "pay_later" && status === "paid") {
    set.payment_status = "unpaid";
  }
  return null;
}

async function applyRepairFinanceRows(jobId, rows) {
  for (const row of rows) {
    const $set = { cost: row.cost };
    if (row.price != null) $set.price = row.price;
    await RepairProcedure.findOneAndUpdate({ _id: row.id, job_id: jobId }, { $set });
  }
}

async function loadCompletedJob(id, { allowCancelled = false } = {}) {
  // A malformed id must read as "not found", not as a 500 CastError — the
  // "/jobs/:id" route also catches near-misses of "/jobs/export.csv".
  const _id = objectId(id);
  if (!_id) return null;
  const job = await Job.findById(_id)
    .populate("assignedTechnician", "firstName lastName phone")
    .populate("source", "mainSourceName")
    .populate("finance_audited_by", "name email")
    .populate("finance_last_reaudited_by", "name email")
    .populate("finance_open_issues.raised_by", "name email");
  if (!job) return null;
  if (job.job_status === "cancelled" && allowCancelled) return { job };
  if (job.job_status !== "completed") return { error: "Only completed jobs can be audited" };
  return { job };
}

/**
 * What the finance website needs to know about the market it is working in:
 * the request's country when there is one, else its user's home.
 */
async function marketOfFinanceUser(user, country = null) {
  const registry = require("../../../clicks-shared/services/countryRegistry");
  const found =
    country ||
    (await registry.getCountry(staffAccess.homeCodeOf("finance", user))) ||
    (await registry.getCountry(registry.DEFAULT_COUNTRY_CODE));
  return found ? registry.marketPayload(found) : null;
}

/** Every country this finance login keeps the books of, home first, with its role in each. */
function marketsOfFinanceUser(user) {
  return staffAccess.countriesPayload("finance", user);
}

async function login(req, res) {
  try {
    const { phone, email, password } = req.body;
    if (!password || (!phone && !email)) {
      return res.status(400).json({ message: "Phone or email and password required" });
    }

    let user;
    if (email) {
      user = await FinanceUser.findOne({ email: String(email).trim().toLowerCase() }).select("+password");
    } else {
      const normalized = normalizePhone(phone);
      const bare = normalized.startsWith("+") ? normalized.slice(1) : normalized;
      user = await FinanceUser.findOne({
        $or: [{ phone: normalized }, { phone: bare }, { phone: String(phone).trim() }],
      }).select("+password");
    }

    if (!user || !user.isActive) {
      return res.status(401).json({ message: "Invalid credentials" });
    }

    if (!comparePassword(password, user.password)) {
      return res.status(401).json({ message: "Invalid credentials" });
    }

    if (!process.env.JWT_SECRET) {
      return res.status(503).json({ message: "Auth not configured" });
    }

    const accessToken = financeSession.accessTokenFor(user);
    // Only the phone app asks to stay signed in; the website keeps its 8 hours.
    const keepSignedIn = req.body.keep_signed_in === true;

    // For head office's access list. Never holds up or fails a sign-in.
    FinanceUser.updateOne({ _id: user._id }, { $set: { lastLoginAt: new Date() } }, { timestamps: false }).catch(() => {});

    res.json({
      accessToken,
      ...(keepSignedIn ? { refreshToken: financeSession.refreshTokenFor(user) } : {}),
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        // The role in the home country: a sign-in starts there.
        role: staffAccess.roleIn("finance", user, staffAccess.homeCodeOf("finance", user)) || user.role,
      },
      // The market whose books this person keeps: its name and currency.
      market: await marketOfFinanceUser(user),
      // Every market they keep the books of (a picker shows when there are two or more).
      markets: await marketsOfFinanceUser(user),
    });
  } catch (err) {
    console.error("Finance login error:", err);
    captureHandledError(err, req);
    res.status(500).json({ message: "Login failed", error: err.message });
  }
}

// POST /api/finance/auth/refresh { refreshToken }: the phone app's next pair of tokens.
async function refresh(req, res) {
  try {
    const out = await financeSession.renew(req.body?.refreshToken);
    if (out.status) return res.status(out.status).json({ code: out.code, message: out.message });
    res.json(out);
  } catch (err) {
    captureHandledError(err, req);
    res.status(503).json({ message: "Sign-in is not available right now, try again" });
  }
}

async function me(req, res) {
  try {
    const user = req.financeUser;
    res.json({
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        // The role in the country this request works in.
        role: req.financeRole || user.role,
      },
      // The market whose books this request keeps (X-Country, else home): its name and currency.
      market: await marketOfFinanceUser(user, req.country),
      // Every market this person keeps the books of, home first, with the role in each.
      markets: await marketsOfFinanceUser(user),
    });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to load profile", error: err.message });
  }
}

async function dashboard(req, res) {
  try {
    const baseQuery = { job_status: "completed" };
    const pendingQuery = {
      ...baseQuery,
      finance_status: { $ne: "audited" },
    };
    const [
      totalCompleted,
      pendingAudit,
      audited,
      profitAgg,
      pendingAuditList,
      recentlyAudited,
    ] = await Promise.all([
      cachedCount(Job, baseQuery, { ttlMs: 30000, key: "finance_total_completed" }),
      cachedCount(Job, pendingQuery, { ttlMs: 30000, key: "finance_pending_audit" }),
      cachedCount(Job, { ...baseQuery, finance_status: "audited" }, { ttlMs: 30000, key: "finance_audited" }),
      Job.aggregate([
        { $match: { ...baseQuery, finance_status: "audited" } },
        {
          $group: {
            _id: null,
            totalNetProfit: { $sum: { $ifNull: ["$finance_net_profit", 0] } },
            totalRevenue: { $sum: { $ifNull: ["$finance_revenue", 0] } },
            totalCost: { $sum: { $ifNull: ["$finance_cost_total", 0] } },
            refunded: { $sum: { $ifNull: ["$refunded_amount", 0] } },
            // The part of a waived job's price that nobody paid.
            waived: {
              $sum: {
                $cond: [
                  { $eq: ["$payment_method", "waived"] },
                  {
                    $max: [
                      {
                        $subtract: [
                          { $ifNull: ["$finance_revenue", 0] },
                          {
                            $add: [
                              { $ifNull: ["$refunded_amount", 0] },
                              { $ifNull: ["$paid_amount", 0] },
                            ],
                          },
                        ],
                      },
                      0,
                    ],
                  },
                  0,
                ],
              },
            },
          },
        },
      ]),
      Job.find(pendingQuery)
        .select(
          "clientName clientMobileNumber issue jobType completed_at createdAt businessName finance_status"
        )
        .sort({ completed_at: -1, createdAt: -1 })
        .limit(6)
        .lean(),
      Job.find({ ...baseQuery, finance_status: "audited" })
        .select(
          "clientName clientMobileNumber finance_net_profit finance_revenue finance_audited_at completed_at"
        )
        .sort({ finance_audited_at: -1 })
        .limit(5)
        .lean(),
    ]);

    const totals = profitAgg[0] || {
      totalNetProfit: 0,
      totalRevenue: 0,
      totalCost: 0,
    };

    const auditRate =
      totalCompleted > 0 ? Math.round((audited / totalCompleted) * 100) : 0;
    // Refunds and waived amounts come off revenue and profit, as everywhere else.
    const totalRefunded = roundMoney(totals.refunded);
    const totalWaived = roundMoney(totals.waived);
    const adjustments = totalRefunded + totalWaived;

    res.json({
      totalCompleted,
      pendingAudit,
      audited,
      auditRate,
      totalNetProfit: roundMoney(totals.totalNetProfit - adjustments),
      totalRevenue: roundMoney(totals.totalRevenue - adjustments),
      totalCost: totals.totalCost,
      totalRefunded,
      totalWaived,
      pendingAuditList,
      recentlyAudited,
    });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to load dashboard", error: err.message });
  }
}

/**
 * Filter shared by the jobs list and its CSV export, so the file an operator
 * downloads can never describe a different set of jobs than the one on screen.
 * Returns { query } or { error }.
 */
function buildJobsFilter(rawQuery) {
  const src = rawQuery || {};
  const query = { job_status: "completed" };

  const financeStatus = str(src.finance_status).trim();
  if (financeStatus === "pending" || financeStatus === "audited") {
    query.finance_status =
      financeStatus === "pending" ? { $ne: "audited" } : "audited";
  }

  // Re-audited is a subset of audited: the job has been through the re-audit
  // path at least once. Absent/0 counts must not match.
  if (str(src.reaudited).trim() === "true") {
    query.finance_status = "audited";
    query.finance_reaudit_count = { $gte: 1 };
  }

  const paymentMethod = str(src.payment_method).trim();
  if (PAYMENT_METHODS.includes(paymentMethod)) {
    query.payment_method = paymentMethod;
  }

  const vendorId = objectId(src.vendor_id);
  if (vendorId) {
    query["finance_extra_costs.vendor_id"] = vendorId;
  }

  const technicianId = objectId(src.technician_id);
  if (technicianId) {
    query.assignedTechnician = technicianId;
  }

  // Where the job came from (owner, 5 Dec 2026): the main source, and the
  // sub source as it was written on the job.
  const sourceId = objectId(src.source_id);
  if (sourceId) {
    query.source = sourceId;
  }
  const subSource = str(src.sub_source, { maxLength: 120 }).trim();
  if (subSource) {
    query.subSource = subSource;
  }

  // Two independent $or groups (search, date window) cannot both live on the
  // filter root — the second would overwrite the first — so they are ANDed.
  const andClauses = [];

  // Coerced so a repeated ?search= (array) cannot reach $regex, and escaped so
  // metacharacters are matched literally — a leading "+" from a Qatari number
  // used to be an invalid pattern (500), and "(a+)+" a backtracking scan.
  const search = str(src.search, { maxLength: 64 }).trim();
  if (search) {
    const rx = new RegExp(escapeRegex(search), "i");
    andClauses.push({
      $or: [
        { job_reference: rx },
        { clientName: rx },
        { clientMobileNumber: rx },
        { issue: rx },
        { location: rx },
        { businessName: rx },
      ],
    });
  }

  const range = {};
  const fromRaw = str(src.from).trim();
  if (fromRaw) {
    const from = qatarDayStart(fromRaw);
    if (!from) return { error: "Invalid from date" };
    range.$gte = from;
  }
  const toRaw = str(src.to).trim();
  if (toRaw) {
    const to = qatarDayEnd(toRaw);
    if (!to) return { error: "Invalid to date" };
    range.$lte = to;
  }
  if (range.$gte || range.$lte) {
    // completed_at is the finance-relevant instant; jobs that never got one
    // fall back to createdAt. `completed_at: null` matches an absent field too.
    andClauses.push({
      $or: [
        { completed_at: range },
        { completed_at: null, createdAt: range },
      ],
    });
  }

  if (andClauses.length === 1) {
    Object.assign(query, andClauses[0]);
  } else if (andClauses.length > 1) {
    query.$and = andClauses;
  }

  return { query };
}

// What the money and warning maths needs from a job, and nothing else.
const JOB_MONEY_FIELDS =
  "price distance_km membership legacy_id completed_at createdAt finance_status finance_revenue " +
  "finance_cost_total finance_net_profit finance_extra_costs payment_status payment_method " +
  "paid_amount refunded_amount payment_flags finance_open_issues";
const JOB_LIST_FIELDS =
  "job_reference clientName clientMobileNumber businessName assignedTechnician " +
  "legacyTechnicianName job_status finance_reaudit_count finance_audited_by finance_audited_at " +
  "finance_last_reaudited_by finance_last_reaudited_at source subSource";
// Summaries, the "needs attention" filter and previous/next look at the whole
// filtered set, so they share the export's ceiling.
const SCAN_MAX_ROWS = CSV_MAX_ROWS;
const MONEY_EPSILON = 0.005;

function sortTime(value) {
  if (value == null) return -Infinity;
  const time = new Date(value).getTime();
  return Number.isNaN(time) ? -Infinity : time;
}

/** Newest first, as the database sorted them: completed_at, then createdAt; no date last. */
function newestFirst(a, b) {
  return (
    sortTime(b.completed_at) - sortTime(a.completed_at) ||
    sortTime(b.createdAt) - sortTime(a.createdAt) ||
    String(b._id).localeCompare(String(a._id))
  );
}

/**
 * The jobs `query` matches, newest first, at most `limit` of them.
 *
 * Sorted here, not by the database. MongoDB sorts whole job records within
 * 32 MB and this cluster refuses to sort on disk; on 19 Dec 2026 the newest
 * 10,000 Qatar jobs passed 34 MB and every summary of the whole list failed.
 * Fetched without a sort, only the selected fields travel: a few hundred
 * bytes a job.
 */
async function newestJobs(query, fields, limit, populate = []) {
  let finder = Job.find(query).select(`${fields} completed_at createdAt`);
  for (const args of populate) finder = finder.populate(...args);
  const rows = await finder.lean();
  rows.sort(newestFirst);
  return rows.length > limit ? rows.slice(0, limit) : rows;
}
// Nothing is expected to be collected for these.
const NO_COLLECTION_METHODS = ["membership", "waived"];

function roundMoney(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function moneyChanged(a, b) {
  return Math.abs(roundMoney(a) - roundMoney(b)) > MONEY_EPSILON;
}

function repairPriceRows(repairs) {
  return (Array.isArray(repairs) ? repairs : []).map((row) => ({
    id: String(row._id || row.id || ""),
    name: String(row.name || row.description || "Repair").slice(0, 120),
    price: roundMoney(row.price),
  }));
}

async function snapshotChargedPrice(job) {
  const [repairs, purchases] = await Promise.all([
    RepairProcedure.find({ job_id: job._id }).lean(),
    listActivePurchasesForJob(job._id),
  ]);
  const preview = computeFinancePreview(
    job,
    repairs,
    job.finance_extra_costs || [],
    purchases
  );
  return {
    total: roundMoney(preview.revenue),
    jobPrice: roundMoney(job.price),
    repairs: repairPriceRows(repairs),
  };
}

function afterChargedPrice(jobLike, repairs, preview) {
  return {
    total: roundMoney(preview.revenue),
    jobPrice: roundMoney(jobLike?.price),
    repairs: repairPriceRows(repairs),
  };
}

function priceChangeLogFields(before, after) {
  if (!before || !after) return {};
  const repair_price_changes = [];
  const afterById = new Map(after.repairs.map((row) => [row.id, row]));
  for (const row of before.repairs) {
    const next = afterById.get(row.id);
    if (!next || !moneyChanged(row.price, next.price)) continue;
    repair_price_changes.push({
      id: row.id,
      name: row.name,
      from: row.price,
      to: next.price,
    });
  }
  const totalChanged = moneyChanged(before.total, after.total);
  const jobPriceChanged = moneyChanged(before.jobPrice, after.jobPrice);
  if (!totalChanged && !jobPriceChanged && !repair_price_changes.length) {
    return {};
  }
  return {
    price_before: before.total,
    price_after: after.total,
    job_price_before: before.jobPrice,
    job_price_after: after.jobPrice,
    repair_price_changes,
  };
}

// Refunds and waived amounts: one rule, shared with the technician app
// (Earnings shows the same audited gross profit).
const { revenueAdjustments } = require("../../../clicks-shared/utils/revenueAdjustments");

/**
 * Revenue, cost and net profit per job: the audited snapshot when there is
 * one, otherwise what the job's lines add up to right now, with refunds and
 * waived amounts taken off. `gross` is the price before those; `liveRevenue`
 * is always today's price, so one edited after the audit can be spotted.
 * @returns {Promise<Map<string, { audited: boolean, gross: number, refunded: number, waived: number, revenue: number, cost: number, net: number, liveRevenue: number }>>}
 */
async function moneyForJobs(jobs) {
  const ids = jobs.map((job) => job._id);
  const [repairTotals, purchaseTotals] = await Promise.all([
    summariseRepairTotals(ids),
    summarisePurchaseTotals(ids),
  ]);
  const out = new Map();
  for (const job of jobs) {
    const key = String(job._id);
    const repairs = repairTotals.get(key) || { price: 0, cost: 0 };
    const live = computeFinancePreview(
      job,
      [{ price: repairs.price, cost: repairs.cost, quantity: 1 }],
      job.finance_extra_costs || [],
      [{ total_cost: purchaseTotals.get(key) || 0, quantity: 1 }]
    );
    const audited = job.finance_status === "audited";
    const pick = (snapshot, liveValue) =>
      roundMoney(audited && snapshot != null ? snapshot : liveValue);
    const gross = pick(job.finance_revenue, live.revenue);
    const adjustments = revenueAdjustments(job, gross);
    out.set(key, {
      audited,
      gross,
      refunded: adjustments.refunded,
      waived: adjustments.waived,
      revenue: roundMoney(gross - adjustments.total),
      cost: pick(job.finance_cost_total, live.costTotal),
      net: roundMoney(pick(job.finance_net_profit, live.netProfit) - adjustments.total),
      liveRevenue: roundMoney(live.revenue),
    });
  }
  return out;
}

/**
 * Things an auditor should look at before trusting a job's numbers. Each is a
 * short code the portal turns into a sentence.
 */
function jobAttentionFlags(job, money) {
  const flags = [];
  const method = job.payment_method || "";
  const collects = !NO_COLLECTION_METHODS.includes(method);
  // Jobs imported from the old system never recorded how they were paid.
  const legacy = job.legacy_id != null;
  const status = job.payment_status || "unpaid";

  if (!legacy && collects && money.liveRevenue > 0) {
    if (!method) flags.push("no_payment_method");
    if (status === "unpaid") {
      flags.push(method === "pay_later" ? "pay_later" : "unpaid");
    }
  }
  if (
    job.payment_flags?.amount_mismatch ||
    (collects &&
      status === "paid" &&
      job.paid_amount != null &&
      Math.abs(Number(job.paid_amount) - money.liveRevenue) > MONEY_EPSILON)
  ) {
    flags.push("amount_mismatch");
  }
  if (job.payment_flags?.duplicate_capture) flags.push("duplicate_capture");
  if (Number(job.refunded_amount) > 0) flags.push("refunded");
  if (
    money.audited &&
    job.finance_revenue != null &&
    Math.abs(money.liveRevenue - Number(job.finance_revenue)) > MONEY_EPSILON
  ) {
    flags.push("price_changed");
  }
  for (const type of openIssueAttentionTypes(job)) {
    if (!flags.includes(type)) flags.push(type);
  }
  return flags;
}

/**
 * The jobs filter plus the one filter Mongo cannot answer by itself:
 * "needs attention" depends on each job's computed revenue, so the filtered
 * set is scanned (up to SCAN_MAX_ROWS) and narrowed to the flagged ids.
 */
async function resolveJobsQuery(rawQuery) {
  const built = buildJobsFilter(rawQuery);
  if (built.error) return built;
  const resolved = await widenVendorFilter(built.query);
  if (str(rawQuery?.attention).trim() !== "true") return { query: resolved };
  return { query: await narrowToAttention(resolved) };
}

const EXTRA_COST_VENDOR = "finance_extra_costs.vendor_id";

/**
 * A vendor can be on a job two ways: on one of its "other cost" rows, or on
 * a purchase recorded against it. The vendor filter has to find both.
 */
async function widenVendorFilter(query) {
  const vendorId = query[EXTRA_COST_VENDOR];
  if (!vendorId) return query;
  const purchaseJobIds = await VendorPurchase.distinct("job_id", {
    vendor_id: vendorId,
    is_void: false,
  });
  const { [EXTRA_COST_VENDOR]: _onExtraCosts, ...rest } = query;
  return {
    ...rest,
    $and: [
      ...(rest.$and || []),
      { $or: [{ [EXTRA_COST_VENDOR]: vendorId }, { _id: { $in: purchaseJobIds } }] },
    ],
  };
}

async function narrowToAttention(query) {
  const candidates = await newestJobs(query, JOB_MONEY_FIELDS, SCAN_MAX_ROWS);
  const money = await moneyForJobs(candidates);
  const flagged = candidates
    .filter((job) => jobAttentionFlags(job, money.get(String(job._id))).length > 0)
    .map((job) => job._id);
  return { ...query, $and: [...(query.$and || []), { _id: { $in: flagged } }] };
}

async function settlementsByJob(jobIds) {
  const map = new Map();
  if (!jobIds.length) return map;
  const settlements = await TechnicianSettlement.find({ job_ids: { $in: jobIds } })
    .select("number status job_ids")
    .lean();
  for (const settlement of settlements) {
    for (const jobId of settlement.job_ids || []) {
      map.set(String(jobId), {
        _id: settlement._id,
        number: settlement.number,
        status: settlement.status,
      });
    }
  }
  return map;
}

async function listJobs(req, res) {
  try {
    const built = await resolveJobsQuery(req.query);
    if (built.error) return res.status(400).json({ message: built.error });

    const page = Math.min(Math.max(num(req.query.page, { integer: true }) ?? 1, 1), MAX_PAGE);
    const limit = Math.min(Math.max(num(req.query.limit, { integer: true }) ?? 20, 1), 100);

    // Only what the list shows and the money maths needs: a whole job
    // document (history, coordinates, signatures…) is about 3 kB a row.
    const jobs = await Job.find(built.query)
      .select(`${JOB_MONEY_FIELDS} ${JOB_LIST_FIELDS}`)
      .populate("assignedTechnician", "firstName lastName")
      .populate("source", "mainSourceName")
      .populate("finance_audited_by", "name email")
      .populate("finance_last_reaudited_by", "name email")
      .sort({ completed_at: -1, createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean();

    const ids = jobs.map((job) => job._id);
    const [total, money, settlements] = await Promise.all([
      Job.countDocuments(built.query),
      moneyForJobs(jobs),
      settlementsByJob(ids),
    ]);

    // Each row carries its own money and warnings, so the list can be audited
    // without opening every job.
    const rows = jobs.map((job) => {
      const figures = money.get(String(job._id));
      return {
        ...job,
        finance_money: {
          revenue: figures.revenue,
          cost: figures.cost,
          net: figures.net,
          gross: figures.gross,
          refunded: figures.refunded,
          waived: figures.waived,
        },
        attention: jobAttentionFlags(job, figures),
        settlement: settlements.get(String(job._id)) || null,
      };
    });

    res.json({ jobs: rows, total, page, limit });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to fetch jobs", error: err.message });
  }
}

/** Totals for everything the current filters match, not just the page shown. */
async function jobsSummary(req, res) {
  try {
    const built = await resolveJobsQuery(req.query);
    if (built.error) return res.status(400).json({ message: built.error });

    const [count, jobs] = await Promise.all([
      Job.countDocuments(built.query),
      newestJobs(built.query, JOB_MONEY_FIELDS, SCAN_MAX_ROWS),
    ]);
    const money = await moneyForJobs(jobs);

    const totals = {
      revenue: 0,
      cost: 0,
      net: 0,
      refunded: 0,
      waived: 0,
      audited: 0,
      pending: 0,
      attention: 0,
    };
    const flagCounts = {};
    for (const job of jobs) {
      const figures = money.get(String(job._id));
      totals.refunded += figures.refunded;
      totals.waived += figures.waived;
      totals.revenue += figures.revenue;
      totals.cost += figures.cost;
      totals.net += figures.net;
      if (figures.audited) totals.audited += 1;
      else totals.pending += 1;
      const flags = jobAttentionFlags(job, figures);
      if (flags.length) totals.attention += 1;
      for (const flag of flags) flagCounts[flag] = (flagCounts[flag] || 0) + 1;
    }

    res.json({
      count,
      // More jobs matched than were added up.
      truncated: count > jobs.length,
      revenue: roundMoney(totals.revenue),
      cost: roundMoney(totals.cost),
      net: roundMoney(totals.net),
      // Already taken off revenue and net above; shown so the reader knows why.
      refunded: roundMoney(totals.refunded),
      waived: roundMoney(totals.waived),
      audited: totals.audited,
      pending: totals.pending,
      attention: totals.attention,
      flags: flagCounts,
    });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to summarise jobs", error: err.message });
  }
}

/**
 * Where a job sits in the filtered list, so the auditor can step to the
 * previous or next job (or the next one still waiting for an audit) without
 * going back to the list.
 */
async function jobNeighbours(req, res) {
  try {
    const id = objectId(req.params.id);
    if (!id) return res.status(404).json({ message: "Job not found" });
    const built = await resolveJobsQuery(req.query);
    if (built.error) return res.status(400).json({ message: built.error });

    const rows = await newestJobs(built.query, "_id finance_status", SCAN_MAX_ROWS);
    const index = rows.findIndex((row) => String(row._id) === String(id));
    const isPending = (row) => row.finance_status !== "audited";
    // After this job, wrapping round to the top, so "audit and next" keeps
    // going until nothing in the list is left to audit.
    const after = index === -1 ? rows : [...rows.slice(index + 1), ...rows.slice(0, index)];
    const nextPending = after.find(isPending) || null;

    res.json({
      position: index === -1 ? null : index + 1,
      total: rows.length,
      previous_id: index > 0 ? rows[index - 1]._id : null,
      next_id: index !== -1 && index < rows.length - 1 ? rows[index + 1]._id : null,
      next_pending_id: nextPending ? nextPending._id : null,
      pending_left: rows.filter((row) => isPending(row) && String(row._id) !== String(id)).length,
    });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to find neighbouring jobs", error: err.message });
  }
}

const CSV_COLUMNS = [
  "Job ID",
  "Client Name",
  "Phone",
  "Technician",
  "Payment Method",
  "Status",
  "Completed At",
  "Revenue",
  "Cost Total",
  "Gross Profit",
  "Audited",
  "Re-audited Count",
  "Vendors",
  // Added at the end so the columns people already read keep their place.
  "Refunded",
  "Waived",
  "Gross Profit After Refunds",
  "Source",
  "Sub Source",
];

const CSV_JOB_FIELDS =
  "job_reference clientName clientMobileNumber legacyTechnicianName payment_method finance_status " +
  "finance_revenue finance_cost_total finance_net_profit finance_reaudit_count " +
  "finance_extra_costs completed_at createdAt price dateTime assignedTechnician " +
  "distance_km membership refunded_amount paid_amount source subSource";

/** RFC 4180 quoting: wrap on comma/quote/newline, double any inner quote. */
function csvQuote(value) {
  const out = value === null || value === undefined ? "" : String(value);
  return /[",\r\n]/.test(out) ? `"${out.replace(/"/g, '""')}"` : out;
}

/**
 * One CSV field of user-controlled text, RFC 4180 quoted, plus the spreadsheet
 * formula guard: a value opening with = + - @ is prefixed with an apostrophe so
 * Excel and Sheets read it as text instead of executing it.
 */
function csvCell(value) {
  let out = value === null || value === undefined ? "" : String(value);
  if (/^[=+\-@]/.test(out)) out = `'${out}`;
  return csvQuote(out);
}

/**
 * One server-computed numeric field. The formula guard is deliberately NOT
 * applied here: these values are Numbers this process computed and can never
 * carry a submitted formula, while apostrophe-prefixing them would import a
 * negative net profit as text — the column would then refuse to SUM.
 */
function csvNumberCell(value) {
  return csvQuote(value);
}

function csvRow(cells) {
  return cells.map(csvCell).join(",");
}

function csvMoney(value) {
  return Number.isFinite(value) ? value.toFixed(2) : "";
}

/**
 * Repair price/cost totals per job in a single aggregation. Exporting up to
 * 10k jobs cannot afford one repair query each, and the sums here reproduce
 * computeJobPricing exactly — including its `quantity || 1` fallback.
 */
async function summariseRepairTotals(jobIds) {
  const totals = new Map();
  if (!jobIds.length) return totals;

  const quantity = {
    $let: {
      vars: { q: { $ifNull: ["$quantity", 1] } },
      in: { $cond: [{ $eq: ["$$q", 0] }, 1, "$$q"] },
    },
  };

  const rows = await RepairProcedure.aggregate([
    { $match: { job_id: { $in: jobIds } } },
    {
      $group: {
        _id: "$job_id",
        price: { $sum: { $multiply: [{ $ifNull: ["$price", 0] }, quantity] } },
        cost: { $sum: { $multiply: [{ $ifNull: ["$cost", 0] }, quantity] } },
      },
    },
  ]);

  for (const row of rows) {
    totals.set(String(row._id), { price: row.price || 0, cost: row.cost || 0 });
  }
  return totals;
}

async function exportJobsCsv(req, res) {
  try {
    // Same resolution as the list, so the file holds exactly what is on screen.
    const built = await resolveJobsQuery(req.query);
    if (built.error) return res.status(400).json({ message: built.error });

    // page/limit are deliberately ignored — an export covers the whole filter.
    const jobs = await newestJobs(built.query, CSV_JOB_FIELDS, CSV_MAX_ROWS, [
      ["assignedTechnician", "firstName lastName"],
      ["source", "mainSourceName"],
    ]);

    const jobIds = jobs.map((job) => job._id);
    // Vendors a job bought from, whether on a purchase or an "other cost" row.
    const purchaseVendorRows = jobIds.length
      ? await VendorPurchase.aggregate([
          { $match: { job_id: { $in: jobIds }, is_void: false } },
          { $group: { _id: "$job_id", vendors: { $addToSet: "$vendor_id" } } },
        ])
      : [];
    const purchaseVendorsByJob = new Map(
      purchaseVendorRows.map((row) => [String(row._id), row.vendors.filter(Boolean)])
    );

    const [repairTotals, vendors, purchaseTotals] = await Promise.all([
      summariseRepairTotals(jobIds),
      (async () => {
        const ids = new Set();
        for (const job of jobs) {
          for (const row of job.finance_extra_costs || []) {
            if (row.vendor_id) ids.add(String(row.vendor_id));
          }
          for (const id of purchaseVendorsByJob.get(String(job._id)) || []) ids.add(String(id));
        }
        if (!ids.size) return [];
        return Vendor.find({ _id: { $in: [...ids] } }).select("name").lean();
      })(),
      summarisePurchaseTotals(jobIds),
    ]);

    const vendorNamesById = new Map(vendors.map((vendor) => [String(vendor._id), vendor.name]));

    const lines = [csvRow(CSV_COLUMNS)];
    for (const job of jobs) {
      const repairs = repairTotals.get(String(job._id)) || { price: 0, cost: 0 };
      // computeJobPricing only ever sums price*quantity and cost*quantity, so a
      // single pre-summed row is equivalent to replaying every repair document.
      const preview = computeFinancePreview(
        job,
        [{ price: repairs.price, cost: repairs.cost, quantity: 1 }],
        job.finance_extra_costs || [],
        [{ total_cost: purchaseTotals.get(String(job._id)) || 0, quantity: 1 }]
      );

      const audited = job.finance_status === "audited";
      const revenue = audited && job.finance_revenue != null ? job.finance_revenue : preview.revenue;
      const costTotal =
        audited && job.finance_cost_total != null ? job.finance_cost_total : preview.costTotal;
      const netProfit =
        audited && job.finance_net_profit != null ? job.finance_net_profit : preview.netProfit;
      const adjustments = revenueAdjustments(job, revenue);

      lines.push(
        [
          csvCell(jobDisplayId(job)),
          csvCell(job.clientName || ""),
          csvCell(job.clientMobileNumber || ""),
          csvCell(technicianDisplayName(job)),
          csvCell(job.payment_method || ""),
          csvCell(job.finance_status || "pending"),
          csvCell(qatarDateTimeString(job.completed_at || job.createdAt)),
          csvNumberCell(csvMoney(revenue)),
          csvNumberCell(csvMoney(costTotal)),
          csvNumberCell(csvMoney(netProfit)),
          csvCell(audited ? "Yes" : "No"),
          csvNumberCell(Number(job.finance_reaudit_count) || 0),
          csvCell(
            vendorNamesForJob(job, vendorNamesById, purchaseVendorsByJob.get(String(job._id)))
          ),
          csvNumberCell(csvMoney(adjustments.refunded)),
          csvNumberCell(csvMoney(adjustments.waived)),
          csvNumberCell(csvMoney(netProfit - adjustments.total)),
          csvCell(job.source?.mainSourceName || ""),
          csvCell(job.subSource || ""),
        ].join(",")
      );
    }

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="finance-jobs-${qatarDateString(new Date())}.csv"`
    );
    res.send(lines.join("\r\n"));
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to export jobs", error: err.message });
  }
}

async function listTechnicians(req, res) {
  try {
    const technicians = await Technician.find({ applicationStatus: "Approved" })
      .select("firstName lastName")
      .sort({ firstName: 1, lastName: 1 })
      .lean();
    res.json({ technicians });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to fetch technicians", error: err.message });
  }
}

/**
 * Sources and their sub sources, for the jobs list's filters. Inactive ones
 * are listed too: old jobs still carry them.
 */
async function listSources(req, res) {
  try {
    const sources = await Source.find({})
      .select("mainSourceName subSources isActive")
      .sort({ mainSourceName: 1 })
      .lean();
    res.json({
      sources: sources.map((source) => ({
        _id: source._id,
        name: source.mainSourceName,
        isActive: source.isActive !== false,
        subSources: [
          ...new Set((source.subSources || []).map((sub) => String(sub.name || "").trim()).filter(Boolean)),
        ],
      })),
    });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to fetch sources", error: err.message });
  }
}

async function getJob(req, res) {
  try {
    // Viewing is allowed for a cancelled job too (a refund on one links
    // here); saving and auditing still go through loadCompletedJob.
    const loaded = await loadCompletedJob(req.params.id, { allowCancelled: true });
    if (!loaded) return res.status(404).json({ message: "Job not found" });
    if (loaded.error) return res.status(400).json({ message: loaded.error });

    const { job } = loaded;
    const repairs = await RepairProcedure.find({ job_id: job._id })
      .sort({ created_at: 1 })
      .lean();

    const purchaseRows = await listActivePurchasesForJob(job._id);
    const purchases = await decoratePurchases(purchaseRows);

    const preview = computeFinancePreview(
      job,
      repairs,
      job.finance_extra_costs || [],
      purchaseRows
    );

    // job is returned whole (no .select()), so job_reference / clientName /
    // payment_method reach the portal untouched.
    const extraCosts = await decorateExtraCostsWithVendors(job.finance_extra_costs || []);

    const figures = {
      audited: job.finance_status === "audited",
      liveRevenue: roundMoney(preview.revenue),
    };
    const settlement = (await settlementsByJob([job._id])).get(String(job._id)) || null;
    const { feeSummaryForJob } = require("../../../clicks-shared/services/inspectionFeeReport");

    res.json({
      job,
      repairs,
      // The SOS inspection fee: paid by card apart from this bill, or a line
      // on it. Null when the job never had one.
      inspection_fee: await feeSummaryForJob(job),
      // Warnings and where the cash was settled, so the auditor does not have
      // to cross-check other pages.
      attention: jobAttentionFlags(job, figures),
      settlement,
      // Why the job cannot be audited yet: { code, message }, or null.
      papers_block:
        job.finance_status === "audited" ? null : await require("../../../clicks-shared/services/jobPapers").auditBlock(job),
      finance: {
        status: job.finance_status || "pending",
        revenue: preview.revenue,
        costTotal: preview.costTotal,
        netProfit: preview.netProfit,
        // Refunds and waived amounts to take off the revenue and the profit.
        adjustments: revenueAdjustments(job, preview.revenue),
        extraCosts,
        purchases,
        purchaseTotal: preview.purchaseTotal,
        notes: job.finance_notes || "",
        auditedAt: job.finance_audited_at,
        auditedBy: job.finance_audited_by || null,
        reauditCount: Number(job.finance_reaudit_count) || 0,
        lastReauditReason: job.finance_last_reaudit_reason || "",
        lastReauditedAt: job.finance_last_reaudited_at || null,
        lastReauditedBy: job.finance_last_reaudited_by || null,
        snapshots:
          job.finance_status === "audited"
            ? {
                revenue: job.finance_revenue,
                costTotal: job.finance_cost_total,
                netProfit: job.finance_net_profit,
              }
            : null,
      },
    });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to fetch job", error: err.message });
  }
}

async function updateFinance(req, res) {
  try {
    const loaded = await loadCompletedJob(req.params.id);
    if (!loaded) return res.status(404).json({ message: "Job not found" });
    if (loaded.error) return res.status(400).json({ message: loaded.error });

    const { job } = loaded;
    const { repairCosts, extraCosts, purchases, notes } = req.body;

    // Checked up front: the claim below commits finance_extra_costs/finance_notes,
    // so a row that only blows up once the write loop reaches it would leave the
    // notes and extra costs persisted against unwritten repair costs.
    const parsedPrice = parseJobPriceField(req.body);
    if (parsedPrice.error) {
      return res.status(400).json({ message: parsedPrice.error });
    }

    const parsedMethod = parsePaymentMethodField(req.body);
    if (parsedMethod.error) {
      return res.status(400).json({ message: parsedMethod.error });
    }

    const parsedRepairs = parseRepairCostRows(repairCosts);
    if (parsedRepairs.error) {
      return res.status(400).json({ message: parsedRepairs.error });
    }

    const parsedExtras = parseExtraCostRows(extraCosts);
    if (parsedExtras.error) {
      return res.status(400).json({ message: parsedExtras.error });
    }

    const parsedPurchases = parsePurchaseRows(purchases);
    if (parsedPurchases.error) {
      return res.status(400).json({ message: parsedPurchases.error });
    }

    const priceBefore = await snapshotChargedPrice(job);

    // The status on the document read above is advisory only — an audit can
    // commit between that read and this write. Claim the job atomically while
    // it is still unaudited instead. finance_status is re-asserted so the
    // update document is never empty (its enum is pending|audited).
    const financeSet = { finance_status: "pending" };
    if (parsedPrice.present) financeSet.price = parsedPrice.value;
    const methodError = applyPaymentMethodToSet(financeSet, parsedMethod, job);
    if (methodError) {
      return res.status(400).json({ message: methodError.error });
    }
    if (extraCosts != null) {
      financeSet.finance_extra_costs = await resolveExtraCostVendors(parsedExtras.rows);
    }
    if (notes != null) {
      financeSet.finance_notes = String(notes).slice(0, 2000);
    }

    const claimed = await Job.findOneAndUpdate(
      { _id: job._id, job_status: "completed", finance_status: { $ne: "audited" } },
      { $set: financeSet },
      { new: true }
    );
    if (!claimed) {
      return res.status(409).json({ message: AUDITED_LOCK_MESSAGE });
    }

    await applyRepairFinanceRows(claimed._id, parsedRepairs.rows);

    if (purchases != null) {
      try {
        await syncJobPurchases(claimed._id, parsedPurchases.rows, req.financeUser._id);
      } catch (syncErr) {
        return res.status(400).json({ message: syncErr.message || "Invalid purchase rows" });
      }
    }

    const repairs = await RepairProcedure.find({ job_id: claimed._id }).sort({ created_at: 1 });
    const purchaseRows = await listActivePurchasesForJob(claimed._id);
    const preview = computeFinancePreview(claimed, repairs, claimed.finance_extra_costs, purchaseRows);

    // An audit can still land while the repair rows above are being written.
    // If it did, refresh the persisted snapshot so it still equals the rows it
    // claims to cover, then report the conflict rather than leaving the audited
    // revenue/cost/profit silently out of sync with its repair costs.
    const current = await Job.findOne({ _id: claimed._id })
      .select("finance_status finance_extra_costs")
      .lean();
    if (current && current.finance_status === "audited") {
      // Recomputed from the extra costs the concurrent audit actually persisted:
      // claimed.finance_extra_costs is this request's own pre-audit copy, so a
      // snapshot derived from it could still disagree with the job it describes.
      const reconciledPurchases = await listActivePurchasesForJob(claimed._id);
      const reconciled = computeFinancePreview(
        claimed,
        repairs,
        current.finance_extra_costs || [],
        reconciledPurchases
      );
      await Job.updateOne(
        { _id: claimed._id, finance_status: "audited" },
        {
          $set: {
            finance_revenue: reconciled.revenue,
            finance_cost_total: reconciled.costTotal,
            finance_net_profit: reconciled.netProfit,
          },
        }
      );
      await appendFinanceAuditLog({
        jobId: claimed._id,
        action: "update",
        revenue: reconciled.revenue,
        costTotal: reconciled.costTotal,
        netProfit: reconciled.netProfit,
        financeUserId: req.financeUser._id,
        notes: claimed.finance_notes,
        ...priceChangeLogFields(priceBefore, afterChargedPrice(claimed, repairs, reconciled)),
        ...paymentMethodLogFields(job.payment_method, claimed.payment_method),
      });
      return res.status(409).json({ message: AUDITED_LOCK_MESSAGE });
    }

    await appendFinanceAuditLog({
      jobId: claimed._id,
      action: "update",
      revenue: preview.revenue,
      costTotal: preview.costTotal,
      netProfit: preview.netProfit,
      financeUserId: req.financeUser._id,
      notes: claimed.finance_notes,
      ...priceChangeLogFields(priceBefore, afterChargedPrice(claimed, repairs, preview)),
      ...paymentMethodLogFields(job.payment_method, claimed.payment_method),
    });

    res.json({
      message: "Finance data saved",
      finance: {
        status: claimed.finance_status,
        revenue: preview.revenue,
        costTotal: preview.costTotal,
        netProfit: preview.netProfit,
        extraCosts: claimed.finance_extra_costs,
        notes: claimed.finance_notes,
      },
      repairs,
    });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to save finance data", error: err.message });
  }
}

async function auditJob(req, res) {
  try {
    const loaded = await loadCompletedJob(req.params.id);
    if (!loaded) return res.status(404).json({ message: "Job not found" });
    if (loaded.error) return res.status(400).json({ message: loaded.error });

    const { job } = loaded;
    // The papers come first, where technicians send them (docs/specs/job-papers.md).
    const blocked = await require("../../../clicks-shared/services/jobPapers").auditBlock(job);
    if (blocked) return res.status(409).json(blocked);
    const { repairCosts, extraCosts, purchases, notes } = req.body;

    // Same up-front check as updateFinance: the audit claim below commits
    // finance_extra_costs/finance_notes, and the rollback only restores
    // finance_status, so a row that fails mid-loop must never reach the loop.
    const parsedPrice = parseJobPriceField(req.body);
    if (parsedPrice.error) {
      return res.status(400).json({ message: parsedPrice.error });
    }

    const parsedMethod = parsePaymentMethodField(req.body);
    if (parsedMethod.error) {
      return res.status(400).json({ message: parsedMethod.error });
    }

    const parsedRepairs = parseRepairCostRows(repairCosts);
    if (parsedRepairs.error) {
      return res.status(400).json({ message: parsedRepairs.error });
    }

    const parsedExtras = parseExtraCostRows(extraCosts);
    if (parsedExtras.error) {
      return res.status(400).json({ message: parsedExtras.error });
    }

    const parsedPurchases = parsePurchaseRows(purchases);
    if (parsedPurchases.error) {
      return res.status(400).json({ message: parsedPurchases.error });
    }

    const priceBefore = await snapshotChargedPrice(job);

    const auditSet = {
      finance_status: "audited",
      finance_audited_by: req.financeUser._id,
      finance_audited_at: new Date(),
    };
    if (parsedPrice.present) auditSet.price = parsedPrice.value;
    const methodError = applyPaymentMethodToSet(auditSet, parsedMethod, job);
    if (methodError) {
      return res.status(400).json({ message: methodError.error });
    }
    if (extraCosts != null) {
      auditSet.finance_extra_costs = await resolveExtraCostVendors(parsedExtras.rows);
    }
    if (notes != null) {
      auditSet.finance_notes = String(notes).slice(0, 2000);
    }

    // Take the audit lock atomically, and take it BEFORE reading the rows the
    // snapshot is computed from, so neither a second audit nor an edit can slip
    // a cost change in behind a check-then-write.
    const claimed = await Job.findOneAndUpdate(
      { _id: job._id, job_status: "completed", finance_status: { $ne: "audited" } },
      { $set: auditSet },
      { new: true }
    );
    if (!claimed) {
      return res.status(409).json({ message: AUDITED_LOCK_MESSAGE });
    }

    let preview;
    let repairs;
    try {
      await applyRepairFinanceRows(claimed._id, parsedRepairs.rows);

      if (purchases != null) {
        await syncJobPurchases(claimed._id, parsedPurchases.rows, req.financeUser._id);
      }

      repairs = await RepairProcedure.find({ job_id: claimed._id }).sort({ created_at: 1 });
      const purchaseRows = await listActivePurchasesForJob(claimed._id);
      preview = computeFinancePreview(claimed, repairs, claimed.finance_extra_costs, purchaseRows);

      claimed.finance_revenue = preview.revenue;
      claimed.finance_cost_total = preview.costTotal;
      claimed.finance_net_profit = preview.netProfit;
      await Job.updateOne(
        { _id: claimed._id },
        {
          $set: {
            finance_revenue: preview.revenue,
            finance_cost_total: preview.costTotal,
            finance_net_profit: preview.netProfit,
          },
        }
      );
    } catch (err) {
      // Never leave the job locked as audited with an unwritten snapshot.
      await Job.updateOne(
        { _id: claimed._id, finance_status: "audited" },
        { $set: { finance_status: "pending" } }
      ).catch(() => {});
      throw err;
    }

    await appendFinanceAuditLog({
      jobId: claimed._id,
      action: "audit",
      revenue: claimed.finance_revenue,
      costTotal: claimed.finance_cost_total,
      netProfit: claimed.finance_net_profit,
      financeUserId: req.financeUser._id,
      notes: claimed.finance_notes,
      ...priceChangeLogFields(priceBefore, afterChargedPrice(claimed, repairs, preview)),
      ...paymentMethodLogFields(job.payment_method, claimed.payment_method),
    });

    res.json({
      message: "Job audited",
      job: {
        id: claimed._id,
        finance_status: claimed.finance_status,
        finance_revenue: claimed.finance_revenue,
        finance_cost_total: claimed.finance_cost_total,
        finance_net_profit: claimed.finance_net_profit,
        finance_audited_at: claimed.finance_audited_at,
      },
    });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to audit job", error: err.message });
  }
}

/**
 * Re-audit an already audited job. Deliberately a separate endpoint from
 * updateFinance/auditJob: those two keep their 409 lock exactly as-is, and the
 * only way past the lock without reopening is this one, which demands a reason
 * and leaves a "re-audited" trail on the job.
 */
async function reauditJob(req, res) {
  try {
    const loaded = await loadCompletedJob(req.params.id);
    if (!loaded) return res.status(404).json({ message: "Job not found" });
    if (loaded.error) return res.status(400).json({ message: loaded.error });

    const { job } = loaded;
    if (job.finance_status !== "audited") {
      return res.status(400).json({ message: "Job is not audited" });
    }

    const { repairCosts, extraCosts, purchases, notes } = req.body || {};

    const reason = str(req.body?.reason, { maxLength: REAUDIT_REASON_MAX }).trim();
    if (reason.length < REAUDIT_REASON_MIN) {
      return res.status(400).json({
        message: `A reason of at least ${REAUDIT_REASON_MIN} characters is required`,
      });
    }

    // Same up-front validation as auditJob: the claim below commits the cost
    // rows, so a row that would only fail inside the write loop must never
    // reach it.
    const parsedPrice = parseJobPriceField(req.body);
    if (parsedPrice.error) {
      return res.status(400).json({ message: parsedPrice.error });
    }

    const parsedMethod = parsePaymentMethodField(req.body);
    if (parsedMethod.error) {
      return res.status(400).json({ message: parsedMethod.error });
    }

    const parsedRepairs = parseRepairCostRows(repairCosts);
    if (parsedRepairs.error) {
      return res.status(400).json({ message: parsedRepairs.error });
    }

    const parsedExtras = parseExtraCostRows(extraCosts);
    if (parsedExtras.error) {
      return res.status(400).json({ message: parsedExtras.error });
    }

    const parsedPurchases = parsePurchaseRows(purchases);
    if (parsedPurchases.error) {
      return res.status(400).json({ message: parsedPurchases.error });
    }

    const priceBefore = await snapshotChargedPrice(job);

    const reauditSet = {
      finance_status: "audited",
      finance_last_reaudit_reason: reason,
      finance_last_reaudited_at: new Date(),
      finance_last_reaudited_by: req.financeUser._id,
    };
    if (parsedPrice.present) reauditSet.price = parsedPrice.value;
    const methodError = applyPaymentMethodToSet(reauditSet, parsedMethod, job);
    if (methodError) {
      return res.status(400).json({ message: methodError.error });
    }
    if (extraCosts != null) {
      reauditSet.finance_extra_costs = await resolveExtraCostVendors(parsedExtras.rows);
    }
    if (notes != null) {
      reauditSet.finance_notes = String(notes).slice(0, 2000);
    }

    // Optimistic-concurrency claim: the filter pins the re-audit counter this
    // request read, so of two concurrent re-audits exactly one matches and the
    // loser is told to reload instead of stacking a second set of cost edits on
    // top of a snapshot it never saw. `$in: [count, null]` also matches jobs
    // audited before the counter existed, where the field is still absent.
    const seenCount = Number(job.finance_reaudit_count) || 0;
    // Everything the claim below overwrites, kept so the post-claim writes can
    // be rolled back rather than leaving a half-applied re-audit behind.
    const before = job.toObject();
    const claimed = await Job.findOneAndUpdate(
      {
        _id: job._id,
        job_status: "completed",
        finance_status: "audited",
        finance_reaudit_count: seenCount === 0 ? { $in: [0, null] } : seenCount,
      },
      { $set: reauditSet, $inc: { finance_reaudit_count: 1 } },
      { new: true }
    );
    if (!claimed) {
      return res
        .status(409)
        .json({ message: "Job changed while re-auditing. Reload and try again." });
    }

    let repairs;
    let preview;
    try {
      await applyRepairFinanceRows(claimed._id, parsedRepairs.rows);

      if (purchases != null) {
        await syncJobPurchases(claimed._id, parsedPurchases.rows, req.financeUser._id);
      }

      repairs = await RepairProcedure.find({ job_id: claimed._id }).sort({ created_at: 1 });
      const purchaseRows = await listActivePurchasesForJob(claimed._id);
      preview = computeFinancePreview(claimed, repairs, claimed.finance_extra_costs, purchaseRows);

      claimed.finance_revenue = preview.revenue;
      claimed.finance_cost_total = preview.costTotal;
      claimed.finance_net_profit = preview.netProfit;
      await Job.updateOne(
        { _id: claimed._id },
        {
          $set: {
            finance_revenue: preview.revenue,
            finance_cost_total: preview.costTotal,
            finance_net_profit: preview.netProfit,
          },
        }
      );
    } catch (err) {
      // The claim already committed the counter, the reason and the new cost
      // rows. Without this undo the job stays audited carrying a snapshot that
      // predates the costs it claims to cover, and the operator's retry is then
      // refused by the optimistic guard. The counter in the filter makes this a
      // no-op if another writer has already moved the job on.
      await Job.updateOne(
        { _id: claimed._id, finance_reaudit_count: seenCount + 1 },
        {
          $set: {
            finance_extra_costs: before.finance_extra_costs || [],
            finance_notes: before.finance_notes || "",
            finance_last_reaudit_reason: before.finance_last_reaudit_reason || "",
            finance_last_reaudited_at: before.finance_last_reaudited_at || null,
            finance_last_reaudited_by: before.finance_last_reaudited_by || null,
            ...(parsedPrice.present ? { price: before.price } : {}),
            ...(parsedMethod.present
              ? {
                  payment_method: before.payment_method,
                  payment_status: before.payment_status,
                }
              : {}),
          },
          $inc: { finance_reaudit_count: -1 },
        }
      ).catch(() => {});
      throw err;
    }

    // The job is already re-audited at this point; a failed log write must not
    // turn a committed re-audit into a 500 the operator would retry. It is
    // reported instead — this endpoint exists to leave a traceable reason, so a
    // missing trail has to be visible to the caller, not only in the console.
    let auditLogWritten = true;
    try {
      await appendFinanceAuditLog({
        jobId: claimed._id,
        action: "reaudit",
        revenue: claimed.finance_revenue,
        costTotal: claimed.finance_cost_total,
        netProfit: claimed.finance_net_profit,
        financeUserId: req.financeUser._id,
        notes: claimed.finance_notes,
        reason,
        ...priceChangeLogFields(priceBefore, afterChargedPrice(claimed, repairs, preview)),
        ...paymentMethodLogFields(job.payment_method, claimed.payment_method),
      });
    } catch (logErr) {
      auditLogWritten = false;
      console.error("Finance re-audit log write failed:", logErr);
    }

    res.json({
      message: "Job re-audited",
      auditLogWritten,
      job: {
        id: claimed._id,
        finance_status: claimed.finance_status,
        finance_revenue: claimed.finance_revenue,
        finance_cost_total: claimed.finance_cost_total,
        finance_net_profit: claimed.finance_net_profit,
        finance_audited_at: claimed.finance_audited_at,
        finance_reaudit_count: claimed.finance_reaudit_count,
        finance_last_reaudit_reason: claimed.finance_last_reaudit_reason,
        finance_last_reaudited_at: claimed.finance_last_reaudited_at,
      },
    });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to re-audit job", error: err.message });
  }
}

// Reopening is restricted to the "admin" finance role — see routes/financePortal.js.
async function reopenAudit(req, res) {
  try {
    const loaded = await loadCompletedJob(req.params.id);
    if (!loaded) return res.status(404).json({ message: "Job not found" });
    if (loaded.error) return res.status(400).json({ message: loaded.error });

    const { job } = loaded;
    if (job.finance_status !== "audited") {
      return res.status(400).json({ message: "Job is not audited" });
    }

    job.finance_status = "pending";
    await job.save();

    const { notes } = req.body || {};

    await appendFinanceAuditLog({
      jobId: job._id,
      action: "reopen",
      revenue: job.finance_revenue,
      costTotal: job.finance_cost_total,
      netProfit: job.finance_net_profit,
      financeUserId: req.financeUser._id,
      notes: notes != null ? notes : job.finance_notes,
    });

    res.json({
      message: "Job reopened for editing",
      job: {
        id: job._id,
        finance_status: job.finance_status,
        finance_revenue: job.finance_revenue,
        finance_cost_total: job.finance_cost_total,
        finance_net_profit: job.finance_net_profit,
        finance_audited_at: job.finance_audited_at,
        finance_audited_by: job.finance_audited_by,
      },
    });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to reopen job", error: err.message });
  }
}

async function flagJobIssue(req, res) {
  try {
    const loaded = await loadCompletedJob(req.params.id);
    if (!loaded) return res.status(404).json({ message: "Job not found" });
    if (loaded.error) return res.status(400).json({ message: loaded.error });

    const parsed = parseFinanceIssueInput(req.body);
    if (parsed.error) return res.status(400).json({ message: parsed.error });

    const { job } = loaded;
    const open = job.finance_open_issues || [];
    if (open.some((row) => row.type === parsed.type)) {
      return res.status(400).json({ message: "This issue is already open on the job" });
    }

    job.finance_open_issues.push({
      type: parsed.type,
      note: parsed.note,
      raised_by: req.financeUser._id,
      raised_at: new Date(),
    });
    await job.save();

    const flagged = job.finance_open_issues[job.finance_open_issues.length - 1];
    await appendFinanceAuditLog({
      jobId: job._id,
      action: "flag_issue",
      financeUserId: req.financeUser._id,
      notes: parsed.note || undefined,
      issue_type: parsed.type,
      issue_note: parsed.note,
      issue_id: String(flagged._id),
    });

    await job.populate("finance_open_issues.raised_by", "name email");
    res.json({
      message: "Issue flagged",
      openIssues: job.finance_open_issues,
    });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to flag issue", error: err.message });
  }
}

/**
 * PATCH /api/finance/jobs/:id/job-reference { job_reference }
 * Finance corrects the Job ID a technician typed (owner, 9 Dec 2026: "in audit
 * add the option for finance to edit the Job ID"). It is a label, not money,
 * so an audited job can be corrected too. The same rule as at completion: a
 * technician's Job ID is on one of their jobs only.
 */
async function updateJobReference(req, res) {
  try {
    const loaded = await loadCompletedJob(req.params.id);
    if (!loaded) return res.status(404).json({ message: "Job not found" });
    if (loaded.error) return res.status(400).json({ message: loaded.error });
    const { job } = loaded;

    const reference = cleanJobReference(req.body?.job_reference);
    if (!reference) {
      return res.status(400).json({ code: "JOB_ID_REQUIRED", message: "Enter the Job ID" });
    }
    if (reference.length > JOB_REFERENCE_MAX) {
      return res.status(400).json({
        code: "JOB_ID_TOO_LONG",
        message: `Keep the Job ID to ${JOB_REFERENCE_MAX} characters or fewer`,
      });
    }
    const before = String(job.job_reference || "").trim();
    if (reference === before) {
      return res.json({ message: "Job ID unchanged", job_reference: before, changed: false });
    }

    const technicianId = job.assignedTechnician?._id || job.assignedTechnician || null;
    const repeat = await findJobReferenceRepeat({
      jobId: job._id,
      technicianId,
      reference,
      select: "_id job_reference clientName completed_at createdAt",
    });
    if (repeat) {
      return res.status(409).json({
        code: "JOB_ID_REPEATED",
        message: `This technician already has Job ID ${repeat.job_reference} on another job${
          repeat.clientName ? ` (${repeat.clientName})` : ""
        }. Correct that job first, or enter a different number.`,
        other_job: {
          id: String(repeat._id),
          job_reference: repeat.job_reference,
          clientName: repeat.clientName || "",
          completed_at: repeat.completed_at || repeat.createdAt || null,
        },
      });
    }

    // Guarded on the value it was read with: two people correcting the same
    // job do not silently overwrite each other.
    const changed = await Job.updateOne(
      { _id: job._id, job_reference: before ? job.job_reference : { $in: ["", null] } },
      { $set: { job_reference: reference } }
    );
    if (!changed.modifiedCount) {
      return res.status(409).json({
        code: "JOB_CHANGED",
        message: "Someone else just changed this job. Reload the page and try again.",
      });
    }
    // Money requests keep their own copy of the job's ID (lists, settlement notes).
    await MoneyRequest.updateMany({ job_id: job._id }, { $set: { job_reference: reference } });

    await appendFinanceAuditLog({
      jobId: job._id,
      action: "job_id_change",
      financeUserId: req.financeUser._id,
      notes: `Job ID changed from ${before || `#${String(job._id).slice(-6)} (none typed)`} to ${reference}`,
    });

    res.json({ message: "Job ID saved", job_reference: reference, changed: true });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to save the Job ID", error: err.message });
  }
}

async function clearJobIssue(req, res) {
  try {
    const jobId = objectId(req.params.id);
    const issueId = objectId(req.params.issueId);
    if (!jobId || !issueId) return res.status(404).json({ message: "Issue not found" });

    const job = await Job.findOne({
      _id: jobId,
      job_status: "completed",
      "finance_open_issues._id": issueId,
    });
    if (!job) return res.status(404).json({ message: "Issue not found" });

    const row = (job.finance_open_issues || []).find(
      (item) => String(item._id) === String(issueId)
    );
    if (!row) return res.status(404).json({ message: "Issue not found" });

    const resolution = str(req.body?.note, { maxLength: 500 }).trim();
    job.finance_open_issues = job.finance_open_issues.filter(
      (item) => String(item._id) !== String(issueId)
    );
    await job.save();

    await appendFinanceAuditLog({
      jobId: job._id,
      action: "clear_issue",
      financeUserId: req.financeUser._id,
      notes: resolution || undefined,
      reason: resolution || undefined,
      issue_type: row.type,
      issue_note: row.note,
      issue_id: String(row._id),
    });

    await job.populate("finance_open_issues.raised_by", "name email");
    res.json({
      message: "Issue cleared",
      openIssues: job.finance_open_issues,
    });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to clear issue", error: err.message });
  }
}

async function getJobHistory(req, res) {
  try {
    const _id = objectId(req.params.id);
    if (!_id) return res.status(404).json({ message: "Job not found" });

    const job = await Job.findById(_id).select("_id job_status").lean();
    if (!job) return res.status(404).json({ message: "Job not found" });
    if (job.job_status !== "completed") {
      return res.status(400).json({ message: "Only completed jobs have finance history" });
    }

    const history = await FinanceAuditLog.find({ job_id: job._id })
      .populate("finance_user_id", "name email")
      .sort({ at: -1 })
      .lean();

    res.json({ history });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to load finance history", error: err.message });
  }
}

module.exports = {
  login,
  refresh,
  me,
  dashboard,
  listJobs,
  jobsSummary,
  jobNeighbours,
  listTechnicians,
  listSources,
  exportJobsCsv,
  getJob,
  updateFinance,
  auditJob,
  reauditJob,
  reopenAudit,
  flagJobIssue,
  clearJobIssue,
  updateJobReference,
  getJobHistory,
  // Shared with the monthly report, so both add money up the same way.
  moneyForJobs,
  JOB_MONEY_FIELDS,
  SCAN_MAX_ROWS,
};
