/**
 * Head office, things to keep an eye on. Everything here only reads.
 *
 *   care        complaints, low ratings and refunds, as lists
 *   health      whether the machinery works in each country
 *   oddities    jobs priced outside the limits or far from the usual, jobs
 *               finished too fast, technicians who cancel a lot
 *   zones       each published zone's own numbers (cities inside a country)
 *   people      technician hiring, skills against demand, dispatchers,
 *               documents about to expire
 *   customers   business accounts and what they owe, customers going quiet
 *
 * Each walks the countries one at a time inside that country's own scope.
 */
const {
  Admin,
  Business,
  ContactUs,
  Job,
  OutboxEvent,
  PaymentAttempt,
  Refund,
  SOSRequest,
  SupportTicket,
  Technician,
  TechnicianActivityLog,
  VehicleInsurance,
} = require("../../../clicks-shared/models");
// Not in the shared model list: the customer server keeps it for its own limits.
const OtpSendLog = require("../../../clicks-shared/models/OtpSendLog");
const { DAY_MS } = require("../../../clicks-shared/utils/businessClock");
const { money, sumUsd } = require("../../../clicks-shared/services/currencyUsd");
const { runUnscoped } = require("../../../clicks-shared/utils/countryContext");
const { eachCountry, parseOnly, parsePeriod, boundsFor, head, pct, arrivedAfterAssigned } = require("./superInsights");

const MINUTE_MS = 60 * 1000;
const nameOf = (first, last) => `${first || ""} ${last || ""}`.trim();
const refOf = (job) => (job ? job.job_reference || String(job._id).slice(-8).toUpperCase() : "");
const daysSince = (date, now = Date.now()) => Math.max(0, Math.floor((now - new Date(date).getTime()) / DAY_MS));
const clampInt = (raw, low, high, fallback) => {
  const n = Number(raw);
  return Number.isFinite(n) ? Math.min(high, Math.max(low, Math.round(n))) : fallback;
};
const answerFor = (one) => async (query = {}) => {
  const period = parsePeriod(query);
  const countries = await eachCountry((country) => one(country, period, query), { only: parseOnly(query.countries) });
  return { period, countries };
};

// ---------------------------------------------------------------------------
// Complaints, low ratings and refunds
// ---------------------------------------------------------------------------

async function careOf(country, period) {
  const { start, end } = boundsFor(country, period);
  const [tickets, contacts, lowRatings, refunds] = await Promise.all([
    SupportTicket.find({ created_at: { $gte: start, $lt: end } })
      .sort({ created_at: -1 })
      .limit(40)
      .populate("customer_id", "first_name last_name")
      .populate("job_id", "job_reference")
      .lean(),
    ContactUs.find({ createdAt: { $gte: start, $lt: end } }).sort({ createdAt: -1 }).limit(40).lean(),
    Job.find({ createdAt: { $gte: start, $lt: end }, rating: { $gte: 1, $lte: 2 } })
      .sort({ createdAt: -1 })
      .limit(40)
      .select("job_reference clientName jobType rating rating_description assignedTechnician createdAt")
      .populate("assignedTechnician", "firstName lastName")
      .lean(),
    Refund.find({ createdAt: { $gte: start, $lt: end } })
      .sort({ createdAt: -1 })
      .limit(40)
      .populate("job_id", "job_reference clientName")
      .lean(),
  ]);
  const complaints = [
    ...tickets.map((t) => ({
      id: String(t._id),
      kind: "ticket",
      at: t.created_at,
      who: t.customer_id ? nameOf(t.customer_id.first_name, t.customer_id.last_name) : "",
      about: t.issue_type || "",
      text: String(t.description || "").slice(0, 240),
      status: t.status,
      job: refOf(t.job_id),
      open: ["open", "in_progress"].includes(t.status),
    })),
    ...contacts.map((c) => ({
      id: String(c._id),
      kind: "contact",
      at: c.createdAt,
      who: c.guest_name || "",
      about: c.issue || c.category || "",
      text: String(c.description || "").slice(0, 240),
      status: c.status,
      job: "",
      open: !["resolved", "closed"].includes(c.status),
    })),
  ].sort((a, b) => new Date(b.at) - new Date(a.at));
  const refunded = refunds.filter((r) => r.status === "succeeded").reduce((n, r) => n + (Number(r.amount) || 0), 0);
  return {
    ...head(country),
    complaints,
    complaints_open: complaints.filter((c) => c.open).length,
    low_ratings: lowRatings.map((j) => ({
      id: String(j._id),
      at: j.createdAt,
      job: refOf(j),
      customer: j.clientName || "",
      service: j.jobType || "",
      rating: j.rating,
      text: String(j.rating_description || "").slice(0, 240),
      technician: j.assignedTechnician ? nameOf(j.assignedTechnician.firstName, j.assignedTechnician.lastName) : null,
    })),
    refunds: refunds.map((r) => ({
      id: String(r._id),
      at: r.createdAt,
      kind: r.kind,
      job: refOf(r.job_id),
      customer: r.job_id?.clientName || "",
      amount: money(Number(r.amount) || 0, country),
      reason: String(r.reason || "").slice(0, 240),
      status: r.status,
    })),
    refunded: money(refunded, country),
  };
}
const careAnswer = answerFor(careOf);

