/**
 * Finance portal: Job submissions. The papers technicians send for their
 * completed jobs, van receipts, batteries in the vans, and job card numbers
 * that never came in. See docs/specs/job-papers.md.
 */
const {
  Job,
  JobPapers,
  JobPapersSetting,
  MoneyRequest,
  PaperMoneyLine,
  Technician,
  TechnicianSettlement,
  VanBatteryMissing,
  VanReceipt,
} = require("../../../clicks-shared/models");
const HrAdvance = require("../../../clicks-shared/models/HrAdvance");
const papers = require("../../../clicks-shared/services/jobPapers");
const { roundMoney } = require("../../../clicks-shared/utils/technicianSettlement");
const { requestLabel } = require("../../../clicks-shared/services/moneyRequests");
const { currentCountryCode, currentCurrency } = require("../../../clicks-shared/utils/countryContext");
const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");
const { financeRoleOf } = require("../middleware/authenticateFinance");
const { accept, sendBack, reopen, loadJob, namesOf } = require("../services/papers/accept");
const money = require("../services/papers/money");
const batteries = require("../services/papers/vanBatteries");
const skipped = require("../services/papers/skippedNumbers");
const tell = require("../services/papers/tell");

const { refuse, isObjectId, text } = papers;
const PAGE = 25;

/** A refusal is answered as it is; anything else is reported and is a 500. */
const handler = (fn) => async (req, res) => {
  try {
    await papers.ensurePapersIndexes();
    await fn(req, res);
  } catch (err) {
    if (err instanceof papers.PapersRefusal) {
      // A photo the storage could not give (503) is our fault, not a refusal.
      if (err.status >= 500) captureHandledError(err, req);
      return res.status(err.status).json({ code: err.code, message: err.message, ...err.extra });
    }
    if (err?.name === "ValidationError") {
      return res.status(400).json({ code: "INVALID", message: Object.values(err.errors || {})[0]?.message || "Some details are not valid." });
    }
    captureHandledError(err, req);
    return res.status(500).json({ message: "Something went wrong. Try again.", error: err.message });
  }
};

const who = (req) => req.financeUser?.name || "Finance";
const technicianIdOf = (req, raw) => {
  if (!isObjectId(String(raw || ""))) throw refuse(400, "BAD_TECHNICIAN", "Choose a technician.");
  return String(raw);
};
async function ownTechnician(raw) {
  const id = technicianIdOf(null, raw);
  const tech = await Technician.findById(id).select("firstName lastName countryCode").lean();
  if (!tech) throw refuse(404, "NOT_FOUND", "Technician not found.");
  return tech;
}

// ------------------------------------------------------------- set-up --

const settingView = (row) => ({
  allowed: papers.papersAllowedHere(),
  enabled: Boolean(row?.enabled) && papers.papersAllowedHere(),
  start_day: row?.start_day || "",
  salary_advance: Boolean(row?.salary_advance) && papers.papersAllowedHere(),
  office: row?.office !== false,
  updated_by: row?.updated_by || "",
  updated_at: row?.updatedAt || null,
  currency: currentCurrency("QAR"),
  country: currentCountryCode() || "QA",
  // Every country the switch may be turned on in; the page shows the others as off.
  allowed_countries: papers.allowedCountries(),
});

const getSettings = handler(async (req, res) => {
  const row = await JobPapersSetting.findOne({}).lean();
  res.json({ settings: settingView(row), can_change: financeRoleOf(req) === "admin" });
});

/** PUT settings { enabled, start_day, salary_advance, office }: a finance admin starts or stops it. */
const putSettings = handler(async (req, res) => {
  if (!papers.papersAllowedHere()) throw refuse(409, "NOT_HERE", "Job submissions are not available in this country yet.");
  const current = await JobPapersSetting.findOne({}).lean();
  const enabled = req.body?.enabled === undefined ? Boolean(current?.enabled) : req.body.enabled === true;
  const startDay = req.body?.start_day === undefined ? current?.start_day || "" : String(req.body.start_day || "");
  const advance = req.body?.salary_advance === undefined ? Boolean(current?.salary_advance) : req.body.salary_advance === true;
  const office = req.body?.office === undefined ? current?.office !== false : req.body.office === true;
  if (enabled && !papers.isDay(startDay)) throw refuse(400, "BAD_DATE", "Choose the first day.");
  const now = new Date();
  const row = await JobPapersSetting.findOneAndUpdate(
    {},
    {
      $set: { enabled, start_day: startDay, salary_advance: advance, office, updated_by: who(req) },
      $push: { history: { $each: [{ at: now, by: who(req), enabled, start_day: startDay }], $slice: -50 } },
      $setOnInsert: { countryCode: currentCountryCode() || "QA" },
    },
    { upsert: true, new: true, lean: true, setDefaultsOnInsert: true }
  );
  res.json({ settings: settingView(row), can_change: true });
});

