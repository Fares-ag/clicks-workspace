/**
 * Staff files, their documents and scans, pay and bank details, and leaving.
 *
 * Pay and bank details are answered only to HR managers and head office,
 * and every answer is written to the audit log first.
 */
const {
  HrEmployee,
  HrCompensation,
  HrDocument,
  HrFile,
  HrLeave,
  HrPayrollRun,
  HrPayslip,
  Technician,
  TechnicianEarnings,
  Vehicle,
  MoneyRequest,
  Job,
} = require("../../../../clicks-shared/models");
const { DOCUMENT_TYPES, MANY_TYPES } = require("../../../../clicks-shared/models/HrDocument");
const { str, num, objectId } = require("../../../../clicks-shared/utils/coerce");
const { auditedProfitOf } = require("../../../../clicks-shared/services/auditedGrossProfit");
const { seesPay } = require("../../middleware/authenticateHr");
const {
  handler,
  refuse,
  audit,
  actorName,
  cc,
  currency,
  r2,
  dayOf,
  today,
  isDay,
  fromDay,
  dateFromDay,
  daysBetween,
  monthOf,
  monthStart,
  getSettings,
} = require("../../services/hr/common");
const staff = require("../../services/hr/staff");
const leaveRules = require("../../services/hr/leave");
const payroll = require("../../services/hr/payroll");
const reader = require("../../services/hr/documentReader");
const { dayStartInstant, clock } = require("../../services/hr/attendance");

const text = (value, maxLength = 200) => str(value, { maxLength }).trim();

const APP_NAMES = { technician: "Technician app", admin: "Admin", financeUser: "Finance portal" };
const appOf = (e) => (e.technician ? APP_NAMES.technician : e.admin ? APP_NAMES.admin : e.financeUser ? APP_NAMES.financeUser : "");

function serviceText(startDay, on = today()) {
  if (!startDay) return "";
  const days = Math.max(0, daysBetween(startDay, on));
  const years = Math.floor(days / 365);
  const months = Math.floor((days - years * 365) / 30.44);
  const parts = [];
  if (years) parts.push(`${years} year${years === 1 ? "" : "s"}`);
  if (months || !years) parts.push(`${months} month${months === 1 ? "" : "s"}`);
  return parts.join(" ");
}

function row(employee, { leave = null, docs = null } = {}) {
  const probationEnd = dayOf(employee.probationEnd);
  let status = "working";
  let statusText = "Working";
  if (employee.status === "left") {
    status = "left";
    statusText = `Left ${dayOf(employee.lastWorkingDay) || ""}`.trim();
  } else if (employee.status === "leaving") {
    status = "leaving";
    statusText = `Last day ${dayOf(employee.lastWorkingDay) || "not set"}`;
  } else if (leave) {
    status = "leave";
    statusText = `${leave.type[0].toUpperCase()}${leave.type.slice(1)} leave to ${leave.to}`;
  } else if (probationEnd && probationEnd >= today()) {
    status = "probation";
    statusText = `Probation to ${probationEnd}`;
  }
  return {
    id: String(employee._id),
    staff_no: employee.staffNo,
    kind: employee.kind,
    name: employee.name,
    name_ar: employee.nameAr,
    job_title: employee.jobTitle,
    team: employee.team,
    phone: employee.phone,
    app: appOf(employee),
    start_date: dayOf(employee.startDate),
    status,
    status_text: statusText,
    leave_to: leave ? leave.to : null,
    last_working_day: dayOf(employee.lastWorkingDay),
    docs,
  };
}

function profile(employee, manager) {
  return {
    ...row(employee),
    nationality: employee.nationality,
    date_of_birth: dayOf(employee.dateOfBirth),
    email: employee.email,
    emergency_contact: employee.emergencyContact || { name: "", phone: "", relation: "" },
    job_title_ar: employee.jobTitleAr,
    manager: manager ? { id: String(manager._id), name: manager.name, job_title: manager.jobTitle } : null,
    contract_type: employee.contractType,
    contract_end: dayOf(employee.contractEnd),
    probation_end: dayOf(employee.probationEnd),
    shift: employee.shift,
    service: serviceText(dayOf(employee.startDate), dayOf(employee.lastWorkingDay) || today()),
    leave_opening: { days: employee.leaveOpening?.days || 0, as_of: dayOf(employee.leaveOpening?.asOf) },
    leaving_reason: employee.leavingReason,
    notes: employee.notes,
    record_status: employee.status,
  };
}

/** Typed fields of a staff file, checked. Only what was sent is returned. */
function fields(body) {
  const out = {};
  const has = (key) => body?.[key] !== undefined;
  const day = (key, target) => {
    if (!has(key)) return;
    if (body[key] === null || body[key] === "") out[target] = null;
    else if (isDay(body[key])) out[target] = fromDay(body[key]);
    else throw refuse(400, "BAD_DATE", `${key.replace(/_/g, " ")} is not a date`);
  };
  if (has("name")) {
    out.name = text(body.name, 120);
    if (!out.name) throw refuse(400, "MISSING", "A name is needed");
  }
  if (has("name_ar")) out.nameAr = text(body.name_ar, 120);
  if (has("kind")) {
    if (!["technician", "office"].includes(body.kind)) throw refuse(400, "BAD_KIND", "Pick technician or office");
    out.kind = body.kind;
  }
  if (has("nationality")) out.nationality = text(body.nationality, 80);
  if (has("phone")) out.phone = text(body.phone, 40);
  if (has("email")) out.email = text(body.email, 254).toLowerCase();
  if (has("job_title")) out.jobTitle = text(body.job_title, 120);
  if (has("job_title_ar")) out.jobTitleAr = text(body.job_title_ar, 120);
  if (has("team")) out.team = text(body.team, 80);
  if (has("shift")) out.shift = text(body.shift, 80);
  if (has("notes")) out.notes = text(body.notes, 2000);
  if (has("contract_type")) {
    if (!["unlimited", "fixed", "part_time"].includes(body.contract_type)) throw refuse(400, "BAD_CONTRACT", "Pick a contract type");
    out.contractType = body.contract_type;
  }
  day("date_of_birth", "dateOfBirth");
  day("start_date", "startDate");
  day("contract_end", "contractEnd");
  day("probation_end", "probationEnd");
  if (has("manager_id")) out.manager = body.manager_id ? objectId(body.manager_id) : null;
  if (has("emergency_contact")) {
    const c = body.emergency_contact || {};
    out.emergencyContact = { name: text(c.name, 120), phone: text(c.phone, 40), relation: text(c.relation, 60) };
  }
  if (has("leave_opening")) {
    const o = body.leave_opening || {};
    const days = num(o.days, { min: -60, max: 400 });
    out.leaveOpening = { days: days ?? 0, asOf: isDay(o.as_of) ? fromDay(o.as_of) : null };
  }
  return out;
}