// ---------------------------------------------------------------------------
// System health
// ---------------------------------------------------------------------------

async function healthOf(country, known) {
  const now = Date.now();
  const day = new Date(now - DAY_MS);
  const week = new Date(now - 7 * DAY_MS);
  const code = String(country.callingCode || "");
  // Sign-in codes are logged by phone, not by country: read them by calling code.
  const prefix = code ? new RegExp(`^\\${code}`) : null;
  const [otp, payments, apps, lastJob] = await Promise.all([
    prefix
      ? runUnscoped(() =>
          OtpSendLog.aggregate([
            { $match: { created_at: { $gte: day }, phone: prefix } },
            { $group: { _id: "$phone", sends: { $sum: 1 } } },
            { $group: { _id: null, phones: { $sum: 1 }, sends: { $sum: "$sends" }, asked_again: { $sum: { $cond: [{ $gte: ["$sends", 3] }, 1, 0] } } } },
          ])
        )
      : [],
    PaymentAttempt.aggregate([
      { $match: { createdAt: { $gte: week } } },
      { $group: { _id: "$status", attempts: { $sum: 1 } } },
    ]),
    TechnicianActivityLog.aggregate([
      { $match: { createdAt: { $gte: week }, app_version: { $nin: ["", null] } } },
      { $group: { _id: { technician: "$technician_id", version: "$app_version" } } },
      { $group: { _id: "$_id.version", technicians: { $sum: 1 } } },
      { $sort: { technicians: -1 } },
      { $limit: 6 },
    ]).catch(() => []),
    Job.findOne({}).sort({ createdAt: -1 }).select("createdAt").lean(),
  ]);
  const pay = (status) => payments.find((p) => p._id === status)?.attempts || 0;
  const tried = payments.reduce((n, p) => n + p.attempts, 0);
  const paid = pay("paid") + pay("partially_refunded") + pay("refunded");
  const o = otp[0] || { phones: 0, sends: 0, asked_again: 0 };
  return {
    ...head(country),
    sign_in_codes: {
      calling_code: code,
      phones: o.phones,
      sends: o.sends,
      // Asking three times or more in a day usually means the code did not arrive.
      asked_again: o.asked_again,
      asked_again_share: pct(o.asked_again, o.phones),
    },
    card_payments: {
      adapter: country.paymentAdapter || "cash_only",
      attempts: tried,
      paid,
      failed: pay("failed"),
      abandoned: pay("cancelled") + pay("pending"),
      paid_share: pct(paid, tried),
    },
    technician_app: apps.map((a) => ({ version: a._id, technicians: a.technicians })),
    last_job_at: lastJob?.createdAt || null,
    hours_since_last_job: lastJob ? Math.round((now - new Date(lastJob.createdAt).getTime()) / 36e5) : null,
    open: country.active === true,
    // Shared by every country; given so one country's row is complete.
    messages_stuck: known.stuck,
  };
}