// ------------------------------------------------------------- counts --

/** The number on each tab, and the summary cards. Also the menu badge. */
const counts = handler(async (req, res) => {
  const [setting, row] = await Promise.all([papers.getSetting(), JobPapersSetting.findOne({}).lean()]);
  const out = {
    enabled: setting.enabled,
    salary_advance: settingView(row).salary_advance,
    not_submitted: 0,
    to_check: 0,
    sent_back: 0,
    checked_week: 0,
    jobs: 0,
    van_receipts: 0,
    skipped: 0,
    salary_advances: 0,
    missing_batteries: 0,
  };
  if (setting.enabled) {
    const partners = await papers.partnerDriverIds();
    const needed = (extra) =>
      Job.countDocuments(papers.needsPapersQuery(setting, { assignedTechnician: { $ne: null, $nin: partners }, ...extra }));
    const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const [notSubmitted, toCheck, back, week, van, gaps, missing] = await Promise.all([
      needed({ papers_status: { $in: ["", "open", null] } }),
      needed({ papers_status: "submitted" }),
      needed({ papers_status: "sent_back" }),
      JobPapers.countDocuments({ status: "accepted", "accepted.at": { $gte: weekAgo } }),
      VanReceipt.countDocuments({ status: "waiting" }),
      skipped.findSkipped(setting),
      VanBatteryMissing.countDocuments({ status: "open" }),
    ]);
    Object.assign(out, {
      not_submitted: notSubmitted,
      to_check: toCheck,
      sent_back: back,
      checked_week: week,
      jobs: toCheck,
      van_receipts: van,
      skipped: gaps.filter((g) => !g.closed).length,
      missing_batteries: missing,
    });
  }
  if (out.salary_advance) {
    out.salary_advances = await HrAdvance.countDocuments({ technician: { $ne: null }, status: "requested" });
  }
  res.json(out);
});

// --------------------------------------------------------------- jobs --

const TAB_FILTER = {
  waiting: { papers_status: { $in: ["", "open", "sent_back", "submitted", null] } },
  not_submitted: { papers_status: { $in: ["", "open", null] } },
  to_check: { papers_status: "submitted" },
  sent_back: { papers_status: "sent_back" },
  checked: { papers_status: "accepted" },
};

function originalsText(doc) {
  if (doc?.originals_received) return "received";
  return "with_technician";
}

async function listRows(jobs) {
  const [repairs, docs, names] = await Promise.all([
    papers.repairsByJobFor(jobs),
    JobPapers.find({ job_id: { $in: jobs.map((j) => j._id) } }).lean(),
    namesOf(jobs.map((j) => j.assignedTechnician).filter(Boolean)),
  ]);
  const byJob = new Map(docs.map((d) => [String(d.job_id), d]));
  const now = Date.now();
  return jobs.map((job) => {
    const view = papers.jobView(job, repairs.get(String(job._id)) || []);
    const doc = byJob.get(String(job._id));
    return {
      job: view,
      technician: { id: String(job.assignedTechnician), name: names.get(String(job.assignedTechnician)) || "Unknown technician" },
      papers: papers.papersView(doc, view),
      accepted: doc?.accepted || null,
      waiting_days: Math.max(0, Math.floor((now - new Date(job.completed_at)) / 86400000)),
      reminded_at: doc?.reminded_at || null,
      audited: job.finance_status === "audited",
      originals: originalsText(doc),
    };
  });
}

