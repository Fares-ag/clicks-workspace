/**
 * Technician app: the papers of completed jobs, van receipts, and job card
 * numbers finance asks about. See docs/specs/job-papers.md.
 *
 * The phone keeps everything until the server has it and sends it again on a
 * bad connection, so every save here can be repeated without harm.
 */
const Job = require("../../../clicks-shared/models/Job");
const JobPapers = require("../../../clicks-shared/models/JobPapers");
const JobPapersSetting = require("../../../clicks-shared/models/JobPapersSetting");
const PaperPhoto = require("../../../clicks-shared/models/PaperPhoto");
const SkippedJobNumber = require("../../../clicks-shared/models/SkippedJobNumber");
const Technician = require("../../../clicks-shared/models/Technician");
const VanReceipt = require("../../../clicks-shared/models/VanReceipt");
const papers = require("../../../clicks-shared/services/jobPapers");
const { currentCurrency } = require("../../../clicks-shared/utils/countryContext");
const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");

const { refuse, isObjectId, text } = papers;
const LIST_LIMIT = 30;

const handler = (fn) => async (req, res) => {
  try {
    await papers.ensurePapersIndexes();
    await fn(req, res);
  } catch (err) {
    if (err instanceof papers.PapersRefusal) {
      // A photo the storage could not give (503) is our fault, not a refusal.
      if (err.status >= 500) captureHandledError(err, req);
      return res.status(err.status).json({ code: err.code, message: err.message, error: err.message, ...err.extra });
    }
    captureHandledError(err, req);
    return res.status(500).json({ code: "SERVER_ERROR", message: "Something went wrong. Try again.", error: err.message });
  }
};

/** Papers are asked of our own technicians, in a country that switched them on. */
async function settingFor(req) {
  const [setting, technician] = await Promise.all([
    papers.getSetting(),
    Technician.findById(req.user.id).select("partner_vendor_id app_language").lean(),
  ]);
  return { setting: technician?.partner_vendor_id ? { ...setting, enabled: false } : setting, technician };
}

const mine = (req, setting, extra) => papers.needsPapersQuery(setting, { assignedTechnician: req.user.id, ...extra });

const TABS = {
  to_submit: { papers_status: { $in: ["", "open", null] } },
  sent_back: { papers_status: "sent_back" },
  submitted: { papers_status: { $in: ["submitted", "accepted"] } },
};

async function tabCounts(req, setting) {
  const [toSubmit, sentBack, vanBack, originals] = await Promise.all([
    Job.countDocuments(mine(req, setting, TABS.to_submit)),
    Job.countDocuments(mine(req, setting, TABS.sent_back)),
    VanReceipt.countDocuments({ technician_id: req.user.id, status: "sent_back" }),
    JobPapers.countDocuments({ technician_id: req.user.id, status: { $in: ["submitted", "accepted"] }, originals_received: false }),
  ]);
  return { to_submit: toSubmit, sent_back: sentBack + vanBack, originals_to_hand_over: originals };
}

/** The language the app is in, kept so pushes match it. */
async function rememberLanguage(req, technician) {
  const language = String(req.headers["x-app-language"] || "").slice(0, 2).toLowerCase();
  if (!["en", "ar"].includes(language) || technician?.app_language === language) return;
  await Technician.updateOne({ _id: req.user.id }, { $set: { app_language: language } });
}

/** GET papers/summary : the Home card, and whether any of this shows at all. */
const summary = handler(async (req, res) => {
  const { setting, technician } = await settingFor(req);
  rememberLanguage(req, technician).catch(() => {});
  const row = await JobPapersSetting.findOne({}).select("salary_advance").lean();
  const advance = Boolean(row?.salary_advance) && papers.papersAllowedHere() && !technician?.partner_vendor_id;
  if (!setting.enabled) return res.json({ enabled: false, salary_advance: advance, to_submit: 0, sent_back: 0, oldest: null, questions: 0 });
  const [counts, oldest, questions] = await Promise.all([
    tabCounts(req, setting),
    Job.findOne(mine(req, setting, TABS.to_submit)).sort({ completed_at: 1 }).select("completed_at").lean(),
    openQuestions(req),
  ]);
  res.json({
    enabled: true,
    salary_advance: advance,
    ...counts,
    oldest: oldest?.completed_at || null,
    start_day: setting.start_day,
    questions: questions.length,
  });
});