async function load(id, select = "") {
  const key = objectId(String(id || ""));
  const employee = key ? await HrEmployee.findById(key).select(select) : null;
  if (!employee) throw refuse(404, "NOT_FOUND", "That staff file was not found");
  return employee;
}

// ------------------------------------------------------------------ list --

/** GET /staff */
const list = handler(async (req, res) => {
  const q = text(req.query.q, 80);
  const kind = text(req.query.kind, 20);
  const status = text(req.query.status, 20) || "current";
  const filter = {};
  if (["technician", "office"].includes(kind)) filter.kind = kind;
  if (status === "current") filter.status = { $in: ["active", "leaving"] };
  else if (["active", "leaving", "left"].includes(status)) filter.status = status;
  if (req.query.team) filter.team = text(req.query.team, 80);
  if (q) {
    const safe = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    filter.$or = ["name", "nameAr", "staffNo", "phone", "jobTitle"].map((f) => ({ [f]: { $regex: safe, $options: "i" } }));
  }
  const [employees, settings, counts, teams] = await Promise.all([
    HrEmployee.find(filter).sort({ name: 1 }).limit(1000).lean(),
    getSettings(),
    HrEmployee.aggregate([
      { $match: { status: { $in: ["active", "leaving"] } } },
      { $group: { _id: "$kind", count: { $sum: 1 } } },
    ]),
    HrEmployee.distinct("team", { status: { $in: ["active", "leaving"] } }),
  ]);
  const [leaves, documents, missing] = await Promise.all([
    leaveRules.onLeave(today(), employees.map((e) => e._id)),
    staff.documentsOf(employees, settings),
    staff.missingFromHr(),
  ]);
  const docsOf = new Map();
  for (const doc of documents) {
    if (!docsOf.has(doc.employee_id)) docsOf.set(doc.employee_id, []);
    docsOf.get(doc.employee_id).push(doc);
  }
  const countOf = (k) => counts.find((c) => c._id === k)?.count || 0;
  res.json({
    staff: employees.map((e) =>
      row(e, { leave: leaves.get(String(e._id)), docs: staff.documentSummary(docsOf.get(String(e._id)) || []) })
    ),
    counts: {
      all: countOf("technician") + countOf("office"),
      technicians: countOf("technician"),
      office: countOf("office"),
    },
    teams: teams.filter(Boolean).sort(),
    not_in_hr: missing.technicians.length + missing.admins.length + missing.financeUsers.length,
  });
});

/** POST /staff/bring-in */
const bringIn = handler(async (req, res) => {
  const result = await staff.bringInFromApps();
  if (result.opened) await audit(req, "staff.brought_in", { subject: `${result.opened} staff files`, detail: result });
  res.json(result);
});

/** POST /staff */
const create = handler(async (req, res) => {
  const data = fields(req.body);
  if (!data.name) throw refuse(400, "MISSING", "A name is needed");
  if (!data.kind) data.kind = "office";
  const employee = await HrEmployee.create({ ...data, countryCode: cc(), staffNo: await staff.nextStaffNo() });
  await audit(req, "staff.created", { employee });
  res.status(201).json({ staff: profile(employee, null) });
});

/** PATCH /staff/:id */
const update = handler(async (req, res) => {
  const employee = await load(req.params.id);
  const data = fields(req.body);
  delete data.kind;
  if (data.manager && String(data.manager) === String(employee._id)) {
    throw refuse(400, "OWN_MANAGER", "A person cannot be their own manager");
  }
  employee.set(data);
  await employee.save();
  await audit(req, "staff.updated", { employee, detail: { fields: Object.keys(data) } });
  const manager = employee.manager ? await HrEmployee.findById(employee.manager).select("name jobTitle").lean() : null;
  res.json({ staff: profile(employee, manager) });
});

// ------------------------------------------------------------------ file --

/** What the other systems know about a technician. */
async function fromTheApps(employee) {
  if (!employee.technician) return null;
  const month = monthOf(today());
  const since = dayStartInstant(monthStart(month));
  const [technician, van, earnings, jobs, openRequests] = await Promise.all([
    Technician.findById(employee.technician)
      .select("currentStatus onlineSessionStartedAt isActive applicationStatus expertise")
      .lean(),
    Vehicle.findOne({ assignedTechnician: employee.technician }).select("plateNumber estimaraExpiration").lean(),
    TechnicianEarnings.findOne({ technician_id: employee.technician }).select("cash_balance").lean(),
    Job.find({ assignedTechnician: employee.technician, job_status: "completed", completed_at: { $gte: since } })
      .select("finance_status finance_revenue finance_net_profit refunded_amount payment_method paid_amount")
      .lean(),
    MoneyRequest.countDocuments({ technician_id: employee.technician, status: { $in: ["waiting", "approved"] } }),
  ]);
  if (!technician) return null;
  const audited = jobs.filter((job) => job.finance_status === "audited");
  return {
    account_active: technician.isActive !== false,
    status: technician.currentStatus || "Offline",
    online_since: technician.currentStatus === "Online" && technician.onlineSessionStartedAt ? clock(technician.onlineSessionStartedAt) : "",
    van: van ? { plate: van.plateNumber, istimara_expires: dayOf(van.estimaraExpiration) } : null,
    jobs_this_month: jobs.length,
    audited_jobs_this_month: audited.length,
    audited_profit_this_month: r2(audited.reduce((sum, job) => sum + auditedProfitOf(job), 0)),
    cash_held: r2(earnings?.cash_balance || 0),
    open_money_requests: openRequests,
  };
}