/** GET jobs ?tab=&technician_id=&search=&page= */
const listJobs = handler(async (req, res) => {
  const setting = await papers.getSetting();
  if (!setting.enabled) return res.json({ enabled: false, rows: [], total: 0, page: 1, limit: PAGE });
  const tab = TAB_FILTER[req.query.tab] ? req.query.tab : "waiting";
  const page = Math.max(1, Math.min(10000, parseInt(req.query.page, 10) || 1));
  const partners = await papers.partnerDriverIds();
  const extra = { ...TAB_FILTER[tab], assignedTechnician: { $ne: null, $nin: partners } };
  if (isObjectId(String(req.query.technician_id || ""))) extra.assignedTechnician = String(req.query.technician_id);
  const search = text(req.query.search, 40);
  if (search) {
    const { escapeRegex } = require("../../../clicks-shared/utils/escapeRegex");
    extra.job_reference = new RegExp(escapeRegex(search), "i");
  }
  const filter = papers.needsPapersQuery(setting, extra);
  // The longest wait first; what is checked, the latest first.
  const order = tab === "checked" ? -1 : 1;
  const [jobs, total] = await Promise.all([
    Job.find(filter).select(papers.JOB_FIELDS).sort({ completed_at: order, _id: order }).skip((page - 1) * PAGE).limit(PAGE).lean(),
    Job.countDocuments(filter),
  ]);
  res.json({ enabled: true, rows: await listRows(jobs), total, page, limit: PAGE });
});

/** GET jobs/:jobId : the check screen. */
const getJob = handler(async (req, res) => {
  const { job, repairs, view, doc, setting } = await loadJob(req.params.jobId);
  const names = await namesOf([job.assignedTechnician]);
  const [stock, requests, same, next, line, costs] = await Promise.all([
    view.question === "battery" ? batteries.stock({ technicianId: job.assignedTechnician }) : [],
    MoneyRequest.find({ technician_id: job.assignedTechnician, status: "sent" })
      .sort({ sent_at: -1 })
      .limit(10)
      .select("number purpose amount_sent sent_date shop job_reference")
      .lean(),
    Promise.all(
      (doc?.receipts || []).map((r) =>
        papers
          .findSameReceipts({ receipt: r, technicianId: job.assignedTechnician, excludeId: r._id })
          .then((rows) => [r.client_id, rows])
      )
    ),
    Job.findOne(
      papers.needsPapersQuery(setting, { papers_status: "submitted", _id: { $ne: job._id }, assignedTechnician: { $ne: null } })
    )
      .sort({ completed_at: 1 })
      .select("_id")
      .lean(),
    PaperMoneyLine.find({ job_id: job._id }).lean(),
    Job.findById(job._id).select("finance_extra_costs").lean(),
  ]);
  const suggestions = Object.fromEntries((doc?.receipts || []).map((r) => [r.client_id, money.suggestCostTarget(r, repairs)]));
  res.json({
    job: {
      ...view,
      client_name: job.clientName || "",
      plate: job.licensePlate || "",
      signed_at: job.customerSignedAt || null,
      has_signature: Boolean(job.customerSignatureUrl),
      audited: job.finance_status === "audited",
    },
    technician: { id: String(job.assignedTechnician), name: names.get(String(job.assignedTechnician)) || "" },
    papers: papers.papersView(doc, view),
    accepted: doc?.accepted || null,
    tip: doc?.tip || 0,
    old_battery: doc?.old_battery || "",
    van_lot_id: doc?.van_lot_id ? String(doc.van_lot_id) : null,
    history: doc?.history || [],
    bill_lines: repairs.map((r) => ({
      id: String(r._id),
      name: r.name || r.description,
      cost: roundMoney((Number(r.cost) || 0) * (r.quantity || 1)),
      price: roundMoney((Number(r.price) || 0) * (r.quantity || 1)),
    })),
    cost_suggestions: suggestions,
    // Costs already on the job besides the bill, and where a battery's cost goes.
    extra_costs: roundMoney((costs?.finance_extra_costs || []).reduce((sum, row) => sum + (Number(row.amount) || 0), 0)),
    battery_cost_on: money.suggestCostTarget({ kind: "battery", total: 0 }, repairs),
    same_receipts: Object.fromEntries(same.filter(([, rows]) => rows.length)),
    van_batteries: stock.flatMap((row) => row.lots.filter((l) => l.left > 0).map((l) => ({ ...l, size: row.size, uses: undefined }))),
    money_requests: requests.map((r) => ({
      id: String(r._id),
      label: requestLabel(r.number),
      purpose: r.purpose,
      amount: r.amount_sent,
      day: r.sent_date,
      shop: r.shop || "",
      job_reference: r.job_reference || "",
    })),
    settlement_lines: line.map((l) => ({ type: l.type, amount: l.amount, own_money: l.own_money, in_settlement: Boolean(l.settlement_id) })),
    next_job_id: next ? String(next._id) : null,
  });
});

const answer = (doc, view, extra = {}) => ({
  job: view,
  papers: papers.papersView(doc, view),
  accepted: doc.accepted || null,
  ...extra,
});

