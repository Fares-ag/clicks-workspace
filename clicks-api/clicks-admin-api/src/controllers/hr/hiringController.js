/**
 * Hiring: openings, applicants and their first-day checklist.
 *
 * Technicians who sign up in the technician app and are waiting for approval
 * show here by themselves. HR does not approve the app account (the admin
 * portal does); HR runs the interview, the offer and the onboarding, and
 * opens the staff file when the person starts.
 */
const { HrOpening, HrApplicant, HrEmployee, HrFile, Technician } = require("../../../../clicks-shared/models");
const { APPLICANT_STAGES } = require("../../../../clicks-shared/models/HrApplicant");
const { str, num, objectId } = require("../../../../clicks-shared/utils/coerce");
const { seesPay, hrRoleOf } = require("../../middleware/authenticateHr");
const { handler, refuse, audit, actorName, cc, dayOf, isDay, fromDay } = require("../../services/hr/common");
const staff = require("../../services/hr/staff");

const text = (value, maxLength = 200) => str(value, { maxLength }).trim();

const ONBOARDING = {
  technician: [
    { key: "contract", label: "Contract signed" },
    { key: "documents", label: "QID, passport and licence scans on file" },
    { key: "medical", label: "Medical fitness done" },
    { key: "bank", label: "Bank account on file" },
    { key: "uniform", label: "Uniform, tools and phone given" },
    { key: "van", label: "Van assigned" },
    { key: "app", label: "Technician app account approved" },
  ],
  office: [
    { key: "contract", label: "Contract signed" },
    { key: "documents", label: "QID and passport scans on file" },
    { key: "medical", label: "Medical fitness done" },
    { key: "bank", label: "Bank account on file" },
    { key: "equipment", label: "Laptop and phone given" },
    { key: "logins", label: "Logins created" },
    { key: "induction", label: "First-day induction done" },
  ],
};

const checklistFor = (kind) => (ONBOARDING[kind] || ONBOARDING.office).map((step) => ({ ...step, done: false }));

/** Technician sign-ups waiting for approval become applicants, once each. */
async function pullAppSignUps() {
  const [pending, known] = await Promise.all([
    Technician.find({ applicationStatus: "Pending" }).select("firstName lastName phone email createdAt").lean(),
    HrApplicant.find({ technician: { $ne: null } }).select("technician").lean(),
  ]);
  const have = new Set(known.map((a) => String(a.technician)));
  for (const t of pending) {
    if (have.has(String(t._id))) continue;
    try {
      await HrApplicant.create({
        countryCode: cc(),
        kind: "technician",
        role: "Technician",
        name: [t.firstName, t.lastName].filter(Boolean).join(" ").trim() || "Technician",
        phone: t.phone || "",
        email: t.email || "",
        source: "technician_app",
        technician: t._id,
        stageAt: t.createdAt || new Date(),
        createdAt: t.createdAt || new Date(),
      });
    } catch (err) {
      if (err?.code !== 11000) throw err;
    }
  }
}

function card(applicant, { pay = false, appStatus = "" } = {}) {
  const done = applicant.onboarding.filter((s) => s.done).length;
  return {
    id: String(applicant._id),
    name: applicant.name,
    role: applicant.role,
    kind: applicant.kind,
    phone: applicant.phone,
    email: applicant.email,
    nationality: applicant.nationality,
    source: applicant.source,
    app_status: appStatus,
    stage: applicant.stage,
    stage_at: applicant.stageAt,
    added_at: applicant.createdAt,
    expected_start: dayOf(applicant.expectedStart),
    opening_id: applicant.opening ? String(applicant.opening) : null,
    has_cv: Boolean(applicant.cv),
    cv: applicant.cv ? String(applicant.cv) : null,
    notes: applicant.notes.map((n) => ({ text: n.text, by: n.by, at: n.at })),
    onboarding: applicant.onboarding.map((s) => ({ key: s.key, label: s.label, done: s.done, by: s.doneBy })),
    onboarding_done: done,
    onboarding_total: applicant.onboarding.length,
    employee_id: applicant.employee ? String(applicant.employee) : null,
    ...(pay ? { offer: { basic: applicant.offer?.basic || 0, allowances: applicant.offer?.allowances || 0 } } : {}),
  };
}

const withOffer = (req, query) => (seesPay(req) ? query.select("+offer.basic +offer.allowances") : query);

