/**
 * Head office, the things it can do rather than only see:
 *
 *   switch an account on or off
 *   repeat last month's running costs
 *   close jobs left under way (quietly: nobody is messaged about a job from months ago)
 *   tasks (an alert handed to someone, followed until it is done)
 *   notes on the charts ("price change", "Ramadan")
 *
 * Each answers `{ error, status }` for a bad request and never throws for one.
 */
const {
  Admin,
  ChartNote,
  CountryCost,
  HeadOfficeTask,
  Job,
} = require("../../../clicks-shared/models");
const { DAY_MS } = require("../../../clicks-shared/utils/businessClock");
const { getCountry, listCountries } = require("../../../clicks-shared/services/countryRegistry");
const { runInCountryScope, runUnscoped } = require("../../../clicks-shared/utils/countryContext");

const isId = (value) => /^[0-9a-f]{24}$/i.test(String(value || ""));
const clean = (value, max) => String(value ?? "").trim().slice(0, max);
const nameOf = (first, last) => `${first || ""} ${last || ""}`.trim();
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const OPEN_JOB_STATUSES = ["assigned", "accepted", "en_route", "arrived", "in_progress", "on_hold"];

async function countryOf(code) {
  return runUnscoped(() => getCountry(String(code || "").toUpperCase()));
}

// ---------------------------------------------------------------------------
// An account on or off
// ---------------------------------------------------------------------------

/** Switches an admin account off (or back on). Off also ends its sessions. */
async function setAccountActive(id, on, byId) {
  if (!isId(id)) return { error: "That person does not exist", status: 404 };
  if (String(id) === String(byId) && !on) return { error: "You cannot switch your own account off" };
  const row = await runUnscoped(() => Admin.findById(id).select("firstName lastName role isActive countryCode"));
  if (!row) return { error: "That person does not exist", status: 404 };
  if (!on && row.role === "Super Admin") {
    const others = await runUnscoped(() =>
      Admin.countDocuments({ role: "Super Admin", isActive: { $ne: false }, _id: { $ne: row._id } })
    );
    if (!others) return { error: "This is the only Super Admin still on. Add another before switching this one off." };
  }
  const update = on
    ? { $set: { isActive: true } }
    : // Raising the token version signs the person out everywhere at once.
      { $set: { isActive: false }, $inc: { authTokenVersion: 1 } };
  await runUnscoped(() => Admin.updateOne({ _id: row._id }, update));
  return { id: String(row._id), name: nameOf(row.firstName, row.lastName), country: row.countryCode || "QA", active: on === true };
}

// ---------------------------------------------------------------------------
// Repeat last month's running costs
// ---------------------------------------------------------------------------

const previousMonth = (month) => {
  const [y, m] = month.split("-").map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
};

/** Copies every running cost of the month before into `month`, for one country or all. Only into an empty month. */
async function repeatCosts(body = {}, admin = {}) {
  const month = String(body.month || "");
  if (!MONTH.test(month)) return { error: "The month must look like 2026-11" };
  const from = previousMonth(month);
  const all = await runUnscoped(() => listCountries());
  const wanted = body.country ? all.filter((c) => c.code === String(body.country).toUpperCase()) : all;
  if (!wanted.length) return { error: "That country does not exist", status: 404 };
  const out = [];
  for (const country of wanted) {
    const made = await runInCountryScope(country, async () => {
      if (await CountryCost.exists({ month })) return { skipped: "has costs already" };
      const rows = await CountryCost.find({ month: from }).lean();
      if (!rows.length) return { skipped: "nothing last month" };
      await CountryCost.insertMany(
        rows.map((r) => ({
          countryCode: country.code,
          month,
          category: r.category,
          amount: r.amount,
          note: r.note || "",
          created_by: admin.id || null,
          created_by_name: admin.name || "",
        }))
      );
      return { copied: rows.length };
    });
    out.push({ code: country.code, name: country.names?.en || country.code, ...made });
  }
  return { month, from, countries: out, copied: out.reduce((n, c) => n + (c.copied || 0), 0) };
}