const acceptHow = (how) =>
  handler(async (req, res) => {
    if (how === "office" && (await JobPapersSetting.findOne({}).select("office").lean())?.office === false) {
      throw refuse(409, "OFFICE_OFF", "Papers are not accepted at the office any more. The technician sends them in the app.");
    }
    const done = await accept({ jobId: req.params.jobId, how, input: req.body, by: who(req) });
    if (how === "office") {
      await tell.tellHandedIn({ technicianId: done.doc.technician_id, reference: done.view.reference, jobId: done.doc.job_id, req });
    }
    res.json(answer(done.doc, done.view, { settlement: done.settlement, warnings: done.warnings }));
  });

const postSendBack = handler(async (req, res) => {
  const done = await sendBack({ jobId: req.params.jobId, input: req.body, by: who(req) });
  const note = [...(req.body.papers || []), ...(req.body.receipts || [])].map((x) => x.note).find(Boolean) || "";
  await tell.tellSentBack({ technicianId: done.technicianId, jobId: done.doc.job_id, reference: done.view.reference, what: done.what, note, req });
  res.json(answer(done.doc, done.view));
});

const postReopen = handler(async (req, res) => {
  const done = await reopen({ jobId: req.params.jobId, by: who(req) });
  res.json(answer(done.doc, done.view));
});

/** POST jobs/:jobId/originals { received } : the paper itself is with finance. */
const postOriginals = handler(async (req, res) => {
  const { view, doc } = await loadJob(req.params.jobId);
  if (!doc) throw refuse(409, "NOT_SUBMITTED", "Nothing was sent for this job yet. Use Papers handed in at the office.");
  const received = req.body?.received !== false;
  const saved = await JobPapers.findOneAndUpdate(
    { _id: doc._id },
    {
      $set: {
        originals_received: received,
        originals_received_at: received ? new Date() : null,
        originals_received_by: received ? who(req) : "",
      },
      $push: { history: { at: new Date(), action: received ? "originals_received" : "originals_not_received", by: who(req) } },
    },
    { new: true, lean: true }
  );
  res.json(answer(saved, view));
});

const REMIND_AGAIN_MS = 60 * 60 * 1000;

/** POST jobs/:jobId/remind : at most once an hour per job. */
const postRemind = handler(async (req, res) => {
  const { job, view, doc } = await loadJob(req.params.jobId);
  if (!papers.NOT_IN.includes(job.papers_status || "")) throw refuse(409, "DONE", "The papers of this job are already in.");
  if (doc?.reminded_at && Date.now() - new Date(doc.reminded_at) < REMIND_AGAIN_MS) {
    throw refuse(409, "JUST_REMINDED", "The technician was reminded less than an hour ago.");
  }
  const at = new Date();
  await JobPapers.updateOne(
    { job_id: job._id },
    {
      $set: { reminded_at: at },
      $setOnInsert: { technician_id: job.assignedTechnician, status: "open", countryCode: job.countryCode || currentCountryCode() || "QA", revision: 0 },
    },
    { upsert: true }
  );
  await tell.tellReminder({ technicianId: job.assignedTechnician, count: 1, reference: view.reference, jobId: job._id, req });
  res.json({ reminded_at: at });
});

/** POST remind-all : one message to each technician with papers to send. */
const postRemindAll = handler(async (req, res) => {
  const setting = await papers.getSetting();
  if (!setting.enabled) throw refuse(409, "OFF", "Job submissions are switched off.");
  const partners = await papers.partnerDriverIds();
  const jobs = await Job.find(
    papers.needsPapersQuery(setting, { papers_status: { $in: [...papers.NOT_IN, null] }, assignedTechnician: { $ne: null, $nin: partners } })
  )
    .select("assignedTechnician job_reference")
    .limit(5000)
    .lean();
  const byTech = new Map();
  for (const job of jobs) {
    const key = String(job.assignedTechnician);
    byTech.set(key, [...(byTech.get(key) || []), job]);
  }
  for (const [technicianId, list] of byTech) {
    await tell.tellReminder({
      technicianId,
      count: list.length,
      reference: list.length === 1 ? papers.jobLabel(list[0]) : "",
      jobId: list.length === 1 ? list[0]._id : null,
      req,
    });
  }
  res.json({ technicians: byTech.size, jobs: jobs.length });
});