/** GET /hiring */
const board = handler(async (req, res) => {
  await pullAppSignUps();
  const [openings, applicants] = await Promise.all([
    (seesPay(req) ? HrOpening.find({}).select("+salaryFrom +salaryTo") : HrOpening.find({}))
      .sort({ status: 1, createdAt: -1 })
      .lean(),
    // People who started or were turned down more than 60 days ago drop off the board.
    withOffer(
      req,
      HrApplicant.find({
        $or: [
          { stage: { $in: ["applied", "interview", "offer", "accepted"] }, employee: null },
          { stageAt: { $gte: new Date(Date.now() - 60 * 24 * 3600 * 1000) } },
        ],
      })
    ).sort({ stageAt: -1 }),
  ]);
  const technicianIds = applicants.filter((a) => a.technician).map((a) => a.technician);
  const technicians = technicianIds.length
    ? await Technician.find({ _id: { $in: technicianIds } }).select("applicationStatus").lean()
    : [];
  const statusOf = new Map(technicians.map((t) => [String(t._id), t.applicationStatus]));
  const filled = new Map();
  for (const a of applicants) {
    if (a.opening && a.stage === "accepted") filled.set(String(a.opening), (filled.get(String(a.opening)) || 0) + 1);
  }
  res.json({
    stages: APPLICANT_STAGES,
    openings: openings.map((o) => ({
      id: String(o._id),
      title: o.title,
      team: o.team,
      kind: o.kind,
      seats: o.seats,
      filled: filled.get(String(o._id)) || 0,
      status: o.status,
      note: o.note,
      ...(seesPay(req) ? { salary_from: o.salaryFrom || 0, salary_to: o.salaryTo || 0 } : {}),
    })),
    applicants: applicants.map((a) => card(a, { pay: seesPay(req), appStatus: statusOf.get(String(a.technician)) || "" })),
    can_see_pay: seesPay(req),
  });
});

/** The salary range of an opening, which only an HR manager sets. */
function salaryRange(req) {
  const given = req.body?.salary_from !== undefined || req.body?.salary_to !== undefined;
  if (!given) return null;
  if (hrRoleOf(req) !== "manager") throw refuse(403, "NOT_ALLOWED", "Only an HR manager sets the salary range");
  const from = num(req.body?.salary_from, { min: 0, max: 10_000_000 }) || 0;
  const to = num(req.body?.salary_to, { min: 0, max: 10_000_000 }) || 0;
  if (from && to && to < from) throw refuse(400, "BAD_RANGE", "The top of the salary range is below the bottom");
  return { salaryFrom: from, salaryTo: to };
}

/** POST /hiring/openings */
const createOpening = handler(async (req, res) => {
  const title = text(req.body?.title, 120);
  if (!title) throw refuse(400, "MISSING", "Give the job a title");
  const range = salaryRange(req);
  const opening = await HrOpening.create({
    countryCode: cc(),
    title,
    ...(range || {}),
    team: text(req.body?.team, 80),
    kind: req.body?.kind === "technician" ? "technician" : "office",
    seats: num(req.body?.seats, { min: 1, max: 500, integer: true }) || 1,
    note: text(req.body?.note, 500),
  });
  await audit(req, "opening.created", { subject: title });
  res.status(201).json({ id: String(opening._id) });
});

/** PATCH /hiring/openings/:id */
const updateOpening = handler(async (req, res) => {
  const opening = objectId(req.params.id) ? await HrOpening.findById(req.params.id) : null;
  if (!opening) throw refuse(404, "NOT_FOUND", "That opening was not found");
  if (req.body?.title !== undefined) opening.title = text(req.body.title, 120) || opening.title;
  if (req.body?.team !== undefined) opening.team = text(req.body.team, 80);
  if (req.body?.note !== undefined) opening.note = text(req.body.note, 500);
  if (req.body?.seats !== undefined) opening.seats = num(req.body.seats, { min: 1, max: 500, integer: true }) || opening.seats;
  if (["open", "closed"].includes(req.body?.status)) opening.status = req.body.status;
  const range = salaryRange(req);
  if (range) opening.set(range);
  await opening.save();
  await audit(req, "opening.updated", { subject: opening.title, detail: { status: opening.status } });
  res.json({ ok: true });
});

async function loadApplicant(req, id) {
  const applicant = objectId(id) ? await withOffer(req, HrApplicant.findById(id)) : null;
  if (!applicant) throw refuse(404, "NOT_FOUND", "That applicant was not found");
  return applicant;
}

/** POST /hiring/applicants (form: name, role, kind, phone, email, nationality, opening_id, note, cv) */
const createApplicant = handler(async (req, res) => {
  const name = text(req.body?.name, 120);
  if (!name) throw refuse(400, "MISSING", "A name is needed");
  const opening = objectId(req.body?.opening_id) ? await HrOpening.findById(req.body.opening_id).lean() : null;
  const kind = opening?.kind || (req.body?.kind === "technician" ? "technician" : "office");
  const applicant = new HrApplicant({
    countryCode: cc(),
    name,
    kind,
    role: text(req.body?.role, 120) || opening?.title || "",
    opening: opening?._id || null,
    phone: text(req.body?.phone, 40),
    email: text(req.body?.email, 254).toLowerCase(),
    nationality: text(req.body?.nationality, 80),
  });
  const note = text(req.body?.note, 1000);
  if (note) applicant.notes.push({ text: note, by: actorName(req) });
  const file = req.files?.cv?.[0];
  if (file) {
    const saved = await HrFile.create({
      countryCode: cc(),
      applicant: applicant._id,
      filename: String(file.originalname || "cv").slice(0, 160),
      mime: file.mimetype,
      size: file.size,
      data: file.buffer,
      uploadedBy: actorName(req),
    });
    applicant.cv = saved._id;
  }
  await applicant.save();
  await audit(req, "applicant.added", { subject: name });
  res.status(201).json({ applicant: card(applicant, { pay: seesPay(req) }) });
});

