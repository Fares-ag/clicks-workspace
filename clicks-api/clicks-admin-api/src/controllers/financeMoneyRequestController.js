/**
 * Finance portal: technicians' money requests. Finance approves (or refuses)
 * what a technician asked for, sends the money by Fawran and marks it sent.
 * Sending books the money in the technician's settlement and, for a part, on
 * the job's costs. See docs/specs/money-requests.md.
 *
 * A full admin can do the same from the admin website (owner, 3 Dec 2026:
 * "admin should also have a functionality for money requests"); those routes
 * are in routes/financeOverview.js and reuse these handlers. Who acted is
 * kept apart: a finance user in *_by, an admin in *_by_admin.
 *
 * Every change is a guarded update on the status it starts from, so two
 * people pressing the same button cannot both succeed.
 */
const {
  MoneyRequest,
  Technician,
  Vendor,
  FinanceUser,
  Admin,
  TechnicianSettlement,
  Notification,
} = require("../../../clicks-shared/models");
const {
  PURPOSE_LABELS,
  TRANSFER_METHOD_LABELS,
  DEFAULT_TRANSFER_METHOD,
  MAX_AMOUNT,
  requestLabel,
  marketToday,
  ensureMoneyRequestIndexes,
  serializeForTechnician,
  addSentRequestToSettlement,
  addJobCost,
} = require("../../../clicks-shared/services/moneyRequests");
const { roundMoney } = require("../../../clicks-shared/utils/technicianSettlement");
const {
  currentCountryCode,
  currentCurrency,
  currentTimezone,
} = require("../../../clicks-shared/utils/countryContext");
const { startOfBusinessDay, endOfBusinessDay } = require("../../../clicks-shared/utils/businessClock");
const { str, objectId } = require("../../../clicks-shared/utils/coerce");
const { escapeRegex } = require("../../../clicks-shared/utils/escapeRegex");
const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");
const { postToTechApi } = require("../utils/techApiNotify");
const vanBatteries = require("../services/papers/vanBatteries");
const { PapersRefusal } = require("../../../clicks-shared/services/jobPapers");
const { recordAudit } = require("../utils/auditLog");
const { technicianSearchFilter } = require("./technicianController");

const STATUSES = ["waiting", "approved", "sent", "refused", "cancelled"];
const MAX_LIMIT = 100;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const BATCH_NUMBER_MAX = 40;

function technicianName(tech) {
  return `${tech?.firstName || ""} ${tech?.lastName || ""}`.trim();
}

function parseAmount(raw) {
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0 || value > MAX_AMOUNT) return null;
  return roundMoney(value);
}

function formatAmount(value) {
  const currency = currentCurrency("QAR");
  const amount = Number(value) || 0;
  const text = Number.isInteger(amount) ? amount.toLocaleString("en-US") : amount.toFixed(2);
  return `${currency} ${text}`;
}

/**
 * Who is acting: a finance user signed in to the finance portal, or a full
 * admin on the admin website. The fields each one is written into.
 */
function actorOf(req) {
  if (req.financeUser?._id) {
    const id = req.financeUser._id;
    return { admin: false, by: (field) => ({ [field]: id, [`${field}_admin`]: null }), history: { finance_user_id: id } };
  }
  const id = objectId(req.user?.id || req.user?._id);
  if (!id) return null;
  return { admin: true, by: (field) => ({ [field]: null, [`${field}_admin`]: id }), history: { admin_id: id } };
}

/** An admin's action, in the admin audit log (finance keeps the request's history). */
function auditAdminAction(req, actor, request, action, changes) {
  if (!actor?.admin) return;
  recordAudit({
    req,
    action: `money_request.${action}`,
    entityType: "MoneyRequest",
    entityId: request._id,
    changes: { label: requestLabel(request.number), ...changes },
    countryCode: request.countryCode,
  });
}

const USER_FIELDS = ["approved_by", "sent_by", "refused_by"];