/** POST jobs/:jobId/photo (multipart photo, kind) : a scan of a paper handed in at the office. */
const postPhoto = handler(async (req, res) => {
  const { job } = await loadJob(req.params.jobId);
  if (!req.file?.buffer) throw refuse(400, "PHOTO_NEEDED", "Choose a photo or scan.");
  const kind = text(req.body?.kind, 20);
  const photo = await papers.savePhoto({
    technicianId: job.assignedTechnician,
    clientId: `office-${require("crypto").randomBytes(12).toString("hex")}`,
    kind,
    jobId: job._id,
    buffer: req.file.buffer,
  });
  res.status(201).json({ photo: { id: String(photo._id), kind } });
});

const getPhoto = handler(async (req, res) => {
  if (!isObjectId(String(req.params.id || ""))) throw refuse(404, "NOT_FOUND", "Photo not found.");
  await papers.sendPhoto(res, { _id: req.params.id });
});

// ------------------------------------------------------- van receipts --

async function vanReceiptRows(docs) {
  const names = await namesOf(docs.map((d) => d.technician_id));
  const requestIds = docs.map((d) => d.money_request_id).filter(Boolean);
  const [requests, lines] = await Promise.all([
    requestIds.length ? MoneyRequest.find({ _id: { $in: requestIds } }).select("number amount_sent").lean() : [],
    PaperMoneyLine.find({ receipt_id: { $in: docs.map((d) => d._id) } }).lean(),
  ]);
  const settlements = await TechnicianSettlement.find({ _id: { $in: lines.map((l) => l.settlement_id).filter(Boolean) } })
    .select("number")
    .lean();
  const numberOf = new Map(settlements.map((s) => [String(s._id), s.number]));
  const requestOf = new Map(requests.map((r) => [String(r._id), r]));
  const lineOf = new Map(lines.map((l) => [String(l.receipt_id), l]));
  return docs.map((doc) => {
    const request = doc.money_request_id ? requestOf.get(String(doc.money_request_id)) : null;
    const line = lineOf.get(String(doc._id));
    return {
      id: String(doc._id),
      technician: { id: String(doc.technician_id), name: names.get(String(doc.technician_id)) || "" },
      kind: doc.kind,
      photo_id: String(doc.photo_id),
      total: doc.total,
      total_source: doc.total_source,
      paid_with: doc.paid_with,
      shop: doc.shop,
      receipt_no: doc.receipt_no,
      date: doc.date,
      status: doc.status,
      sent_back: doc.sent_back || null,
      lines: doc.lines,
      batteries: doc.lines.reduce((n, l) => n + (l.quantity || 0), 0),
      money_request: request ? { id: String(request._id), label: requestLabel(request.number), amount: request.amount_sent } : null,
      left_over: request ? roundMoney((request.amount_sent || 0) - doc.total) : null,
      settlement: line ? { number: line.settlement_id ? numberOf.get(String(line.settlement_id)) || null : null } : null,
      originals_received: Boolean(doc.originals_received),
      counted_by: doc.counted_by,
      counted_at: doc.counted_at,
      sent_at: doc.createdAt,
      waiting_days: Math.max(0, Math.floor((Date.now() - new Date(doc.createdAt)) / 86400000)),
      revision: new Date(doc.updatedAt).getTime(),
    };
  });
}

const listVanReceipts = handler(async (req, res) => {
  const page = Math.max(1, Math.min(10000, parseInt(req.query.page, 10) || 1));
  const filter = {};
  if (["waiting", "counted", "sent_back"].includes(req.query.status)) filter.status = req.query.status;
  if (isObjectId(String(req.query.technician_id || ""))) filter.technician_id = String(req.query.technician_id);
  const [docs, total] = await Promise.all([
    VanReceipt.aggregate([
      { $match: { ...filter, ...(filter.technician_id ? { technician_id: new (require("mongoose").Types.ObjectId)(filter.technician_id) } : {}) } },
      { $addFields: { _order: { $cond: [{ $eq: ["$status", "waiting"] }, 0, 1] } } },
      { $sort: { _order: 1, createdAt: -1 } },
      { $skip: (page - 1) * PAGE },
      { $limit: PAGE },
    ]),
    VanReceipt.countDocuments(filter),
  ]);
  const rows = await vanReceiptRows(docs);
  await Promise.all(
    rows.map(async (row, i) => {
      if (row.status !== "waiting") return;
      row.same_receipts = await papers.findSameReceipts({ receipt: docs[i], technicianId: docs[i].technician_id, excludeId: docs[i]._id });
    })
  );
  res.json({ rows, total, page, limit: PAGE });
});