async function healthAnswer(query = {}) {
  // Messages the server could not deliver (push, email): one queue for all.
  const [failed, waiting] = await Promise.all([
    runUnscoped(() => OutboxEvent.countDocuments({ status: "failed" })).catch(() => 0),
    runUnscoped(() =>
      OutboxEvent.countDocuments({ status: "pending", next_attempt_at: { $lt: new Date(Date.now() - 10 * MINUTE_MS) } })
    ).catch(() => 0),
  ]);
  const countries = await eachCountry((country) => healthOf(country, { stuck: failed }), { only: parseOnly(query.countries) });
  return {
    at: new Date().toISOString(),
    server: {
      mail_ready: Boolean(process.env.AZURE_COMMUNICATION_CONNECTION_STRING && process.env.AZURE_EMAIL_FROM),
      messages_failed: failed,
      messages_waiting_long: waiting,
      release: process.env.GIT_SHA || process.env.RAILWAY_GIT_COMMIT_SHA || null,
      started_at: new Date(Date.now() - process.uptime() * 1000).toISOString(),
    },
    countries,
  };
}

// ---------------------------------------------------------------------------
// Oddities: prices outside the limits, jobs done too fast, cancellers
// ---------------------------------------------------------------------------

const FAST_MINUTES = 3;

async function odditiesOf(country, period) {
  const { start, end } = boundsFor(country, period);
  const window = { createdAt: { $gte: start, $lt: end } };
  const limits = new Map((country.priceLimits || []).map((l) => [l.service, l]));
  const [usual, done, fast, cancellers] = await Promise.all([
    Job.aggregate([
      { $match: { ...window, job_status: "completed", price: { $gt: 0 } } },
      { $group: { _id: "$jobType", jobs: { $sum: 1 }, average: { $avg: "$price" } } },
    ]),
    Job.find({ ...window, job_status: "completed", price: { $gt: 0 } })
      .select("job_reference clientName jobType price payment_method assignedTechnician createdAt")
      .populate("assignedTechnician", "firstName lastName")
      .limit(5000)
      .lean(),
    Job.aggregate([
      { $match: { ...window, job_status: "completed", started_at: { $ne: null }, completed_at: { $ne: null } } },
      { $project: { job_reference: 1, clientName: 1, jobType: 1, price: 1, assignedTechnician: 1, createdAt: 1, took: { $subtract: ["$completed_at", "$started_at"] } } },
      { $match: { took: { $gte: 0, $lt: FAST_MINUTES * MINUTE_MS } } },
      { $sort: { took: 1 } },
      { $limit: 30 },
    ]),
    Job.aggregate([
      { $match: { ...window, assignedTechnician: { $ne: null } } },
      {
        $group: {
          _id: "$assignedTechnician",
          given: { $sum: 1 },
          cancelled: { $sum: { $cond: [{ $and: [{ $eq: ["$job_status", "cancelled"] }, { $eq: ["$cancelled_by", "technician"] }] }, 1, 0] } },
        },
      },
      { $match: { given: { $gte: 5 }, cancelled: { $gte: 3 } } },
    ]),
  ]);
  const usualBy = new Map(usual.filter((u) => u.jobs >= 5).map((u) => [u._id, u.average]));
  const priced = [];
  for (const j of done) {
    const limit = limits.get(j.jobType);
    const average = usualBy.get(j.jobType);
    let why = null;
    if (limit && limit.min != null && j.price < limit.min) why = { kind: "below_limit", limit: money(limit.min, country) };
    else if (limit && limit.max != null && j.price > limit.max) why = { kind: "above_limit", limit: money(limit.max, country) };
    // No limit set for the service: far from what the country usually charges.
    else if (!limit && average && j.price < average * 0.4) why = { kind: "far_below_usual", usual: money(average, country) };
    else if (!limit && average && j.price > average * 3) why = { kind: "far_above_usual", usual: money(average, country) };
    if (!why) continue;
    priced.push({
      id: String(j._id),
      at: j.createdAt,
      job: refOf(j),
      customer: j.clientName || "",
      service: j.jobType || "",
      price: money(j.price, country),
      paid_by: j.payment_method || "",
      technician: j.assignedTechnician ? nameOf(j.assignedTechnician.firstName, j.assignedTechnician.lastName) : null,
      ...why,
    });
  }
  const people = new Map(
    (
      await Technician.find({ _id: { $in: [...fast.map((f) => f.assignedTechnician), ...cancellers.map((c) => c._id)].filter(Boolean) } })
        .select("firstName lastName")
        .lean()
    ).map((t) => [String(t._id), nameOf(t.firstName, t.lastName)])
  );
  return {
    ...head(country),
    limits_set: limits.size,
    priced: priced.sort((a, b) => new Date(b.at) - new Date(a.at)).slice(0, 60),
    priced_total: priced.length,
    fast: fast.map((f) => ({
      id: String(f._id),
      at: f.createdAt,
      job: refOf(f),
      customer: f.clientName || "",
      service: f.jobType || "",
      seconds: Math.round(f.took / 1000),
      price: money(f.price || 0, country),
      technician: people.get(String(f.assignedTechnician)) || null,
    })),
    cancellers: cancellers
      .map((c) => ({
        id: String(c._id),
        name: people.get(String(c._id)) || "Technician",
        given: c.given,
        cancelled: c.cancelled,
        share: pct(c.cancelled, c.given),
      }))
      .filter((c) => c.share >= 20)
      .sort((a, b) => b.share - a.share),
  };
}
const odditiesAnswer = async (query = {}) => ({ ...(await answerFor(odditiesOf)(query)), fast_minutes: FAST_MINUTES });