/** GET papers/jobs?tab=to_submit|sent_back|submitted&page= : newest first. */
const listJobs = handler(async (req, res) => {
  const { setting } = await settingFor(req);
  if (!setting.enabled) return res.json({ enabled: false, jobs: [], counts: { to_submit: 0, sent_back: 0, originals_to_hand_over: 0 } });
  const tab = TABS[req.query.tab] ? req.query.tab : "to_submit";
  const page = Math.max(1, Math.min(1000, parseInt(req.query.page, 10) || 1));
  const filter = mine(req, setting, TABS[tab]);
  const [jobs, counts, total] = await Promise.all([
    Job.find(filter).select(papers.JOB_FIELDS).sort({ completed_at: -1, _id: -1 }).skip((page - 1) * LIST_LIMIT).limit(LIST_LIMIT).lean(),
    tabCounts(req, setting),
    Job.countDocuments(filter),
  ]);
  const [repairs, docs] = await Promise.all([
    papers.repairsByJobFor(jobs),
    JobPapers.find({ job_id: { $in: jobs.map((j) => j._id) } }).lean(),
  ]);
  const byJob = new Map(docs.map((d) => [String(d.job_id), d]));
  res.json({
    enabled: true,
    jobs: jobs.map((job) => {
      const view = papers.jobView(job, repairs.get(String(job._id)) || []);
      return { job: view, papers: papers.papersView(byJob.get(String(job._id)), view) };
    }),
    counts,
    total,
    page,
  });
});

async function ownJob(req) {
  const id = String(req.params.jobId || "");
  const job = isObjectId(id) ? await Job.findOne({ _id: id, assignedTechnician: req.user.id }).select(papers.JOB_FIELDS).lean() : null;
  if (!job) throw refuse(404, "NOT_FOUND", "Job not found.");
  return job;
}

/** GET papers/jobs/:jobId : `needed` false for a job without papers (free, a package, cancelled). */
const getJob = handler(async (req, res) => {
  const { setting } = await settingFor(req);
  const job = await ownJob(req);
  const repairs = (await papers.repairsByJobFor([job])).get(String(job._id)) || [];
  const view = papers.jobView(job, repairs);
  const doc = await JobPapers.findOne({ job_id: job._id }).lean();
  res.json({ enabled: setting.enabled, needed: papers.needsPapers(job, setting, view.total), job: view, papers: papers.papersView(doc, view) });
});

/** PUT papers/jobs/:jobId : the whole state as the phone has it. */
const saveJob = handler(async (req, res) => {
  const { setting } = await settingFor(req);
  if (!setting.enabled) throw refuse(409, "OFF", "Job submissions are switched off.");
  const job = await ownJob(req);
  const { doc, view } = await papers.saveByTechnician({ job, technicianId: req.user.id, body: req.body, setting });
  const next = req.body?.submit === true
    ? await Job.findOne(mine(req, setting, { ...TABS.to_submit, _id: { $ne: job._id } })).select(papers.JOB_FIELDS).sort({ completed_at: -1 }).lean()
    : null;
  res.json({
    job: view,
    papers: papers.papersView(doc, view),
    // "Next job: 4823, Fuel": the Done screen goes straight on.
    next: next ? { id: String(next._id), reference: papers.jobLabel(next), service: next.jobType || next.issue || "" } : null,
    counts: await tabCounts(req, setting),
  });
});