/** GET /staff/:id */
const read = handler(async (req, res) => {
  const employee = await load(req.params.id);
  const settings = await getSettings();
  const [manager, documents, balances, leave, apps, upcoming] = await Promise.all([
    employee.manager ? HrEmployee.findById(employee.manager).select("name jobTitle").lean() : null,
    staff.documentsOf([employee], settings),
    leaveRules.annualBalances([employee], settings.leave),
    leaveRules.onLeave(today(), [employee._id]),
    fromTheApps(employee),
    HrLeave.find({ employee: employee._id, status: { $in: leaveRules.HOLDING_STATUSES }, to: { $gte: today() } })
      .sort({ from: 1 })
      .limit(10)
      .lean(),
  ]);
  res.json({
    staff: {
      ...profile(employee, manager),
      ...row(employee, { leave: leave.get(String(employee._id)), docs: staff.documentSummary(documents) }),
    },
    documents,
    leave: balances.get(String(employee._id)),
    upcoming_leave: upcoming.map((l) => ({ id: String(l._id), type: l.type, from: l.from, to: l.to, days: l.days, status: l.status })),
    from_apps: apps,
    can_see_pay: seesPay(req),
    can_read_documents: reader.isReady() && reader.isOn(settings),
  });
});

// ------------------------------------------------------------------- pay --

const payRow = (pay) => ({
  id: String(pay._id),
  effective_from: dayOf(pay.effectiveFrom),
  basic: pay.basic,
  allowances: pay.allowances.map((a) => ({ name: a.name, amount: a.amount })),
  total: payroll.monthlyTotal(pay),
  note: pay.note,
  by: pay.createdBy,
  created_at: pay.createdAt,
});

const maskIban = (iban) => {
  const clean = String(iban || "").replace(/\s+/g, "");
  return clean.length > 8 ? `${clean.slice(0, 4)} •••• •••• ${clean.slice(-4)}` : clean;
};

/** GET /staff/:id/pay */
const readPay = handler(async (req, res) => {
  const employee = await load(req.params.id, "+bank.name +bank.iban");
  const [rows, payslips] = await Promise.all([
    HrCompensation.find({ employee: employee._id }).sort({ effectiveFrom: 1, createdAt: 1 }).lean(),
    HrPayslip.find({ employee: employee._id }).sort({ month: -1 }).limit(24).select("month net totalEarnings totalDeductions run").lean(),
  ]);
  const runs = await HrPayrollRun.find({ _id: { $in: payslips.map((p) => p.run) } }).select("status").lean();
  const statusOf = new Map(runs.map((r) => [String(r._id), r.status]));
  await audit(req, "pay.viewed", { employee });
  const current = payroll.payOn(rows, today());
  res.json({
    current: current ? payRow(current) : null,
    history: rows.map(payRow).reverse(),
    bank: { name: employee.bank?.name || "", iban: employee.bank?.iban || "", iban_masked: maskIban(employee.bank?.iban) },
    payslips: payslips
      .filter((p) => statusOf.get(String(p.run)) === "approved")
      .map((p) => ({ id: String(p._id), month: p.month, net: p.net, earnings: p.totalEarnings, deductions: p.totalDeductions })),
  });
});

/** POST /staff/:id/pay { effective_from, basic, allowances: [{name, amount}], note } */
const setPay = handler(async (req, res) => {
  const employee = await load(req.params.id);
  const effective = req.body?.effective_from;
  if (!isDay(effective)) throw refuse(400, "BAD_DATE", "Give the day this pay starts");
  const basic = num(req.body?.basic, { min: 0, max: 10_000_000 });
  if (basic === null) throw refuse(400, "BAD_AMOUNT", "Give the basic salary");
  const allowances = [];
  for (const item of Array.isArray(req.body?.allowances) ? req.body.allowances.slice(0, 12) : []) {
    const name = text(item?.name, 60);
    const amount = num(item?.amount, { min: 0, max: 10_000_000 });
    if (!name && !amount) continue;
    if (!name || amount === null) throw refuse(400, "BAD_ALLOWANCE", "Each allowance needs a name and an amount");
    if (amount > 0) allowances.push({ name, amount: r2(amount) });
  }
  await payroll.assertMonthOpen(monthOf(effective));
  const pay = await HrCompensation.create({
    countryCode: cc(),
    employee: employee._id,
    effectiveFrom: fromDay(effective),
    basic: r2(basic),
    allowances,
    note: text(req.body?.note, 300),
    createdBy: actorName(req),
  });
  await audit(req, "pay.changed", {
    employee,
    detail: { effective_from: effective, basic: pay.basic, allowances: pay.allowances },
  });
  const drafts = await HrPayrollRun.find({ status: "draft", month: { $gte: monthOf(effective) } });
  for (const run of drafts) await payroll.recalculate(run);
  res.status(201).json({ pay: payRow(pay) });
});

/** PUT /staff/:id/bank { name, iban } */
const setBank = handler(async (req, res) => {
  const employee = await load(req.params.id, "+bank.name +bank.iban");
  const name = text(req.body?.name, 120);
  const iban = text(req.body?.iban, 60).replace(/\s+/g, "").toUpperCase();
  if (iban && !/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban)) {
    throw refuse(400, "BAD_IBAN", "That IBAN does not look right. It starts with two letters and two digits.");
  }
  employee.bank = { name, iban };
  await employee.save();
  await audit(req, "bank.changed", { employee, detail: { bank: name, iban: maskIban(iban) } });
  res.json({ bank: { name, iban, iban_masked: maskIban(iban) } });
});

// ------------------------------------------------------------- documents --

async function storeFile(req, file, owner) {
  if (!file) return null;
  const saved = await HrFile.create({
    countryCode: cc(),
    ...owner,
    filename: String(file.originalname || "file").slice(0, 160),
    mime: file.mimetype,
    size: file.size,
    data: file.buffer,
    uploadedBy: actorName(req),
  });
  return saved._id;
}

function documentFields(body) {
  const out = {};
  if (body?.title !== undefined) out.title = text(body.title, 120);
  if (body?.number !== undefined) out.number = text(body.number, 80);
  if (body?.note !== undefined) out.note = text(body.note, 500);
  for (const [key, target] of [["issued", "issuedAt"], ["expires", "expiresAt"]]) {
    if (body?.[key] === undefined) continue;
    if (body[key] === "" || body[key] === null) out[target] = null;
    else if (isDay(body[key])) out[target] = fromDay(body[key]);
    else throw refuse(400, "BAD_DATE", `The ${key} date is not a date`);
  }
  return out;
}