// ---------------------------------------------------------------------------
// Zones: the cities inside a country
// ---------------------------------------------------------------------------

async function zonesOf(country, period) {
  const { start, end } = boundsFor(country, period);
  const zones = (country.zones || []).filter((z) => z.published);
  const rows = [];
  let inside = 0;
  for (const zone of zones) {
    const found = await Job.aggregate([
      { $match: { createdAt: { $gte: start, $lt: end }, locationCoordinates: { $geoWithin: { $geometry: zone.published } } } },
      {
        $group: {
          _id: null,
          jobs: { $sum: 1 },
          completed: { $sum: { $cond: [{ $eq: ["$job_status", "completed"] }, 1, 0] } },
          cancelled: { $sum: { $cond: [{ $eq: ["$job_status", "cancelled"] }, 1, 0] } },
          revenue: { $sum: { $cond: [{ $eq: ["$job_status", "completed"] }, { $ifNull: ["$price", 0] }, 0] } },
          // The same rule as every page: assigned to arrived, bookings left out.
          arrivals: { $sum: { $cond: [arrivedAfterAssigned, 1, 0] } },
          arriveMs: { $sum: { $cond: [arrivedAfterAssigned, { $subtract: ["$arrived_at", "$assigned_at"] }, 0] } },
        },
      },
    ]).catch(() => [{ error: true }]);
    const r = found[0] || {};
    inside += r.jobs || 0;
    rows.push({
      id: zone.id,
      name: zone.name,
      unreadable: r.error === true,
      jobs: r.jobs || 0,
      completed: r.completed || 0,
      cancel_rate: pct(r.cancelled || 0, r.jobs || 0),
      revenue: money(r.revenue || 0, country),
      average_job: money(r.completed ? r.revenue / r.completed : 0, country),
      minutes_to_arrive: r.arrivals ? Math.round(r.arriveMs / r.arrivals / 6000) / 10 : null,
    });
  }
  const all = await Job.countDocuments({ createdAt: { $gte: start, $lt: end } });
  return {
    ...head(country),
    zones: rows.sort((a, b) => b.jobs - a.jobs),
    jobs: all,
    // Zones may overlap, and a job may sit outside every zone.
    outside_or_unplaced: Math.max(0, all - inside),
  };
}
const zonesAnswer = answerFor(zonesOf);

// ---------------------------------------------------------------------------
// People: hiring, skills against demand, dispatchers, documents expiring
// ---------------------------------------------------------------------------