/** Requests as the finance portal shows them: the technician's view plus who acted. */
async function serializeForFinance(docs) {
  const technicianIds = [...new Set(docs.map((doc) => String(doc.technician_id)))];
  const idsOf = (fields) => [
    ...new Set(docs.flatMap((doc) => fields.map((field) => doc[field])).filter(Boolean).map(String)),
  ];
  const userIds = idsOf(USER_FIELDS);
  const adminIds = idsOf(USER_FIELDS.map((field) => `${field}_admin`));
  const settlementIds = [...new Set(docs.map((doc) => doc.settlement_id).filter(Boolean).map(String))];
  const vendorIds = [...new Set(docs.map((doc) => doc.vendor_id).filter(Boolean).map(String))];
  const [technicians, users, admins, settlements, vendors] = await Promise.all([
    technicianIds.length
      ? Technician.find({ _id: { $in: technicianIds } }).select("firstName lastName phone").lean()
      : [],
    // A finance login's name, whichever countries it works in now.
    userIds.length
      ? require("../../../clicks-shared/utils/countryContext").runUnscoped(() =>
          FinanceUser.find({ _id: { $in: userIds } }).select("name").lean()
        )
      : [],
    adminIds.length ? Admin.find({ _id: { $in: adminIds } }).select("firstName lastName").lean() : [],
    settlementIds.length
      ? TechnicianSettlement.find({ _id: { $in: settlementIds } }).select("number status").lean()
      : [],
    // The vendor as finance keeps it today: a corrected phone or transfer
    // detail shows on every request that names the vendor.
    vendorIds.length
      ? Vendor.find({ _id: { $in: vendorIds } }).select("name nameAr phone transferDetails").lean()
      : [],
  ]);
  const vendorById = new Map(vendors.map((vendor) => [String(vendor._id), vendor]));
  const techById = new Map(technicians.map((tech) => [String(tech._id), tech]));
  const financeNames = new Map(users.map((u) => [String(u._id), u.name || ""]));
  // "(admin)" so finance can tell an admin did it, in both portals.
  const adminNames = new Map(
    admins.map((a) => [String(a._id), `${technicianName(a) || "An admin"} (admin)`])
  );
  const actedBy = (doc, field) => {
    if (doc[`${field}_admin`]) return adminNames.get(String(doc[`${field}_admin`])) || "An admin";
    return doc[field] ? financeNames.get(String(doc[field])) || "" : "";
  };
  const settlementById = new Map(settlements.map((s) => [String(s._id), s]));

  const charges = await vanBatteries.chargesFor(
    [...new Set(docs.filter((doc) => doc.status === "approved").map((doc) => String(doc.technician_id)))]
  );

  return docs.map((doc) => {
    const tech = techById.get(String(doc.technician_id));
    const settlement = doc.settlement_id ? settlementById.get(String(doc.settlement_id)) : null;
    const vendor = doc.vendor_id ? vendorById.get(String(doc.vendor_id)) : null;
    return {
      ...serializeForTechnician(doc),
      // The vendor the technician picked, with what finance needs to pay it.
      // Null for a request from an older app (its typed shop is in `shop`).
      vendor: doc.vendor_id
        ? {
            id: String(doc.vendor_id),
            name: vendor?.name || doc.shop || "",
            name_ar: vendor?.nameAr || doc.vendor_name_ar || "",
            phone: vendor?.phone || "",
            transfer_details: vendor?.transferDetails || "",
          }
        : null,
      technician: {
        id: String(doc.technician_id),
        name: technicianName(tech) || "Unknown technician",
        phone: tech?.phone || "",
      },
      approved_by_name: actedBy(doc, "approved_by"),
      sent_by_name: actedBy(doc, "sent_by"),
      refused_by_name: actedBy(doc, "refused_by"),
      approved_by_admin: Boolean(doc.approved_by_admin),
      sent_by_admin: Boolean(doc.sent_by_admin),
      refused_by_admin: Boolean(doc.refused_by_admin),
      settlement: settlement
        ? { id: String(settlement._id), number: settlement.number, status: settlement.status }
        : null,
      batch_number: doc.batch_number || "",
      job_cost_added: doc.job_cost_added ?? null,
      job_cost_note: doc.job_cost_note || "",
      // Missing batteries finance decided to take off this technician's next
      // request: offered when marking an approved one as sent.
      missing_batteries: doc.status === "approved" ? charges.get(String(doc.technician_id)) || [] : [],
    };
  });
}