async function loadVanReceipt(id) {
  const doc = isObjectId(String(id || "")) ? await VanReceipt.findById(id).lean() : null;
  if (!doc) throw refuse(404, "NOT_FOUND", "Van receipt not found.");
  return doc;
}

const getVanReceipt = handler(async (req, res) => {
  const doc = await loadVanReceipt(req.params.id);
  const [row] = await vanReceiptRows([doc]);
  const [same, requests] = await Promise.all([
    papers.findSameReceipts({ receipt: doc, technicianId: doc.technician_id, excludeId: doc._id }),
    MoneyRequest.find({ technician_id: doc.technician_id, status: "sent" }).sort({ sent_at: -1 }).limit(10)
      .select("number purpose amount_sent sent_date shop").lean(),
  ]);
  res.json({
    receipt: row,
    same_receipts: same,
    money_requests: requests.map((r) => ({ id: String(r._id), label: requestLabel(r.number), purpose: r.purpose, amount: r.amount_sent, day: r.sent_date, shop: r.shop || "" })),
  });
});

/**
 * POST van-receipts/:id/count { kind, total, shop, receipt_no, date,
 *   paid_with, lines: [{size, quantity, unit_cost}], money_request_id,
 *   same_receipt_note, originals_received }
 */
const countVanReceipt = handler(async (req, res) => {
  const doc = await loadVanReceipt(req.params.id);
  if (doc.status === "counted") throw refuse(409, "DONE", "This receipt is already counted.");
  const body = req.body || {};
  const kind = body.kind === undefined ? doc.kind : body.kind;
  if (!VanReceipt.VAN_RECEIPT_KINDS.includes(kind)) throw refuse(400, "BAD_KIND", "Choose what was bought.");
  const total = body.total === undefined ? doc.total : papers.parseAmount(body.total);
  if (total === null) throw refuse(400, "BAD_TOTAL", "Enter the total on the receipt.");
  const paidWith = body.paid_with === undefined ? doc.paid_with : body.paid_with;
  if (!JobPapers.PAID_WITH.includes(paidWith)) throw refuse(400, "BAD_MONEY", "Say whose money was used.");
  if (body.date && !papers.isDay(body.date)) throw refuse(400, "BAD_DATE", "The date on the receipt is not a real day.");
  let lines = [];
  if (kind === "batteries") {
    lines = (Array.isArray(body.lines) ? body.lines : []).map(batteries.parseLine);
    if (!lines.length) throw refuse(400, "NO_BATTERIES", "Say which batteries were bought.");
    const sum = roundMoney(lines.reduce((n, l) => n + l.quantity * l.unit_cost, 0));
    if (Math.abs(sum - total) > 0.05) {
      throw refuse(400, "NOT_THE_TOTAL", `The batteries add up to ${sum.toFixed(2)}, and the receipt says ${total.toFixed(2)}.`, { sum });
    }
    // Two rows of the same battery at the same price are one row.
    const merged = new Map();
    for (const l of lines) {
      const key = `${l.size}|${l.unit_cost}`;
      merged.set(key, merged.has(key) ? { ...l, quantity: merged.get(key).quantity + l.quantity } : l);
    }
    lines = [...merged.values()];
  }
  let requestId = null;
  if (paidWith === "company" && isObjectId(String(body.money_request_id || ""))) {
    const ok = await MoneyRequest.exists({ _id: body.money_request_id, technician_id: doc.technician_id, status: "sent" });
    if (!ok) throw refuse(400, "BAD_REQUEST", "Choose a money request that was sent to this technician.");
    requestId = String(body.money_request_id);
  }
  const next = {
    kind,
    total,
    paid_with: paidWith,
    shop: body.shop === undefined ? doc.shop : text(body.shop, 120),
    receipt_no: body.receipt_no === undefined ? doc.receipt_no : text(body.receipt_no, 60),
    date: body.date === undefined ? doc.date : body.date,
  };
  const note = text(body.same_receipt_note, 300);
  if (!note) {
    const same = (await papers.findSameReceipts({ receipt: { ...doc, ...next }, technicianId: doc.technician_id, excludeId: doc._id })).filter(
      (row) => row.reason !== "same_day_and_shop"
    );
    if (same.length) throw refuse(409, "SAME_RECEIPT", "This receipt looks like one that is already here.", { same });
  }
  const now = new Date();
  const saved = await VanReceipt.findOneAndUpdate(
    { _id: doc._id, status: { $ne: "counted" }, updatedAt: doc.updatedAt },
    {
      $set: {
        ...next,
        lines,
        money_request_id: requestId,
        same_receipt_note: note,
        status: "counted",
        sent_back: null,
        counted_by: who(req),
        counted_at: now,
        originals_received: body.originals_received === true,
      },
    },
    { new: true, lean: true, runValidators: true }
  );
  if (!saved) throw refuse(409, "CHANGED", "This receipt was just changed. Reload it and try again.");
  if (lines.length) await batteries.addLots({ technicianId: doc.technician_id, lines, receipt: saved, by: who(req) });
  const booked = await money.bookReceipt({
    source: "van",
    receiptId: saved._id,
    technicianId: saved.technician_id,
    receipt: saved,
    date: papers.dayOf(saved.createdAt),
  });
  const [row] = await vanReceiptRows([saved]);
  res.json({ receipt: row, settlement: booked?.settlement || null });
});