async function workforceOf(country, period) {
  const { start, end } = boundsFor(country, period);
  const now = Date.now();
  const soon = new Date(now + 30 * DAY_MS);
  const [byStatus, waiting, technicians, demand, insurance] = await Promise.all([
    Technician.aggregate([{ $group: { _id: "$applicationStatus", people: { $sum: 1 } } }]),
    Technician.find({ applicationStatus: "Pending" }).sort({ createdAt: 1 }).limit(20).select("firstName lastName createdAt").lean(),
    Technician.find({ applicationStatus: "Approved", isActive: { $ne: false } })
      .select("firstName lastName expertise workPermitExpiration drivingLicenseExpiration")
      .lean(),
    Job.aggregate([{ $match: { createdAt: { $gte: start, $lt: end } } }, { $group: { _id: "$jobType", jobs: { $sum: 1 } } }]),
    VehicleInsurance.find({ endDate: { $lt: soon } }).sort({ endDate: 1 }).limit(40).select("plateNumber endDate").lean(),
  ]);
  const status = (name) => byStatus.find((s) => s._id === name)?.people || 0;
  const skills = new Map();
  for (const t of technicians) for (const skill of t.expertise || []) skills.set(skill, (skills.get(skill) || 0) + 1);
  const services = new Set([...skills.keys(), ...demand.map((d) => d._id).filter(Boolean)]);
  const cover = [...services]
    .map((service) => {
      const jobs = demand.find((d) => d._id === service)?.jobs || 0;
      const people = skills.get(service) || 0;
      return { service, technicians: people, jobs, jobs_per_technician: people ? Math.round((jobs / people) * 10) / 10 : null, nobody: jobs > 0 && people === 0 };
    })
    .sort((a, b) => Number(b.nobody) - Number(a.nobody) || b.jobs - a.jobs);
  const expiring = [];
  const paper = (who, what, date) => {
    if (!date || new Date(date) > soon) return;
    expiring.push({ who, what, on: date, days: Math.ceil((new Date(date).getTime() - now) / DAY_MS), expired: new Date(date).getTime() < now });
  };
  for (const t of technicians) {
    paper(nameOf(t.firstName, t.lastName), "Work permit", t.workPermitExpiration);
    paper(nameOf(t.firstName, t.lastName), "Driving licence", t.drivingLicenseExpiration);
  }
  for (const v of insurance) paper(`Vehicle ${v.plateNumber}`, "Insurance", v.endDate);
  return {
    ...head(country),
    hiring: {
      waiting: status("Pending"),
      approved: status("Approved"),
      refused: status("Rejected"),
      active: technicians.length,
      oldest: waiting.map((t) => ({ id: String(t._id), name: nameOf(t.firstName, t.lastName), since: t.createdAt, days: daysSince(t.createdAt, now) })),
    },
    cover,
    expiring: expiring.sort((a, b) => a.days - b.days),
  };
}
const workforceAnswer = answerFor(workforceOf);

async function dispatchersOf(country, period) {
  const { start, end } = boundsFor(country, period);
  const taken = await SOSRequest.aggregate([
    { $match: { createdAt: { $gte: start, $lt: end }, claimed_by: { $ne: null }, claimed_at: { $ne: null } } },
    { $project: { claimed_by: 1, wait: { $subtract: ["$claimed_at", "$createdAt"] } } },
    { $match: { wait: { $gte: 0, $lte: 6 * 3600 * 1000 } } },
    { $group: { _id: "$claimed_by", taken: { $sum: 1 }, waitMs: { $sum: "$wait" }, slowest: { $max: "$wait" } } },
    { $sort: { taken: -1 } },
  ]);
  const names = new Map(
    (await runUnscoped(() => Admin.find({ _id: { $in: taken.map((t) => t._id) } }).select("firstName lastName role").lean())).map((a) => [
      String(a._id),
      a,
    ])
  );
  const total = taken.reduce((n, t) => n + t.taken, 0);
  const waitMs = taken.reduce((n, t) => n + t.waitMs, 0);
  return {
    ...head(country),
    sos_taken: total,
    minutes_to_take: total ? Math.round(waitMs / total / 6000) / 10 : null,
    people: taken.map((t) => {
      const person = names.get(String(t._id));
      return {
        id: String(t._id),
        name: person ? nameOf(person.firstName, person.lastName) : "Someone no longer here",
        role: person?.role || "",
        taken: t.taken,
        minutes_to_take: Math.round(t.waitMs / t.taken / 6000) / 10,
        slowest_minutes: Math.round(t.slowest / 6000) / 10,
      };
    }),
  };
}
const dispatchersAnswer = answerFor(dispatchersOf);