/** "Finance sent QAR 300 to you by Fawran", "... in cash". */
const SENT_HOW = {
  fawran: "by Fawran",
  bank_transfer: "by bank transfer",
  cash: "in cash",
};

/**
 * Tells the technician: an inbox row here, then the socket event and the
 * push through the technician API (outbox: never fails finance's action).
 */
async function tellTechnician(request, req) {
  const label = requestLabel(request.number);
  let title = "";
  let body = "";
  if (request.status === "approved") {
    title = "Money request approved";
    body = `Finance approved ${formatAmount(request.amount_approved)} for your request ${label}.`;
  } else if (request.status === "sent") {
    title = "Money sent";
    body = `Finance sent ${formatAmount(request.amount_sent)} to you ${SENT_HOW[request.transfer_method] || SENT_HOW.fawran} (${label}).`;
    if (request.deduction > 0) body += ` ${formatAmount(request.deduction)} was taken off: ${request.deduction_note.toLowerCase()}.`;
  } else if (request.status === "refused") {
    title = "Money request refused";
    body = `${label} was refused: ${request.refused_reason}`;
  } else {
    return;
  }
  try {
    await Notification.create({
      countryCode: request.countryCode || currentCountryCode() || "QA",
      audience: "technician",
      technician_id: request.technician_id,
      type: "money_request",
      title,
      body: body.slice(0, 500),
      data: { request_id: String(request._id), status: request.status },
      read: false,
    });
  } catch (err) {
    captureHandledError(err, req);
  }
  await postToTechApi("/api/technicians/internal/money-request-updated", {
    technician_id: String(request.technician_id),
    request_id: String(request._id),
    status: request.status,
    title,
    body: body.slice(0, 300),
  });
}

/** A YYYY-MM-DD that is a real calendar day, else "". */
function day(raw) {
  const value = str(raw).trim();
  if (!ISO_DATE_RE.test(value)) return "";
  const [y, m, d] = value.split("-").map(Number);
  const at = new Date(Date.UTC(y, m - 1, d));
  return at.getUTCFullYear() === y && at.getUTCMonth() === m - 1 && at.getUTCDate() === d ? value : "";
}

/** Noon UTC of a calendar day: the same calendar day in every zone the business works in. */
function noonOf(value) {
  const [y, m, d] = value.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12));
}

/**
 * The list's filters. Owner, 3 Dec 2026: filters on the Sent tab; 5 Dec: on
 * every tab, and the transfer method.
 *   purpose          job_part | battery_stock
 *   asked_from       YYYY-MM-DD, first day asked (market day, inclusive)
 *   asked_to         YYYY-MM-DD, last day asked (inclusive)
 *   sent_from        YYYY-MM-DD, first day sent (market day, inclusive)
 *   sent_to          YYYY-MM-DD, last day sent (inclusive)
 *   transfer_method  fawran | bank_transfer | cash (Fawran also finds requests
 *                    sent before methods existed)
 *   search           MR-123 or 123, a job reference, a transfer reference, a
 *                    batch number, a vendor's name (English or Arabic), or a
 *                    technician's name or phone
 * Returns the conditions to add to the list's filter (none when no filter is set).
 */