const sendBackVanReceipt = handler(async (req, res) => {
  const doc = await loadVanReceipt(req.params.id);
  if (doc.status !== "waiting") throw refuse(409, "DONE", "Only a receipt that is waiting can be sent back.");
  if (!JobPapers.SEND_BACK_REASONS.includes(req.body?.reason)) throw refuse(400, "REASON_NEEDED", "Say why it goes back.");
  const note = text(req.body.note, 300);
  const saved = await VanReceipt.findOneAndUpdate(
    { _id: doc._id, status: "waiting" },
    { $set: { status: "sent_back", sent_back: { reason: req.body.reason, note, by: who(req), at: new Date() } } },
    { new: true, lean: true, runValidators: true }
  );
  if (!saved) throw refuse(409, "CHANGED", "This receipt was just changed. Reload it and try again.");
  await tell.tellVanReceiptBack({ technicianId: doc.technician_id, receiptId: doc._id, total: doc.total, reason: req.body.reason, note, req });
  const [row] = await vanReceiptRows([saved]);
  res.json({ receipt: row });
});

// ------------------------------------------------------ van batteries --

const listVanBatteries = handler(async (req, res) => {
  const [rows, techs] = await Promise.all([
    batteries.stock(),
    Technician.find({ isActive: true, applicationStatus: "Approved", partner_vendor_id: null }).select("firstName lastName").sort({ firstName: 1 }).lean(),
  ]);
  const names = await namesOf(rows.map((r) => r.technician_id));
  const withName = rows
    .map((r) => ({ ...r, technician: { id: r.technician_id, name: names.get(r.technician_id) || "" } }))
    .filter((r) => r.expected > 0 || r.missing.length || r.used > 0)
    .sort((a, b) => a.technician.name.localeCompare(b.technician.name) || a.size.localeCompare(b.size));
  const have = new Set(withName.map((r) => r.technician_id));
  res.json({
    rows: withName,
    total: withName.reduce((n, r) => n + r.expected, 0),
    value: roundMoney(withName.reduce((n, r) => n + r.value, 0)),
    missing: withName.reduce((n, r) => n + r.missing.filter((m) => m.status === "open").reduce((k, m) => k + m.quantity, 0), 0),
    not_counted_yet: techs
      .filter((t) => !have.has(String(t._id)))
      .map((t) => ({ id: String(t._id), name: `${t.firstName || ""} ${t.lastName || ""}`.trim() })),
    currency: currentCurrency("QAR"),
  });
});

/** POST van-batteries { technician_id, size, quantity, unit_cost, note } : the first count, or batteries found. */
const addVanBatteries = handler(async (req, res) => {
  const tech = await ownTechnician(req.body?.technician_id);
  const line = batteries.parseLine(req.body);
  const [lot] = await batteries.addLots({
    technicianId: tech._id,
    lines: [line],
    note: text(req.body?.note, 300) || "Counted by finance",
    by: who(req),
  });
  res.status(201).json({ lot: { id: String(lot._id), size: lot.size, left: lot.left, unit_cost: lot.unit_cost } });
});

const countVanBatteries = handler(async (req, res) => {
  const tech = await ownTechnician(req.body?.technician_id);
  const done = await batteries.count({ technicianId: tech._id, size: req.body?.size, counted: Number(req.body?.counted), by: who(req) });
  res.json(done);
});