// ---------------------------------------------------------------------------
// Business accounts, and customers going quiet
// ---------------------------------------------------------------------------

async function businessOf(country, period) {
  const { start, end } = boundsFor(country, period);
  const now = Date.now();
  const [inPeriod, owed, accounts] = await Promise.all([
    Job.aggregate([
      { $match: { createdAt: { $gte: start, $lt: end }, business_id: { $ne: null } } },
      {
        $group: {
          _id: "$business_id",
          jobs: { $sum: 1 },
          revenue: { $sum: { $cond: [{ $eq: ["$job_status", "completed"] }, { $ifNull: ["$price", 0] }, 0] } },
        },
      },
    ]),
    Job.aggregate([
      { $match: { business_id: { $ne: null }, job_status: "completed", payment_status: "unpaid", price: { $gt: 0 } } },
      { $group: { _id: "$business_id", jobs: { $sum: 1 }, amount: { $sum: "$price" }, oldest: { $min: { $ifNull: ["$completed_at", "$createdAt"] } } } },
    ]),
    Business.find({}).select("name isActive createdAt").lean(),
  ]);
  const rows = accounts
    .map((b) => {
      const p = inPeriod.find((r) => String(r._id) === String(b._id));
      const o = owed.find((r) => String(r._id) === String(b._id));
      return {
        id: String(b._id),
        name: b.name,
        active: b.isActive !== false,
        jobs: p?.jobs || 0,
        revenue: money(p?.revenue || 0, country),
        owes: money(o?.amount || 0, country),
        unpaid_jobs: o?.jobs || 0,
        oldest_unpaid_days: o ? daysSince(o.oldest, now) : null,
      };
    })
    .sort((a, b) => b.owes.amount - a.owes.amount || b.jobs - a.jobs);
  return {
    ...head(country),
    accounts: rows,
    owed: money(rows.reduce((n, r) => n + r.owes.amount, 0), country),
    revenue: money(rows.reduce((n, r) => n + r.revenue.amount, 0), country),
  };
}

async function businessAnswer(query = {}) {
  const out = await answerFor(businessOf)(query);
  return { ...out, total: { owed_usd: sumUsd(out.countries.map((c) => c.owed)).usd, revenue_usd: sumUsd(out.countries.map((c) => c.revenue)).usd } };
}

/** Customers who used to come back and have not for a while. By phone, as jobs are. */
async function winBackOf(country, _period, query = {}) {
  const quietDays = clampInt(query.quiet_days, 30, 365, 60);
  const cut = new Date(Date.now() - quietDays * DAY_MS);
  const rows = await Job.aggregate([
    { $match: { job_status: "completed", clientMobileNumber: { $nin: ["", null] } } },
    {
      $group: {
        _id: "$clientMobileNumber",
        jobs: { $sum: 1 },
        spent: { $sum: { $ifNull: ["$price", 0] } },
        last: { $max: "$createdAt" },
        name: { $last: "$clientName" },
      },
    },
    { $match: { jobs: { $gte: 2 }, last: { $lt: cut } } },
    { $sort: { spent: -1 } },
    { $group: { _id: null, people: { $sum: 1 }, spent: { $sum: "$spent" }, top: { $push: "$$ROOT" } } },
    { $project: { people: 1, spent: 1, top: { $slice: ["$top", 40] } } },
  ]).allowDiskUse(true);
  const r = rows[0] || { people: 0, spent: 0, top: [] };
  const now = Date.now();
  return {
    ...head(country),
    quiet_days: quietDays,
    people: r.people,
    spent: money(r.spent, country),
    list: r.top.map((c) => ({
      phone: c._id,
      name: c.name || "",
      jobs: c.jobs,
      spent: money(c.spent, country),
      last: c.last,
      days: daysSince(c.last, now),
    })),
  };
}
const winBackAnswer = answerFor(winBackOf);

module.exports = {
  careAnswer,
  healthAnswer,
  odditiesAnswer,
  zonesAnswer,
  workforceAnswer,
  dispatchersAnswer,
  businessAnswer,
  winBackAnswer,
  FAST_MINUTES,
};