async function listFilterConditions(query) {
  const conditions = [];
  const purpose = str(query.purpose).trim();
  if (PURPOSE_LABELS[purpose]) conditions.push({ purpose });

  const from = day(query.sent_from);
  const to = day(query.sent_to);
  const range = {};
  if (from) range.$gte = from;
  if (to) range.$lte = to;
  if (Object.keys(range).length) conditions.push({ sent_date: range });

  // The day asked is read on the market's clock, like the day sent.
  const askedFrom = day(query.asked_from);
  const askedTo = day(query.asked_to);
  if (askedFrom || askedTo) {
    const timezone = currentTimezone("Asia/Qatar");
    const created = {};
    if (askedFrom) created.$gte = startOfBusinessDay(timezone, noonOf(askedFrom));
    if (askedTo) created.$lte = endOfBusinessDay(timezone, noonOf(askedTo));
    conditions.push({ createdAt: created });
  }

  const method = str(query.transfer_method).trim();
  if (TRANSFER_METHOD_LABELS[method]) {
    conditions.push(
      method === DEFAULT_TRANSFER_METHOD
        ? { transfer_method: { $in: [method, "", null] } }
        : { transfer_method: method }
    );
  }

  const search = str(query.search, { maxLength: 64 }).trim();
  if (search) {
    const text = new RegExp(escapeRegex(search.replace(/^#/, "")), "i");
    const or = [
      { job_reference: text },
      { fawran_reference: text },
      { batch_number: text },
      { shop: text },
      { vendor_name_ar: text },
    ];
    const number = search.match(/^(?:MR[-\s]?)?#?(\d{1,9})$/i);
    if (number) or.push({ number: Number(number[1]) });
    // A technician the same way the Technicians list finds one: name or phone.
    const techs = await Technician.find(technicianSearchFilter(search)).select("_id").limit(500).lean();
    if (techs.length) or.push({ technician_id: { $in: techs.map((tech) => tech._id) } });
    conditions.push({ $or: or });
  }
  return conditions;
}

/** Why a guarded change matched nothing. */
async function notFoundOrConflict(res, id, code, message) {
  const exists = await MoneyRequest.exists({ _id: id });
  if (!exists) return res.status(404).json({ code: "NOT_FOUND", message: "Request not found" });
  return res.status(409).json({ code, message });
}

/** A row's money, as its tab shows it: sent, else approved, else asked. */
const AMOUNT_OF_ROW = {
  $switch: {
    branches: [
      { case: { $eq: ["$status", "sent"] }, then: { $ifNull: ["$amount_sent", 0] } },
      { case: { $eq: ["$status", "approved"] }, then: { $ifNull: ["$amount_approved", 0] } },
    ],
    default: { $ifNull: ["$amount_requested", 0] },
  },
};

// GET /api/finance/money-requests
async function listMoneyRequests(req, res) {
  try {
    await ensureMoneyRequestIndexes();
    // One status, or several joined by commas ("refused,cancelled": one tab).
    const asked = str(req.query.status)
      .split(",")
      .map((s) => s.trim())
      .filter((s) => STATUSES.includes(s));
    const statuses = asked.length ? [...new Set(asked)] : ["waiting"];
    const page = Math.max(1, Math.min(10000, parseInt(req.query.page, 10) || 1));
    const limit = Math.max(1, Math.min(MAX_LIMIT, parseInt(req.query.limit, 10) || 25));
    const filter = { status: statuses.length === 1 ? statuses[0] : { $in: statuses } };
    const technicianId = objectId(req.query.technician_id);
    if (technicianId) filter.technician_id = technicianId;
    const conditions = await listFilterConditions(req.query);
    if (conditions.length) filter.$and = conditions;
    const onlySent = statuses.length === 1 && statuses[0] === "sent";
    // Every tab: by the day asked, newest first (owner, 9 Dec 2026).
    const sort = { createdAt: -1, _id: -1 };

    const countFilter = technicianId ? { technician_id: technicianId } : {};
    // The page's summary cards (owner, 5 Dec 2026): the whole picture, not the
    // filters. Sent "this month" is by the day sent, on the market's calendar.
    const monthStart = `${marketToday().slice(0, 7)}-01`;
    const [docs, total, grouped, amountSum, sentMonth] = await Promise.all([
      MoneyRequest.find(filter).sort(sort).skip((page - 1) * limit).limit(limit).lean(),
      MoneyRequest.countDocuments(filter),
      MoneyRequest.aggregate([
        { $match: countFilter },
        {
          $group: {
            _id: "$status",
            n: { $sum: 1 },
            amount: { $sum: AMOUNT_OF_ROW },
            oldest: { $min: "$createdAt" },
          },
        },
      ]),
      // Every list adds up its money across every page of the filter: what
      // was sent, what is approved to send, else what was asked.
      MoneyRequest.aggregate([
        { $match: filter },
        { $group: { _id: null, sum: { $sum: AMOUNT_OF_ROW } } },
      ]),
      MoneyRequest.aggregate([
        { $match: { ...countFilter, status: "sent", sent_date: { $gte: monthStart } } },
        { $group: { _id: null, n: { $sum: 1 }, amount: { $sum: { $ifNull: ["$amount_sent", 0] } } } },
      ]),
    ]);
    const counts = Object.fromEntries(STATUSES.map((s) => [s, 0]));
    const byStatus = {};
    for (const row of grouped) {
      if (!(row._id in counts)) continue;
      counts[row._id] = row.n;
      byStatus[row._id] = row;
    }
    const sumOf = (status) => roundMoney(byStatus[status]?.amount || 0);
    const summary = {
      waiting: { count: counts.waiting, amount: sumOf("waiting"), oldest_at: byStatus.waiting?.oldest || null },
      approved: { count: counts.approved, amount: sumOf("approved") },
      sent: {
        count: counts.sent,
        amount: sumOf("sent"),
        month: monthStart.slice(0, 7),
        month_count: sentMonth?.[0]?.n || 0,
        month_amount: roundMoney(sentMonth?.[0]?.amount || 0),
      },
      refused: { count: counts.refused + counts.cancelled, cancelled: counts.cancelled },
    };

    const amountTotal = roundMoney(amountSum?.[0]?.sum || 0);
    const body = {
      requests: await serializeForFinance(docs),
      page,
      limit,
      total,
      counts,
      summary,
      amount_total: amountTotal,
    };
    if (onlySent) body.sent_total = amountTotal;
    res.json(body);
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to load money requests", error: err.message });
  }
}

// GET /api/finance/money-requests/counts (polled for the menu badge and the sound)
async function moneyRequestCounts(req, res) {
  try {
    await ensureMoneyRequestIndexes();
    const [waiting, approved, latest] = await Promise.all([
      MoneyRequest.countDocuments({ status: "waiting" }),
      MoneyRequest.countDocuments({ status: "approved" }),
      MoneyRequest.findOne({ status: "waiting" }).sort({ createdAt: -1 }).select("createdAt").lean(),
    ]);
    res.json({ waiting, approved, latest_waiting_at: latest?.createdAt || null });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to count money requests", error: err.message });
  }
}

/**
 * GET /api/finance/money-requests/journey
 *
 * Where the money is, step by step, for the phone app's Home:
 *   asked     waiting for finance now (and since when);
 *   approved  approved, not sent yet;
 *   sent      sent, and not on a closed settlement yet: the money is with
 *             the technician until he hands over at his settlement;
 *   settled   sent this month (by the day sent) and on a closed settlement.
 * Each with how many and how much.
 */
async function moneyRequestJourney(req, res) {
  try {
    await ensureMoneyRequestIndexes();
    const month = marketToday().slice(0, 7);
    // Few at any time: at most one open settlement per technician.
    const open = await TechnicianSettlement.find({ status: { $ne: "closed" } }).distinct("_id");
    const step = async (match) => {
      const [row] = await MoneyRequest.aggregate([
        { $match: match },
        { $group: { _id: null, n: { $sum: 1 }, amount: { $sum: AMOUNT_OF_ROW }, oldest: { $min: "$createdAt" } } },
      ]);
      return { count: row?.n || 0, amount: roundMoney(row?.amount || 0), oldest_at: row?.oldest || null };
    };
    const [asked, approved, sent, settled] = await Promise.all([
      step({ status: "waiting" }),
      step({ status: "approved" }),
      step({ status: "sent", $or: [{ settlement_id: null }, { settlement_id: { $in: open } }] }),
      step({ status: "sent", sent_date: { $gte: `${month}-01` }, settlement_id: { $ne: null, $nin: open } }),
    ]);
    res.json({
      currency: currentCurrency("QAR"),
      month,
      asked,
      approved: { count: approved.count, amount: approved.amount },
      sent: { count: sent.count, amount: sent.amount },
      settled: { count: settled.count, amount: settled.amount },
    });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to load the money request steps", error: err.message });
  }
}

// GET /api/finance/money-requests/:id/photo
async function getMoneyRequestPhoto(req, res) {
  try {
    const id = objectId(req.params.id);
    if (!id) return res.status(400).json({ code: "INVALID_ID", message: "Invalid request id" });
    const doc = await MoneyRequest.findById(id).select("+photo has_photo").lean();
    if (!doc) return res.status(404).json({ code: "NOT_FOUND", message: "Request not found" });
    if (!doc.photo) return res.status(404).json({ code: "NO_PHOTO", message: "No photo" });
    res.set("Cache-Control", "private, max-age=3600");
    res.json({ photo: doc.photo });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to load the photo", error: err.message });
  }
}

// POST /api/finance/money-requests/:id/approve { amount, batch_number, note }
async function approveMoneyRequest(req, res) {
  try {
    const id = objectId(req.params.id);
    if (!id) return res.status(400).json({ code: "INVALID_ID", message: "Invalid request id" });
    const amount = parseAmount(req.body?.amount);
    if (amount === null) {
      return res.status(400).json({ code: "INVALID_AMOUNT", message: "Enter an amount above 0" });
    }
    // No approval without the payment batch it goes in (owner, 9 Dec 2026).
    const batch = str(req.body?.batch_number, { maxLength: 200 }).trim();
    if (!batch) {
      return res.status(400).json({ code: "BATCH_REQUIRED", message: "Enter the batch number" });
    }
    if (batch.length > BATCH_NUMBER_MAX) {
      return res.status(400).json({
        code: "BATCH_TOO_LONG",
        message: `Keep the batch number to ${BATCH_NUMBER_MAX} characters or fewer`,
      });
    }
    const note = str(req.body?.note, { maxLength: 500 }).trim();
    const actor = actorOf(req);
    if (!actor) return res.status(401).json({ message: "Sign in again" });
    const now = new Date();
    const updated = await MoneyRequest.findOneAndUpdate(
      { _id: id, status: "waiting" },
      {
        $set: {
          status: "approved",
          amount_approved: amount,
          batch_number: batch,
          finance_note: note,
          ...actor.by("approved_by"),
          approved_at: now,
        },
        $push: {
          history: { action: "approve", at: now, ...actor.history, amount, note },
        },
      },
      { new: true, lean: true }
    );
    if (!updated) {
      return notFoundOrConflict(res, id, "NOT_WAITING", "This request is no longer waiting.");
    }
    auditAdminAction(req, actor, updated, "approve", {
      amount_requested: updated.amount_requested,
      amount_approved: amount,
      batch_number: batch,
      note,
    });
    await tellTechnician(updated, req);
    const [request] = await serializeForFinance([updated]);
    res.json({ request });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to approve the request", error: err.message });
  }
}

// POST /api/finance/money-requests/:id/refuse { reason }
async function refuseMoneyRequest(req, res) {
  try {
    const id = objectId(req.params.id);
    if (!id) return res.status(400).json({ code: "INVALID_ID", message: "Invalid request id" });
    const reason = str(req.body?.reason, { maxLength: 300 }).trim();
    if (reason.length < 3) {
      return res.status(400).json({ code: "REASON_REQUIRED", message: "Write the reason for the technician" });
    }
    const actor = actorOf(req);
    if (!actor) return res.status(401).json({ message: "Sign in again" });
    const now = new Date();
    const updated = await MoneyRequest.findOneAndUpdate(
      { _id: id, status: { $in: ["waiting", "approved"] } },
      {
        $set: {
          status: "refused",
          refused_reason: reason,
          ...actor.by("refused_by"),
          refused_at: now,
        },
        $push: { history: { action: "refuse", at: now, ...actor.history, note: reason } },
      },
      { new: true, lean: true }
    );
    if (!updated) {
      return notFoundOrConflict(res, id, "NOT_OPEN", "This request was already sent, refused or cancelled.");
    }
    auditAdminAction(req, actor, updated, "refuse", { reason });
    await tellTechnician(updated, req);
    const [request] = await serializeForFinance([updated]);
    res.json({ request });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to refuse the request", error: err.message });
  }
}

// POST /api/finance/money-requests/:id/sent { amount, method, reference, date }
async function markMoneyRequestSent(req, res) {
  try {
    const id = objectId(req.params.id);
    if (!id) return res.status(400).json({ code: "INVALID_ID", message: "Invalid request id" });
    const amount = parseAmount(req.body?.amount);
    if (amount === null) {
      return res.status(400).json({ code: "INVALID_AMOUNT", message: "Enter the amount sent" });
    }
    // How it was sent (owner, 5 Dec 2026). Fawran when not given: the admin
    // website and older portal pages do not ask.
    const method = str(req.body?.method).trim() || DEFAULT_TRANSFER_METHOD;
    if (!TRANSFER_METHOD_LABELS[method]) {
      return res.status(400).json({ code: "INVALID_METHOD", message: "Choose how the money was sent" });
    }
    // Optional (owner, 1 Dec): finance does not have to type the transfer's reference.
    const reference = str(req.body?.reference, { maxLength: 60 }).trim();
    const rawDate = str(req.body?.date).trim();
    const today = marketToday();
    const date = rawDate || today;
    if (!ISO_DATE_RE.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`)) || date > today) {
      return res.status(400).json({ code: "INVALID_DATE", message: "Enter the day it was sent (not in the future)" });
    }

    const actor = actorOf(req);
    if (!actor) return res.status(401).json({ message: "Sign in again" });
    // Batteries missing from the technician's van that finance takes off this
    // request (Van batteries). Only what the page sent: an app or a page that
    // does not show them takes nothing off without saying so.
    const chargeIds = (Array.isArray(req.body?.missing_battery_ids) ? req.body.missing_battery_ids : [])
      .map((value) => objectId(value))
      .filter(Boolean);
    let charge = { ids: [], amount: 0, note: "" };
    if (chargeIds.length) {
      const approved = await MoneyRequest.findOne({ _id: id, status: "approved" }).select("technician_id").lean();
      if (!approved) return notFoundOrConflict(res, id, "NOT_APPROVED", "Only an approved request can be marked as sent.");
      try {
        charge = await vanBatteries.claimCharges({ technicianId: approved.technician_id, ids: chargeIds, requestId: id });
      } catch (err) {
        if (err instanceof PapersRefusal) {
          if (err.status >= 500) captureHandledError(err, req);
          return res.status(err.status).json({ code: err.code, message: err.message });
        }
        throw err;
      }
    }

    const now = new Date();
    const sent = await MoneyRequest.findOneAndUpdate(
      { _id: id, status: "approved" },
      {
        $set: {
          status: "sent",
          amount_sent: amount,
          deduction: charge.amount,
          deduction_note: charge.note,
          transfer_method: method,
          fawran_reference: reference,
          sent_date: date,
          ...actor.by("sent_by"),
          sent_at: now,
        },
        $push: {
          history: {
            action: "sent",
            at: now,
            ...actor.history,
            amount,
            note: [
              [TRANSFER_METHOD_LABELS[method], reference].filter(Boolean).join(" "),
              charge.amount ? `${charge.note}: ${formatAmount(charge.amount)} taken off` : "",
            ]
              .filter(Boolean)
              .join(" · "),
          },
        },
      },
      { new: true, lean: true }
    );
    if (!sent) {
      await vanBatteries.releaseCharges(charge.ids);
      return notFoundOrConflict(res, id, "NOT_APPROVED", "Only an approved request can be marked as sent.");
    }

    // The money is booked even if a step below fails: the request stays sent
    // and finance can add the lines by hand, so each step reports on its own.
    let settlement = null;
    try {
      settlement = await addSentRequestToSettlement(sent);
    } catch (err) {
      captureHandledError(err, req);
    }
    let jobCost = { added: null, note: "" };
    try {
      jobCost = await addJobCost(sent);
    } catch (err) {
      captureHandledError(err, req);
      jobCost = { added: false, note: "The cost could not be added to the job. Add it on the job page." };
    }
    const final = await MoneyRequest.findOneAndUpdate(
      { _id: sent._id },
      { $set: { job_cost_added: jobCost.added, job_cost_note: jobCost.note } },
      { new: true, lean: true }
    );
    auditAdminAction(req, actor, final, "sent", {
      amount_sent: amount,
      transfer_method: method,
      sent_date: date,
      settlement: settlement?.number ?? null,
      job_cost_added: jobCost.added,
    });

    await tellTechnician(final, req);
    const [request] = await serializeForFinance([final]);
    res.json({ request, settlement });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to mark the request as sent", error: err.message });
  }
}

module.exports = {
  listMoneyRequests,
  moneyRequestCounts,
  moneyRequestJourney,
  getMoneyRequestPhoto,
  approveMoneyRequest,
  refuseMoneyRequest,
  markMoneyRequestSent,
  // For tests.
  PURPOSE_LABELS,
};