/** POST van-batteries/missing/:id { action: charge|found|not_charge, reason } */
const resolveMissingBattery = handler(async (req, res) => {
  if (!isObjectId(String(req.params.id || ""))) throw refuse(404, "NOT_FOUND", "Not found.");
  const row = await batteries.resolveMissing({ id: req.params.id, action: req.body?.action, reason: req.body?.reason, by: who(req) });
  if (row.status === "charged") {
    await tell.tellMissingBattery({ technicianId: row.technician_id, value: row.value, size: row.size, quantity: row.quantity, req });
  }
  res.json({ status: row.status });
});

// ---------------------------------------------------- skipped numbers --

const listSkipped = handler(async (req, res) => {
  const setting = await papers.getSetting();
  const rows = await skipped.findSkipped(setting);
  const names = await namesOf(rows.map((r) => r.technician_id));
  res.json({
    rows: rows.slice(0, 300).map((r) => ({ ...r, technician: { id: r.technician_id, name: names.get(r.technician_id) || "" } })),
    open: rows.filter((r) => !r.closed).length,
  });
});

const numberOf = (raw) => {
  const number = Number(raw);
  if (!Number.isInteger(number) || number < 0) throw refuse(400, "BAD_NUMBER", "That is not a job card number.");
  return number;
};

async function skippedOf(req) {
  const tech = await ownTechnician(req.body?.technician_id);
  const number = numberOf(req.params.number);
  const setting = await papers.getSetting();
  const gap = (await skipped.findSkipped(setting, { technicianId: tech._id })).find((g) => g.number === number);
  if (!gap) throw refuse(404, "NOT_FOUND", "That number is not missing any more.");
  return { tech, number, gap };
}

const askSkipped = handler(async (req, res) => {
  const { tech, number, gap } = await skippedOf(req);
  if (gap.asked_at && Date.now() - new Date(gap.asked_at) < REMIND_AGAIN_MS) {
    throw refuse(409, "JUST_REMINDED", "The technician was asked less than an hour ago.");
  }
  await skipped.ask({ technicianId: tech._id, number, by: who(req) });
  await tell.tellSkippedNumber({ technicianId: tech._id, number, req });
  res.json({ asked: true });
});

const closeSkipped = handler(async (req, res) => {
  const { tech, number } = await skippedOf(req);
  await skipped.close({ technicianId: tech._id, number, answer: req.body?.answer, note: req.body?.note, by: who(req) });
  res.json({ closed: true });
});

// --------------------------------------------------------- settlement --

/** GET settlements/:id : what stops this settlement closing, and what the papers added. */
const settlementPapers = handler(async (req, res) => {
  const doc = isObjectId(String(req.params.id || "")) ? await TechnicianSettlement.findById(req.params.id).lean() : null;
  if (!doc) throw refuse(404, "NOT_FOUND", "Settlement not found.");
  const ready = await papers.readinessForSettlement(doc);
  if (!ready.enabled) return res.json({ enabled: false });
  const [lines, vanWaiting] = await Promise.all([
    PaperMoneyLine.find({ settlement_id: doc._id }).sort({ createdAt: 1 }).lean(),
    VanReceipt.countDocuments({ technician_id: doc.technician_id, status: "waiting" }),
  ]);
  const jobs = await Job.find({ _id: { $in: lines.map((l) => l.job_id).filter(Boolean) } }).select("job_reference").lean();
  const refOf = new Map(jobs.map((j) => [String(j._id), papers.jobLabel(j)]));
  const tips = doc.jobs.filter((j) => j.tip > 0);
  res.json({
    ...ready,
    van_receipts_waiting: vanWaiting,
    added: lines.map((l) => ({
      id: String(l._id),
      type: l.type,
      amount: l.amount,
      note: l.note,
      own_money: l.own_money,
      job_reference: l.job_id ? refOf.get(String(l.job_id)) || "" : "",
    })),
    tips: { jobs: tips.length, amount: roundMoney(tips.reduce((n, j) => n + j.tip, 0)) },
  });
});

module.exports = {
  getSettings,
  putSettings,
  counts,
  listJobs,
  getJob,
  acceptJob: acceptHow("checked"),
  acceptOffice: acceptHow("office"),
  acceptWithout: acceptHow("without"),
  postSendBack,
  postReopen,
  postOriginals,
  postRemind,
  postRemindAll,
  postPhoto,
  getPhoto,
  listVanReceipts,
  getVanReceipt,
  countVanReceipt,
  sendBackVanReceipt,
  listVanBatteries,
  addVanBatteries,
  countVanBatteries,
  resolveMissingBattery,
  listSkipped,
  askSkipped,
  closeSkipped,
  settlementPapers,
};