/** GET /documents */
const listDocuments = handler(async (req, res) => {
  const [employees, settings] = await Promise.all([
    HrEmployee.find({ status: { $in: ["active", "leaving"] } }).lean(),
    getSettings(),
  ]);
  const all = await staff.documentsOf(employees, settings, { vans: true });
  const withDate = all.filter((d) => d.expires);
  const counts = { expired: 0, override: 0, due: 0, ok: 0 };
  for (const doc of withDate) counts[doc.state] += 1;
  const wanted = text(req.query.state, 20);
  const shown =
    wanted === "all" ? withDate : wanted ? withDate.filter((d) => d.state === wanted) : withDate.filter((d) => d.state !== "ok");
  shown.sort((a, b) => a.days_left - b.days_left);
  res.json({
    documents: shown.slice(0, 500),
    counts,
    reminder_days: settings.reminderDays,
    block_expired: settings.switches.blockExpiredDocuments,
    grace_days: settings.switches.expiredGraceDays,
  });
});

/**
 * Stores the scans sent with a document and returns the files they replace.
 * `both_sides=1` with a front: that one file shows both faces, so a back
 * scan on file goes. A back sent on its own makes the two separate again.
 */
async function takeScans(req, doc, employee) {
  const oneFile = ["1", "true"].includes(String(req.body?.both_sides || ""));
  const front = await storeFile(req, req.files?.front?.[0], { employee: employee._id });
  const back = oneFile && front ? null : await storeFile(req, req.files?.back?.[0], { employee: employee._id });
  const replaced = [front && doc.front, back && doc.back].filter(Boolean);
  if (front) {
    doc.front = front;
    doc.bothSides = oneFile;
    if (oneFile && doc.back) {
      replaced.push(doc.back);
      doc.back = null;
    }
  }
  if (back) {
    doc.back = back;
    doc.bothSides = false;
  }
  return replaced;
}

/** POST /staff/:id/documents (form: type, title, number, issued, expires, note, front, back, both_sides) */
const addDocument = handler(async (req, res) => {
  const employee = await load(req.params.id);
  const type = text(req.body?.type, 30);
  if (!DOCUMENT_TYPES.includes(type)) throw refuse(400, "BAD_TYPE", "Pick the kind of document");
  const data = documentFields(req.body);
  // A person holds one of each kind; a certificate or an "other" can be many.
  let doc = MANY_TYPES.includes(type) ? null : await HrDocument.findOne({ employee: employee._id, type });
  if (!doc) doc = new HrDocument({ countryCode: cc(), employee: employee._id, type });
  doc.set(data);
  const replaced = await takeScans(req, doc, employee);
  await doc.save();
  if (replaced.length) await HrFile.deleteMany({ _id: { $in: replaced } });
  if (data.expiresAt !== undefined) await staff.writeExpiryToApp(employee, type, dayOf(data.expiresAt));
  await audit(req, "document.saved", { employee, detail: { type, expires: dayOf(doc.expiresAt) } });
  const settings = await getSettings();
  res.status(201).json({ documents: await staff.documentsOf([employee], settings) });
});

/** PATCH /documents/:id */
const updateDocument = handler(async (req, res) => {
  const doc = objectId(req.params.id) ? await HrDocument.findById(req.params.id) : null;
  if (!doc) throw refuse(404, "NOT_FOUND", "That document was not found");
  const employee = await load(doc.employee);
  const data = documentFields(req.body);
  doc.set(data);
  const replaced = await takeScans(req, doc, employee);
  // A new expiry date ends an earlier permission to work past the old one.
  if (data.expiresAt !== undefined) {
    doc.override = { until: null, reason: "", by: "", at: null };
  }
  await doc.save();
  if (replaced.length) await HrFile.deleteMany({ _id: { $in: replaced } });
  if (data.expiresAt !== undefined) await staff.writeExpiryToApp(employee, doc.type, dayOf(data.expiresAt));
  await audit(req, "document.saved", { employee, detail: { type: doc.type, expires: dayOf(doc.expiresAt) } });
  const settings = await getSettings();
  res.json({ documents: await staff.documentsOf([employee], settings) });
});

/** DELETE /documents/:id */
const removeDocument = handler(async (req, res) => {
  const doc = objectId(req.params.id) ? await HrDocument.findById(req.params.id) : null;
  if (!doc) throw refuse(404, "NOT_FOUND", "That document was not found");
  const employee = await load(doc.employee);
  await HrFile.deleteMany({ _id: { $in: [doc.front, doc.back].filter(Boolean) } });
  await doc.deleteOne();
  await audit(req, "document.removed", { employee, detail: { type: doc.type } });
  res.json({ ok: true });
});

/** POST /documents/:id/override { until, reason }: keep working past the expiry. */
const overrideDocument = handler(async (req, res) => {
  let doc = objectId(req.params.id) ? await HrDocument.findById(req.params.id) : null;
  if (!doc) throw refuse(404, "NOT_FOUND", "That document was not found");
  const employee = await load(doc.employee);
  const until = req.body?.until;
  const reason = text(req.body?.reason, 300);
  if (until === null || until === "") {
    doc.override = { until: null, reason: "", by: "", at: null };
  } else {
    if (!isDay(until) || until < today()) throw refuse(400, "BAD_DATE", "Pick a day from today on");
    if (daysBetween(today(), until) > 60) throw refuse(400, "TOO_LONG", "An override can run for 60 days at most");
    if (!reason) throw refuse(400, "MISSING", "Say why this person may keep working");
    doc.override = { until: fromDay(until), reason, by: actorName(req), at: new Date() };
  }
  doc = await doc.save();
  await audit(req, "document.override", { employee, detail: { type: doc.type, until: until || null, reason } });
  const settings = await getSettings();
  res.json({ documents: await staff.documentsOf([employee], settings) });
});