/** POST papers/photos : multipart photo, client_id, kind, job_id. */
const uploadPhoto = handler(async (req, res) => {
  const { setting } = await settingFor(req);
  if (!setting.enabled) throw refuse(409, "OFF", "Job submissions are switched off.");
  if (!req.file?.buffer) throw refuse(400, "PHOTO_NEEDED", "Take the photo again.");
  let jobId = null;
  if (req.body?.job_id) {
    const job = isObjectId(String(req.body.job_id))
      ? await Job.findOne({ _id: req.body.job_id, assignedTechnician: req.user.id }).select("_id").lean()
      : null;
    if (!job) throw refuse(404, "NOT_FOUND", "Job not found.");
    jobId = job._id;
  }
  const photo = await papers.savePhoto({
    technicianId: req.user.id,
    clientId: text(req.body?.client_id, 64),
    kind: text(req.body?.kind, 20),
    jobId,
    buffer: req.file.buffer,
  });
  res.status(201).json({ photo: { client_id: photo.client_id, kind: photo.kind, size: photo.size } });
});

const getPhoto = handler(async (req, res) => {
  const id = String(req.params.clientId || "");
  if (!papers.CLIENT_ID_RE.test(id)) throw refuse(404, "NOT_FOUND", "Photo not found.");
  await papers.sendPhoto(res, { technician_id: req.user.id, client_id: id });
});

// ------------------------------------------------------- van receipts --

const vanView = (doc) => ({
  id: String(doc._id),
  client_id: doc.client_id,
  kind: doc.kind,
  photo: doc.photo_client_id,
  total: doc.total,
  currency: currentCurrency("QAR"),
  paid_with: doc.paid_with,
  status: doc.status,
  sent_back: doc.sent_back ? { reason: doc.sent_back.reason, note: doc.sent_back.note || "", at: doc.sent_back.at } : null,
  sent_at: doc.createdAt,
});

const listVanReceipts = handler(async (req, res) => {
  const docs = await VanReceipt.find({ technician_id: req.user.id }).sort({ createdAt: -1 }).limit(50).lean();
  res.json({ receipts: docs.map(vanView) });
});

async function ownPhoto(req, clientId) {
  const photo = await PaperPhoto.findOne({ technician_id: req.user.id, client_id: clientId }).select("_id client_id").lean();
  if (!photo) throw refuse(409, "PHOTO_NOT_HERE", "The photo has not arrived yet. Send it again.", { photos: [clientId] });
  return photo;
}

/** POST papers/van-receipts { client_id, kind, photo, total, total_source, paid_with, shop, receipt_no, date } */
const createVanReceipt = handler(async (req, res) => {
  const { setting } = await settingFor(req);
  if (!setting.enabled) throw refuse(409, "OFF", "Job submissions are switched off.");
  const body = req.body || {};
  const clientId = text(body.client_id, 64);
  if (!papers.CLIENT_ID_RE.test(clientId)) throw refuse(400, "BAD_ID", "The receipt has no id.");
  const existing = await VanReceipt.findOne({ technician_id: req.user.id, client_id: clientId }).lean();
  if (existing) return res.json({ receipt: vanView(existing) });
  if (!VanReceipt.VAN_RECEIPT_KINDS.includes(body.kind)) throw refuse(400, "BAD_KIND", "Choose what you bought.");
  const total = papers.parseAmount(body.total);
  if (total === null) throw refuse(400, "BAD_TOTAL", "Enter the total on the receipt.");
  const photo = await ownPhoto(req, text(body.photo, 64));
  const technician = await Technician.findById(req.user.id).select("countryCode").lean();
  let doc;
  try {
    doc = (
      await VanReceipt.create({
        client_id: clientId,
        technician_id: req.user.id,
        kind: body.kind,
        photo_id: photo._id,
        photo_client_id: photo.client_id,
        total,
        total_source: body.total_source === "read" ? "read" : "typed",
        paid_with: JobPapers.PAID_WITH.includes(body.paid_with) ? body.paid_with : "customer_cash",
        shop: text(body.shop, 120),
        receipt_no: text(body.receipt_no, 60),
        date: papers.isDay(body.date) ? body.date : "",
        ...(technician?.countryCode ? { countryCode: technician.countryCode } : {}),
      })
    ).toObject();
  } catch (err) {
    if (err?.code !== 11000) throw err;
    doc = await VanReceipt.findOne({ technician_id: req.user.id, client_id: clientId }).lean();
  }
  res.status(201).json({ receipt: vanView(doc) });
});