// ---------------------------------------------------------------------------
// Close jobs left under way
// ---------------------------------------------------------------------------

const MIN_STALE_DAYS = 7;

const staleFilter = (days) => ({
  job_status: { $in: OPEN_JOB_STATUSES },
  updatedAt: { $lt: new Date(Date.now() - days * DAY_MS) },
});

/** How many would be closed, and how many are paid and so are left for a person. */
async function staleCount(code, days) {
  const country = await countryOf(code);
  if (!country) return { error: "That country does not exist", status: 404 };
  const untouched = Math.max(MIN_STALE_DAYS, Math.round(Number(days) || 30));
  return runInCountryScope(country, async () => {
    const [unpaid, paid] = await Promise.all([
      Job.countDocuments({ ...staleFilter(untouched), payment_status: { $ne: "paid" } }),
      Job.countDocuments({ ...staleFilter(untouched), payment_status: "paid" }),
    ]);
    return { country: country.code, name: country.names?.en || country.code, days: untouched, to_close: unpaid, paid_left: paid };
  });
}

/**
 * Closes one country's jobs that are marked as under way and that nobody has
 * touched for `days` (never fewer than seven). They are marked cancelled by
 * head office with the reason written on each. Quietly: the customer and the
 * technician are not messaged about a job from weeks ago. A job that was
 * paid is never closed here: money changed hands, so a person decides.
 *
 * `expect` is the number the person saw on the screen; if it no longer
 * matches, nothing is closed.
 */
async function closeStaleJobs(code, body = {}, admin = {}) {
  const country = await countryOf(code);
  if (!country) return { error: "That country does not exist", status: 404 };
  const days = Math.round(Number(body.days));
  if (!Number.isFinite(days) || days < MIN_STALE_DAYS) return { error: `Only jobs untouched for ${MIN_STALE_DAYS} days or more can be closed here` };
  return runInCountryScope(country, async () => {
    const filter = { ...staleFilter(days), payment_status: { $ne: "paid" } };
    const ids = (await Job.find(filter).select("_id").limit(5000).lean()).map((j) => j._id);
    if (Number(body.expect) !== ids.length) {
      return { error: `The list has changed: ${ids.length} jobs would be closed now. Look again and confirm.`, status: 409 };
    }
    if (!ids.length) return { country: country.code, closed: 0, days };
    const now = new Date();
    const reason = `Closed by head office: left under way and untouched for over ${days} days`;
    const result = await Job.updateMany(
      // The same conditions again: a job somebody picks up meanwhile is left alone.
      { _id: { $in: ids }, ...filter },
      { $set: { job_status: "cancelled", cancelled_at: now, cancelled_by: "admin", cancellation_reason: reason, closed_as_stale: true } },
      { strict: false }
    );
    return {
      country: country.code,
      name: country.names?.en || country.code,
      days,
      closed: result.modifiedCount ?? result.nModified ?? 0,
      by: admin.name || "",
    };
  });
}

// ---------------------------------------------------------------------------
// Tasks
// ---------------------------------------------------------------------------

const taskShape = (t) => ({
  id: String(t._id),
  title: t.title,
  note: t.note || "",
  country: t.country || null,
  kind: t.kind || "",
  owner: t.owner_name || "",
  owner_id: t.owner_id ? String(t.owner_id) : null,
  due: t.due || null,
  done: t.done === true,
  done_at: t.done_at || null,
  done_by: t.done_by_name || "",
  by: t.created_by_name || "",
  at: t.createdAt,
  late: !t.done && Boolean(t.due) && t.due < new Date().toISOString().slice(0, 10),
});

async function listTasks(query = {}) {
  const filter = {};
  if (query.open === "1" || query.open === "true") filter.done = { $ne: true };
  if (query.country) filter.country = String(query.country).toUpperCase();
  const rows = await HeadOfficeTask.find(filter).sort({ done: 1, due: 1, createdAt: -1 }).limit(300).lean();
  const tasks = rows.map(taskShape);
  return { tasks, counts: { open: tasks.filter((t) => !t.done).length, late: tasks.filter((t) => t.late).length } };
}