/** POST /staff/:id/documents/override { type, until, reason }: for a date kept in the technician app. */
const overrideAppDocument = handler(async (req, res) => {
  const employee = await load(req.params.id);
  const type = text(req.body?.type, 30);
  if (!staff.APP_DOCUMENTS[type]) throw refuse(400, "BAD_TYPE", "Pick the work permit or the driving licence");
  let doc = await HrDocument.findOne({ employee: employee._id, type });
  if (!doc) doc = await HrDocument.create({ countryCode: cc(), employee: employee._id, type });
  req.params.id = String(doc._id);
  return overrideDocument(req, res);
});

// ------------------------------------------------------ reading a scan --

const longDay = (day) =>
  new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(fromDay(day));

/** The words of a name, without case, marks or punctuation. */
const nameWords = (name) =>
  String(name || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((word) => word.length > 1);

/** The words of a name in Arabic, with the spellings that vary from one document to the next made one. */
const arabicWords = (name) =>
  String(name || "")
    .normalize("NFKC")
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[\u0622\u0623\u0625\u0671]/g, "\u0627")
    .replace(/\u0629/g, "\u0647")
    .replace(/\u0649/g, "\u064A")
    .split(/[^\u0621-\u064A]+/)
    .filter((word) => word.length > 1);

/** True when one name's words are all in the other: "Arjun Nair" and "NAIR ARJUN KUMAR". */
function sameWords(a, b) {
  const [short, long] = [a, b].sort((x, y) => x.length - y.length);
  return short.length > 0 && short.every((word) => long.includes(word));
}

/** "same", or "partial" when the document prints one name (a first name alone) and the file has more. */
const matched = (printed, filed) => (printed.length === 1 && filed.length > 1 ? "partial" : "same");

/**
 * Whether the name on a document is the staff file's: "same", "partial"
 * (only one of the names is printed, and it is one of the file's),
 * "different", "unknown" (the document's name is in a script the file has
 * no name in) or "none" (no name was read). The Latin name decides when both
 * have one; a name printed only in Arabic is compared with the file's Arabic name.
 */
function nameMatch(reading, employee) {
  if (!employee) return "none";
  const latin = nameWords(reading.holder_name);
  const arabic = arabicWords(reading.holder_name_ar);
  if (!latin.length && !arabic.length) return "none";
  const fileLatin = nameWords(employee.name);
  const fileArabic = arabicWords(employee.nameAr || employee.name);
  if (latin.length && fileLatin.length) return sameWords(latin, fileLatin) ? matched(latin, fileLatin) : "different";
  if (arabic.length && fileArabic.length) return sameWords(arabic, fileArabic) ? matched(arabic, fileArabic) : "different";
  return "unknown";
}

const VISAS = new Set(["business_visa", "work_visa", "visit_visa"]);

/**
 * What HR should look at before saving a reading: a scan that is another
 * kind of document, dates that cannot be right, a name or date of birth
 * that is not the one on the staff file.
 */
function readingChecks(reading, { employee = null, picked = "", kept = false } = {}) {
  const checks = [];
  const add = (code, tone, text) => checks.push({ code, tone, text });
  if (!reading.readable) {
    add("unreadable", "red", "This scan could not be read as a document. Check it is the right file, or type the details.");
    return checks;
  }
  if (picked && reading.type && reading.type !== picked) {
    const seen = staff.DOCUMENT_LABELS[reading.type];
    const filed = staff.DOCUMENT_LABELS[picked] || picked;
    if (kept) {
      // A document already on the file keeps its kind: this may be the wrong scan.
      add("other_kind", "amber", `This scan looks like a ${seen}, and this document is filed as a ${filed}. Check it is the right scan.`);
    } else if (VISAS.has(picked) && VISAS.has(reading.type)) {
      // One kind of visa for another is a judgement of its purpose, not something plain to see.
      add("other_kind", "amber", `This reads as a ${seen}, not a ${filed}. The kind was changed to match: check which the visa says.`);
    } else {
      add("other_kind", "blue", `This looks like a ${seen}, not a ${filed}. The kind of document was changed to match.`);
    }
  }
  if (reading.expires_is_last_entry) {
    const stay = reading.duration_of_stay ? `, and may then stay ${reading.duration_of_stay}` : "";
    add(
      "last_entry",
      "amber",
      `This visa has no expiry date. It gives a last date to enter: ${longDay(reading.last_entry_date)}${stay}. ` +
        "Expires was set to the last date to enter: once you know the day of entry, change it to the last day of the stay."
    );
  }
  if (reading.expires && reading.expires < today()) {
    add(
      "expired",
      "amber",
      reading.expires_is_last_entry
        ? `The last date to enter on this visa has passed: ${longDay(reading.expires)}.`
        : `The expiry date on it has passed: ${longDay(reading.expires)}.`
    );
  }
  if (reading.issued && reading.issued > today()) {
    add("issued_later", "amber", `The issue date read is in the future: ${longDay(reading.issued)}. Check it against the scan.`);
  }
  if (reading.issued && reading.expires && reading.expires <= reading.issued) {
    add("dates_swapped", "amber", "The expiry date read is not after the issue date. Check both against the scan.");
  }
  if (employee) {
    const match = nameMatch(reading, employee);
    const printed = reading.holder_name || reading.holder_name_ar;
    if (match === "different") {
      add("other_name", "amber", `The name on the document is ${printed}. This staff file is ${employee.name}'s. Check it is this person's document.`);
    } else if (match === "partial") {
      add("one_name_only", "amber", `Only one name is printed on the document: ${printed}. Check it is ${employee.name}'s document.`);
    } else if (match === "unknown") {
      add(
        "name_not_compared",
        "amber",
        reading.holder_name
          ? `The name on the document is ${printed}. It could not be compared with this staff file. Check it is ${employee.name}'s document.`
          : `The name on the document is printed in Arabic only: ${printed}. This staff file has no name in Arabic to compare it with. Check it is ${employee.name}'s document.`
      );
    }
    const born = dayOf(employee.dateOfBirth);
    if (reading.date_of_birth && born && reading.date_of_birth !== born) {
      add(
        "other_birthday",
        "amber",
        `The date of birth on the document is ${longDay(reading.date_of_birth)}. The staff file says ${longDay(born)}.`
      );
    }
  }
  return checks;
}