/** POST papers/van-receipts/:id/photo { photo, total } : sent back, photographed again. */
const resendVanReceipt = handler(async (req, res) => {
  const id = String(req.params.id || "");
  const doc = isObjectId(id) ? await VanReceipt.findOne({ _id: id, technician_id: req.user.id }).lean() : null;
  if (!doc) throw refuse(404, "NOT_FOUND", "Van receipt not found.");
  const name = text(req.body?.photo, 64);
  // The same answer sent twice.
  if (doc.status !== "sent_back") {
    if (doc.photo_client_id === name) return res.json({ receipt: vanView(doc) });
    throw refuse(409, "DONE", "Finance has already checked this receipt.");
  }
  if (name === doc.photo_client_id) throw refuse(400, "TAKE_AGAIN", "Take the photo again first.");
  const photo = await ownPhoto(req, name);
  const total = req.body?.total === undefined ? doc.total : papers.parseAmount(req.body.total);
  if (total === null) throw refuse(400, "BAD_TOTAL", "Enter the total on the receipt.");
  const saved = await VanReceipt.findOneAndUpdate(
    { _id: doc._id, status: "sent_back" },
    { $set: { photo_id: photo._id, photo_client_id: photo.client_id, total, status: "waiting", sent_back: null } },
    { new: true, lean: true }
  );
  res.json({ receipt: vanView(saved || doc) });
});

// ---------------------------------------- job card numbers asked about --

async function openQuestions(req) {
  const rows = await SkippedJobNumber.find({
    technician_id: req.user.id,
    asked_at: { $ne: null },
    closed: false,
    answered_by_technician: false,
  })
    .sort({ number: 1 })
    .limit(50)
    .lean();
  if (!rows.length) return [];
  // A number that came in since it was asked about needs no answer.
  const used = new Set(
    await Job.find({ job_reference: { $in: rows.map((r) => String(r.number)) }, job_status: { $ne: "cancelled" } }).distinct("job_reference")
  );
  return rows.filter((r) => !used.has(String(r.number))).map((r) => ({ number: r.number, asked_at: r.asked_at }));
}

const listQuestions = handler(async (req, res) => {
  res.json({ questions: await openQuestions(req) });
});

const answerQuestion = handler(async (req, res) => {
  const number = Number(req.params.number);
  if (!Number.isInteger(number)) throw refuse(404, "NOT_FOUND", "That number is not asked about.");
  if (!SkippedJobNumber.SKIPPED_NUMBER_ANSWERS.includes(req.body?.answer)) throw refuse(400, "BAD_ANSWER", "Choose what happened.");
  const saved = await SkippedJobNumber.findOneAndUpdate(
    { technician_id: req.user.id, number, asked_at: { $ne: null }, closed: false },
    { $set: { answer: req.body.answer, note: text(req.body.note, 300), answered_by_technician: true, answered_by: "technician", answered_at: new Date() } },
    { new: true, lean: true }
  );
  if (!saved) throw refuse(404, "NOT_FOUND", "That number is not asked about any more.");
  res.json({ questions: await openQuestions(req) });
});

module.exports = {
  summary,
  listJobs,
  getJob,
  saveJob,
  uploadPhoto,
  getPhoto,
  listVanReceipts,
  createVanReceipt,
  resendVanReceipt,
  listQuestions,
  answerQuestion,
};