async function createTask(body = {}, admin = {}) {
  const title = clean(body.title, 160);
  if (title.length < 3) return { error: "Write what needs doing" };
  const country = body.country ? String(body.country).toUpperCase() : null;
  if (country && !(await countryOf(country))) return { error: "That country does not exist", status: 404 };
  if (body.due && !DAY.test(String(body.due))) return { error: "The date must look like 2026-12-01" };
  let owner = null;
  if (body.owner_id) {
    if (!isId(body.owner_id)) return { error: "That person does not exist", status: 404 };
    owner = await runUnscoped(() => Admin.findById(body.owner_id).select("firstName lastName").lean());
    if (!owner) return { error: "That person does not exist", status: 404 };
  }
  const row = await HeadOfficeTask.create({
    title,
    note: clean(body.note, 1000),
    country,
    kind: clean(body.kind, 60),
    owner_id: owner ? owner._id : null,
    owner_name: owner ? nameOf(owner.firstName, owner.lastName) : clean(body.owner_name, 120),
    due: body.due || null,
    created_by: admin.id || null,
    created_by_name: admin.name || "",
  });
  return taskShape(row.toObject());
}

async function updateTask(id, body = {}, admin = {}) {
  if (!isId(id)) return { error: "That task does not exist", status: 404 };
  const set = {};
  if (body.done !== undefined) {
    set.done = body.done === true;
    set.done_at = set.done ? new Date() : null;
    set.done_by_name = set.done ? admin.name || "" : "";
  }
  if (body.note !== undefined) set.note = clean(body.note, 1000);
  if (body.due !== undefined) {
    if (body.due && !DAY.test(String(body.due))) return { error: "The date must look like 2026-12-01" };
    set.due = body.due || null;
  }
  if (!Object.keys(set).length) return { error: "Nothing to change" };
  const row = await HeadOfficeTask.findByIdAndUpdate(id, { $set: set }, { new: true }).lean();
  if (!row) return { error: "That task does not exist", status: 404 };
  return taskShape(row);
}

async function removeTask(id) {
  if (!isId(id)) return { error: "That task does not exist", status: 404 };
  const row = await HeadOfficeTask.findByIdAndDelete(id).lean();
  if (!row) return { error: "That task does not exist", status: 404 };
  return taskShape(row);
}

// ---------------------------------------------------------------------------
// Notes on the charts
// ---------------------------------------------------------------------------

const noteShape = (n) => ({ id: String(n._id), day: n.day, country: n.country || null, text: n.text, by: n.created_by_name || "" });

async function listNotes(query = {}) {
  const filter = {};
  if (DAY.test(String(query.from || ""))) filter.day = { ...(filter.day || {}), $gte: query.from };
  if (DAY.test(String(query.to || ""))) filter.day = { ...(filter.day || {}), $lte: query.to };
  const rows = await ChartNote.find(filter).sort({ day: -1 }).limit(200).lean();
  return { notes: rows.map(noteShape) };
}

async function createNote(body = {}, admin = {}) {
  const text = clean(body.text, 140);
  if (text.length < 2) return { error: "Write what happened" };
  if (!DAY.test(String(body.day || ""))) return { error: "Choose the day" };
  const country = body.country ? String(body.country).toUpperCase() : null;
  if (country && !(await countryOf(country))) return { error: "That country does not exist", status: 404 };
  const row = await ChartNote.create({ day: body.day, country, text, created_by: admin.id || null, created_by_name: admin.name || "" });
  return noteShape(row.toObject());
}

async function removeNote(id) {
  if (!isId(id)) return { error: "That note does not exist", status: 404 };
  const row = await ChartNote.findByIdAndDelete(id).lean();
  if (!row) return { error: "That note does not exist", status: 404 };
  return noteShape(row);
}

module.exports = {
  setAccountActive,
  repeatCosts,
  staleCount,
  closeStaleJobs,
  listTasks,
  createTask,
  updateTask,
  removeTask,
  listNotes,
  createNote,
  removeNote,
  MIN_STALE_DAYS,
};