/** Details on the document that the staff file does not have yet. */
function staffFileGaps(reading, employee) {
  const gaps = {};
  if (!employee || !reading.readable) return gaps;
  if (nameMatch(reading, employee) === "different") return gaps;
  if (reading.nationality && !employee.nationality) gaps.nationality = reading.nationality;
  if (reading.date_of_birth && !employee.dateOfBirth) gaps.date_of_birth = reading.date_of_birth;
  // A single word (a first name alone) is not the person's name in Arabic.
  if (arabicWords(reading.holder_name_ar).length > 1 && !employee.nameAr) gaps.name_ar = reading.holder_name_ar;
  // An employment contract: when work started, when the contract ends, the probation and the job.
  const contract = reading.contract;
  if (contract) {
    if (contract.start_date && !employee.startDate) gaps.start_date = contract.start_date;
    if (contract.end_date && !employee.contractEnd) {
      gaps.contract_end = contract.end_date;
      if (employee.contractType === "unlimited") gaps.contract_type = "fixed";
    }
    if (contract.probation_end && !employee.probationEnd) gaps.probation_end = contract.probation_end;
    if (reading.occupation && !employee.jobTitle) gaps.job_title = reading.occupation;
    if (reading.occupation_ar && !employee.jobTitleAr) gaps.job_title_ar = reading.occupation_ar;
  }
  return gaps;
}

const lengthText = (months) =>
  months % 12 === 0 ? `${months / 12} year${months === 12 ? "" : "s"}` : `${months} month${months === 1 ? "" : "s"}`;
const moneyText = (amount, code) => `${Number(amount).toLocaleString("en-GB", { maximumFractionDigits: 2 })} ${code}`;

/**
 * What HR should look at in an employment contract against the staff file:
 * an end date worked out from the term, a start date, an end date or a
 * personal number that is not the file's, and, for those who see pay, pay
 * lines that do not add up or a total that is not the pay on file.
 */
function contractChecks(reading, { employee = null, qidNumber = "", payNow = null, showsPay = false } = {}) {
  const checks = [];
  const contract = reading.contract;
  if (!contract || !reading.readable) return checks;
  const add = (code, tone, text) => checks.push({ code, tone, text });
  if (reading.expires_from_term && contract.term_months && contract.start_date) {
    add(
      "end_from_term",
      "blue",
      `The contract does not print its end date. Expires was worked out from its term: ${lengthText(contract.term_months)} from ${longDay(contract.start_date)}, ending on ${longDay(reading.expires)}. Check it against the contract.`
    );
  } else if (contract.unlimited) {
    add("unlimited", "blue", "The contract is unlimited: it has no end date, so Expires is left empty.");
  }
  if (employee) {
    const started = dayOf(employee.startDate);
    if (contract.start_date && started && contract.start_date !== started) {
      add("other_start", "amber", `The contract says work starts on ${longDay(contract.start_date)}. The staff file says ${longDay(started)}.`);
    }
    const ends = dayOf(employee.contractEnd);
    if (contract.end_date && ends && contract.end_date !== ends) {
      add("other_end", "amber", `The contract runs to ${longDay(contract.end_date)}. The staff file says it ends on ${longDay(ends)}.`);
    }
    if (contract.unlimited && employee.contractType === "fixed") {
      add("other_contract_type", "amber", "The contract is unlimited. The staff file says it is for a fixed term.");
    }
  }
  if (contract.id_number && qidNumber && contract.id_number.length === qidNumber.length && contract.id_number !== qidNumber) {
    add("other_id", "amber", `The personal number on the contract is ${contract.id_number}. The Qatar ID on file is ${qidNumber}. Check it is this person's contract.`);
  }
  const pay = contract.pay;
  if (showsPay && pay) {
    const code = pay.currency || currency();
    if (pay.adds_up === false && pay.total !== null) {
      add("pay_not_adding", "amber", `The pay lines read from the contract do not add up to its monthly total of ${moneyText(pay.total, code)}. Check each against the contract.`);
    }
    const total = pay.total ?? pay.basic + pay.allowances.reduce((sum, a) => sum + a.amount, 0);
    const filed = payNow ? payroll.monthlyTotal(payNow) : null;
    if (filed !== null && Math.abs(filed - total) >= 0.01) {
      add("other_pay", "amber", `The contract's monthly total is ${moneyText(total, code)}. The pay on the staff file is ${moneyText(filed, currency())} a month. Check which is current.`);
    }
  }
  return checks;
}

/**
 * The contract's pay, offered for a staff file that has none yet, to an HR
 * manager (who alone may set pay): from the day work starts. Not offered when
 * its lines do not add up, or the month it starts in is with finance or locked.
 */
async function payOffer(req, employee, reading) {
  const pay = reading.contract?.pay;
  if (!employee || !pay || req.hrUser?.role !== "manager" || pay.adds_up === false) return null;
  if (nameMatch(reading, employee) === "different") return null;
  const from = reading.contract.start_date || reading.issued;
  if (!from || (await HrCompensation.exists({ employee: employee._id }))) return null;
  try {
    await payroll.assertMonthOpen(monthOf(from));
  } catch {
    return null;
  }
  return {
    effective_from: from,
    basic: pay.basic,
    allowances: pay.allowances,
    total: pay.basic + pay.allowances.reduce((sum, a) => sum + a.amount, 0),
    currency: pay.currency || currency(),
    note: "From the employment contract",
    unsure: pay.unsure.length > 0,
  };
}

/**
 * POST /documents/read (form: front, back, type, employee_id, document_id, keep_kind)
 *
 * Reads the details off a scan so HR does not type them. The scan is either
 * sent with the request or, with document_id and no file, the one already on
 * file. Nothing is saved: the answer fills the form, and HR checks it.
 */