/** PATCH /hiring/applicants/:id { stage, expected_start, role, phone, ..., offer } */
const updateApplicant = handler(async (req, res) => {
  const applicant = await loadApplicant(req, req.params.id);
  const body = req.body || {};
  const changes = {};
  for (const [key, max] of [["name", 120], ["role", 120], ["phone", 40], ["nationality", 80]]) {
    if (body[key] !== undefined) applicant[key] = text(body[key], max) || applicant[key];
  }
  if (body.email !== undefined) applicant.email = text(body.email, 254).toLowerCase();
  if (body.expected_start !== undefined) {
    if (body.expected_start && !isDay(body.expected_start)) throw refuse(400, "BAD_DATE", "The start day is not a date");
    applicant.expectedStart = body.expected_start ? fromDay(body.expected_start) : null;
  }
  if (body.offer !== undefined) {
    if (!seesPay(req) || hrRoleOf(req) !== "manager") throw refuse(403, "NOT_ALLOWED", "Only an HR manager sets the pay offered");
    applicant.offer = {
      basic: num(body.offer?.basic, { min: 0, max: 10_000_000 }) || 0,
      allowances: num(body.offer?.allowances, { min: 0, max: 10_000_000 }) || 0,
    };
    changes.offer = "set";
  }
  if (body.stage !== undefined && body.stage !== applicant.stage) {
    if (!APPLICANT_STAGES.includes(body.stage)) throw refuse(400, "BAD_STAGE", "That is not a hiring stage");
    if (applicant.employee) throw refuse(409, "ALREADY_STARTED", "This person already has a staff file");
    applicant.stage = body.stage;
    applicant.stageAt = new Date();
    changes.stage = body.stage;
    if (body.stage === "accepted" && !applicant.onboarding.length) applicant.onboarding = checklistFor(applicant.kind);
  }
  await applicant.save();
  await audit(req, "applicant.updated", { subject: applicant.name, detail: changes });
  res.json({ applicant: card(applicant, { pay: seesPay(req) }) });
});

/** POST /hiring/applicants/:id/notes { text } */
const addNote = handler(async (req, res) => {
  const applicant = await loadApplicant(req, req.params.id);
  const note = text(req.body?.text, 1000);
  if (!note) throw refuse(400, "MISSING", "Write the note first");
  applicant.notes.push({ text: note, by: actorName(req) });
  await applicant.save();
  res.json({ applicant: card(applicant, { pay: seesPay(req) }) });
});

/** POST /hiring/applicants/:id/onboarding { key, done } */
const tickOnboarding = handler(async (req, res) => {
  const applicant = await loadApplicant(req, req.params.id);
  const step = applicant.onboarding.find((s) => s.key === req.body?.key);
  if (!step) throw refuse(400, "BAD_STEP", "That step is not on this checklist");
  step.done = Boolean(req.body?.done);
  step.doneAt = step.done ? new Date() : null;
  step.doneBy = step.done ? actorName(req) : "";
  await applicant.save();
  await audit(req, "applicant.onboarding", { subject: applicant.name, detail: { step: step.key, done: step.done } });
  res.json({ applicant: card(applicant, { pay: seesPay(req) }) });
});

/** POST /hiring/applicants/:id/start { start_date }: opens the staff file. */
const start = handler(async (req, res) => {
  const applicant = await loadApplicant(req, req.params.id);
  if (applicant.employee) throw refuse(409, "ALREADY_STARTED", "This person already has a staff file");
  if (applicant.stage !== "accepted") throw refuse(409, "NOT_ACCEPTED", "Move the person to Starting first");
  const startDay = req.body?.start_date || dayOf(applicant.expectedStart);
  if (!isDay(startDay)) throw refuse(400, "BAD_DATE", "Give the first working day");

  let employee = applicant.technician ? await HrEmployee.findOne({ technician: applicant.technician }) : null;
  if (!employee) {
    employee = new HrEmployee({
      countryCode: cc(),
      staffNo: await staff.nextStaffNo(),
      kind: applicant.kind,
      technician: applicant.technician || null,
      name: applicant.name,
      phone: applicant.phone,
      email: applicant.email,
      nationality: applicant.nationality,
      jobTitle: applicant.role,
      team: applicant.kind === "technician" ? "Technicians" : "",
    });
  }
  employee.startDate = fromDay(startDay);
  await employee.save();
  if (applicant.cv) await HrFile.updateOne({ _id: applicant.cv }, { $set: { employee: employee._id } });
  applicant.employee = employee._id;
  await applicant.save();
  await audit(req, "applicant.started", { employee, detail: { start_date: startDay } });
  res.status(201).json({ employee_id: String(employee._id) });
});

module.exports = {
  board,
  createOpening,
  updateOpening,
  createApplicant,
  updateApplicant,
  addNote,
  tickOnboarding,
  start,
  pullAppSignUps,
};