const readScan = handler(async (req, res) => {
  const settings = await getSettings();
  if (!reader.isReady() || !reader.isOn(settings)) {
    throw refuse(409, "READING_OFF", "Reading documents is switched off. An HR manager can switch it on in Settings.");
  }
  const employee = req.body?.employee_id ? await load(req.body.employee_id) : null;
  const picked = DOCUMENT_TYPES.includes(req.body?.type) ? req.body.type : "";
  let files = [req.files?.front?.[0], req.files?.back?.[0]].filter(Boolean);
  if (!files.length && req.body?.document_id) {
    const doc = objectId(String(req.body.document_id)) ? await HrDocument.findById(req.body.document_id) : null;
    if (!doc || (employee && String(doc.employee) !== String(employee._id))) {
      throw refuse(404, "NOT_FOUND", "That document was not found");
    }
    const stored = await HrFile.find({ _id: { $in: [doc.front, doc.back].filter(Boolean) } }).select("+data");
    files = [doc.front, doc.back]
      .map((id) => stored.find((file) => String(file._id) === String(id)))
      .filter(Boolean)
      .map((file) => ({ buffer: Buffer.from(file.data), mimetype: file.mime }));
  }
  if (!files.length) throw refuse(400, "MISSING", "Choose the scan to read");

  // Recorded as every view of a scan is; and, when the reader is an outside service, before the scan leaves the HR system.
  const outside = reader.name() === "claude";
  await audit(req, outside ? "document.sent_for_reading" : "document.scan_read", {
    employee,
    subject: employee ? "" : "A scan, before it was put on a file",
    detail: { kind_picked: picked || null, scans: files.length, read_by: outside ? "outside service" : "this server" },
  });
  const expected = picked && !MANY_TYPES.includes(picked) ? staff.DOCUMENT_LABELS[picked] : "";
  const reading = await reader.readDocument({ files, expected, expectedKind: picked && !MANY_TYPES.includes(picked) ? picked : "" });
  // A contract's pay is answered only to those who see pay, and, like every answer about pay, written to the audit log first.
  const showsPay = seesPay(req);
  if (reading.contract?.pay && !showsPay) reading.contract.pay = null;
  let contractContext = {};
  if (reading.contract) {
    const [qid, payRows] = await Promise.all([
      employee ? HrDocument.findOne({ employee: employee._id, type: "qid" }).select("number").lean() : null,
      employee && showsPay ? HrCompensation.find({ employee: employee._id }).sort({ effectiveFrom: 1, createdAt: 1 }).lean() : [],
    ]);
    if (reading.contract.pay) await audit(req, "pay.read_from_contract", { employee, subject: employee ? "" : "A contract, before it was put on a file" });
    contractContext = { qidNumber: String(qid?.number || "").replace(/\D/g, ""), payNow: payroll.payOn(payRows, today()) || null, showsPay };
  }
  res.json({
    reading: { ...reading, type_label: reading.type ? staff.DOCUMENT_LABELS[reading.type] : "" },
    checks: [
      ...readingChecks(reading, { employee, picked, kept: Boolean(req.body?.keep_kind) }),
      ...contractChecks(reading, { employee, ...contractContext }),
    ],
    staff_file: staffFileGaps(reading, employee),
    // "unknown" or "partial": the name could not be fully compared, so the site leaves the staff file alone unless HR ticks the box.
    name_match: reading.readable ? nameMatch(reading, employee) : "none",
    pay_offer: reading.contract ? await payOffer(req, employee, reading) : null,
  });
});

/** GET /files/:id */
const readFile = handler(async (req, res) => {
  const file = objectId(req.params.id) ? await HrFile.findById(req.params.id).select("+data") : null;
  if (!file) throw refuse(404, "NOT_FOUND", "That file was not found");
  await audit(req, "file.viewed", { employee: file.employee, subject: file.filename });
  res.set({
    "Content-Type": file.mime,
    "Content-Length": String(file.data.length),
    "Content-Disposition": `inline; filename="${encodeURIComponent(file.filename)}"`,
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; sandbox",
  });
  res.end(file.data);
});

// --------------------------------------------------------------- leaving --

const monthName = (month) =>
  new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(fromDay(`${month}-01`));

const LEAVING_STEPS = [
  { key: "letter", label: "Resignation or notice letter on file" },
  { key: "van", label: "Van handed back", technician: true, auto: true },
  { key: "cash", label: "Cash settled to zero with finance", technician: true, auto: true },
  { key: "money_requests", label: "Open money requests closed", technician: true, auto: true },
  { key: "equipment", label: "Tools, uniform and phone returned" },
  { key: "login", label: "App login switched off", auto: true },
  { key: "final_pay", label: "Final pay and end of service paid", auto: true },
  { key: "exit_form", label: "Exit form signed, reason recorded" },
];

const stepsFor = (employee) => LEAVING_STEPS.filter((step) => !step.technician || employee.technician);

/** The leaving checklist with what the other systems already show. */
async function leavingState(employee, req) {
  const lastDay = dayOf(employee.lastWorkingDay);
  const settings = await getSettings();
  const [apps, admin, financeUser, run, pay, balances] = await Promise.all([
    fromTheApps(employee),
    employee.admin ? require("../../../../clicks-shared/models").Admin.findById(employee.admin).select("isActive").lean() : null,
    employee.financeUser
      ? require("../../../../clicks-shared/models").FinanceUser.findById(employee.financeUser).select("isActive").lean()
      : null,
    lastDay ? HrPayrollRun.findOne({ month: monthOf(lastDay) }).select("status paidAt").lean() : null,
    seesPay(req) ? HrCompensation.find({ employee: employee._id }).sort({ effectiveFrom: 1, createdAt: 1 }).lean() : [],
    leaveRules.annualBalances([employee], settings.leave, lastDay || today()),
  ]);
  const loginOff = employee.technician
    ? apps
      ? !apps.account_active
      : true
    : employee.admin
      ? admin?.isActive === false
      : employee.financeUser
        ? financeUser?.isActive === false
        : true;
  const fromSystem = {
    van: apps ? { done: !apps.van, detail: apps.van ? `Still has the van with plate ${apps.van.plate}` : "No van assigned", from: "Vehicles" } : null,
    cash: apps
      ? { done: apps.cash_held <= 0, detail: apps.cash_held > 0 ? `Still holds ${currency()} ${apps.cash_held.toLocaleString("en-US")}` : "Holds no cash", from: "Finance settlements" }
      : null,
    money_requests: apps
      ? {
          done: apps.open_money_requests === 0,
          detail: apps.open_money_requests ? `${apps.open_money_requests} still open` : "None open",
          from: "Money requests",
        }
      : null,
    login: { done: loginOff, detail: loginOff ? "Switched off" : "Still switched on", from: employee.technician ? "Technician accounts" : "Accounts" },
    final_pay: {
      done: Boolean(run?.paidAt),
      detail: !lastDay
        ? "Set the last working day first"
        : run?.paidAt
          ? "Paid"
          : run?.status === "approved"
            ? "Approved by finance, not marked paid yet"
            : `In the ${monthName(monthOf(lastDay))} payroll`,
      from: "Payroll",
    },
  };
  const ticked = new Map((employee.leavingChecklist || []).map((c) => [c.key, c]));
  const checklist = stepsFor(employee).map((step) => {
    const auto = step.auto ? fromSystem[step.key] : null;
    const mine = ticked.get(step.key);
    return {
      key: step.key,
      label: step.label,
      auto: Boolean(auto),
      done: auto ? auto.done : Boolean(mine?.done),
      detail: auto ? auto.detail : mine?.done ? `Ticked by ${mine.doneBy}` : "",
      from: auto?.from || "",
    };
  });
  let endOfService = null;
  if (seesPay(req) && lastDay) {
    const payNow = payroll.payOn(pay, lastDay) || pay[pay.length - 1];
    if (payNow) {
      endOfService = payroll.endOfService({
        startDay: dayOf(employee.startDate),
        lastDay,
        basic: payNow.basic,
        daysPerYear: settings.payroll.endOfServiceDaysPerYear || 21,
        divisor: settings.payroll.dayDivisor || 30,
        leaveLeft: balances.get(String(employee._id))?.left || 0,
      });
    }
  }
  return {
    ...row(employee),
    reason: employee.leavingReason,
    service: serviceText(dayOf(employee.startDate), lastDay || today()),
    checklist,
    done: checklist.filter((c) => c.done).length,
    end_of_service: endOfService,
  };
}

/** GET /leaving */
const listLeaving = handler(async (req, res) => {
  const [leaving, left] = await Promise.all([
    HrEmployee.find({ status: "leaving" }).sort({ lastWorkingDay: 1 }),
    HrEmployee.find({ status: "left" }).sort({ leftAt: -1 }).limit(30).lean(),
  ]);
  const people = [];
  for (const employee of leaving) people.push(await leavingState(employee, req));
  if (seesPay(req) && people.some((p) => p.end_of_service)) await audit(req, "pay.end_of_service_viewed", { subject: "Leaving list" });
  res.json({ leaving: people, left: left.map((e) => ({ ...row(e), reason: e.leavingReason })), can_see_pay: seesPay(req) });
});

/** POST /staff/:id/leaving { last_working_day, reason } */
const startLeaving = handler(async (req, res) => {
  const employee = await load(req.params.id);
  if (employee.status === "left") throw refuse(409, "ALREADY_LEFT", "This person has already left");
  const lastDay = req.body?.last_working_day;
  if (!isDay(lastDay)) throw refuse(400, "BAD_DATE", "Give the last working day");
  const started = dayOf(employee.startDate);
  if (started && lastDay < started) throw refuse(400, "BAD_DATE", "The last day is before the start date");
  const before = dayOf(employee.lastWorkingDay);
  employee.status = "leaving";
  employee.lastWorkingDay = dateFromDay(lastDay);
  employee.leavingReason = text(req.body?.reason, 300);
  await employee.save();
  await audit(req, "leaving.started", { employee, detail: { last_working_day: lastDay, reason: employee.leavingReason } });
  await payroll.refreshDraft(monthOf(lastDay));
  // A last day moved to another month: the month it left is worked out again too.
  if (before && monthOf(before) !== monthOf(lastDay)) await payroll.refreshDraft(monthOf(before));
  res.json({ person: await leavingState(employee, req) });
});

/** POST /staff/:id/leaving/check { key, done } */
const tickLeaving = handler(async (req, res) => {
  const employee = await load(req.params.id);
  if (employee.status !== "leaving") throw refuse(409, "NOT_LEAVING", "This person is not leaving");
  const step = stepsFor(employee).find((s) => s.key === req.body?.key);
  if (!step || step.auto) throw refuse(400, "BAD_STEP", "That step cannot be ticked by hand");
  const done = Boolean(req.body?.done);
  const others = (employee.leavingChecklist || []).filter((c) => c.key !== step.key);
  employee.leavingChecklist = [
    ...others,
    { key: step.key, label: step.label, done, doneAt: done ? new Date() : null, doneBy: done ? actorName(req) : "" },
  ];
  await employee.save();
  await audit(req, "leaving.step", { employee, detail: { step: step.key, done } });
  res.json({ person: await leavingState(employee, req) });
});

/** POST /staff/:id/leaving/cancel */
const cancelLeaving = handler(async (req, res) => {
  const employee = await load(req.params.id);
  if (employee.status !== "leaving") throw refuse(409, "NOT_LEAVING", "This person is not leaving");
  const month = dayOf(employee.lastWorkingDay) ? monthOf(dayOf(employee.lastWorkingDay)) : null;
  employee.status = "active";
  employee.lastWorkingDay = null;
  employee.leavingReason = "";
  employee.leavingChecklist = [];
  await employee.save();
  await audit(req, "leaving.cancelled", { employee });
  if (month) await payroll.refreshDraft(month);
  res.json({ ok: true });
});

/** POST /staff/:id/leaving/complete */
const completeLeaving = handler(async (req, res) => {
  const employee = await load(req.params.id);
  if (employee.status !== "leaving") throw refuse(409, "NOT_LEAVING", "This person is not leaving");
  const lastDay = dayOf(employee.lastWorkingDay);
  if (!lastDay || lastDay > today()) throw refuse(409, "TOO_EARLY", "The file can be closed after the last working day");
  employee.status = "left";
  employee.leftAt = new Date();
  await employee.save();
  await audit(req, "leaving.completed", { employee });
  res.json({ ok: true });
});

module.exports = {
  list,
  bringIn,
  create,
  update,
  read,
  readPay,
  setPay,
  setBank,
  listDocuments,
  addDocument,
  updateDocument,
  removeDocument,
  overrideDocument,
  overrideAppDocument,
  readScan,
  readFile,
  listLeaving,
  startLeaving,
  tickLeaving,
  cancelLeaving,
  completeLeaving,
  row,
  profile,
  maskIban,
};
