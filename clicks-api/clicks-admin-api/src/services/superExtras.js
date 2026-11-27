/**
 * Head office, the rest of it:
 *
 *   prices        what customers actually paid per service, country by country
 *                 (no price list is stored: dispatch sets the price on each job)
 *   marketing     what each lead source brought, against what marketing cost
 *   announcements a message from head office to the staff of some or all countries
 *   settings      the group's monthly budget in dollars, and the daily summary by email
 */
const {
  Announcement,
  CountryCost,
  HeadOfficeSetting,
  Job,
  Lead,
  Source,
} = require("../../../clicks-shared/models");
const { money, sumUsd, round2 } = require("../../../clicks-shared/services/currencyUsd");
const { listCountries } = require("../../../clicks-shared/services/countryRegistry");
const { runUnscoped } = require("../../../clicks-shared/utils/countryContext");
const { eachCountry, parseOnly, parsePeriod, boundsFor, head, pct } = require("./superInsights");

const clean = (value, max) => String(value ?? "").trim().slice(0, max);

// ---------------------------------------------------------------------------
// Prices side by side
// ---------------------------------------------------------------------------

async function pricesOf(country, period) {
  const { start, end } = boundsFor(country, period);
  const rows = await Job.aggregate([
    { $match: { createdAt: { $gte: start, $lt: end }, job_status: "completed", price: { $gt: 0 } } },
    {
      $group: {
        _id: "$jobType",
        jobs: { $sum: 1 },
        total: { $sum: "$price" },
        low: { $min: "$price" },
        high: { $max: "$price" },
      },
    },
  ]);
  return {
    ...head(country),
    services: rows.map((r) => ({
      service: r._id || "Not recorded",
      jobs: r.jobs,
      average: money(r.total / r.jobs, country),
      low: money(r.low, country),
      high: money(r.high, country),
    })),
  };
}

async function pricesAnswer(query = {}) {
  const period = parsePeriod(query);
  const countries = await eachCountry((country) => pricesOf(country, period), { only: parseOnly(query.countries) });
  const names = new Map();
  for (const c of countries) for (const s of c.services) names.set(s.service, (names.get(s.service) || 0) + s.jobs);
  const services = [...names.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([service, jobs]) => {
      const cells = {};
      for (const c of countries) cells[c.code] = c.services.find((s) => s.service === service) || null;
      const dollars = Object.values(cells)
        .filter((cell) => cell && cell.average.usd != null)
        .map((cell) => cell.average.usd);
      return {
        service,
        jobs,
        cells,
        // How far apart the countries are for the same service, in dollars.
        spread_usd: dollars.length > 1 ? round2(Math.max(...dollars) - Math.min(...dollars)) : null,
      };
    });
  return { period, countries: countries.map(({ services: _services, ...rest }) => rest), services };
}

// ---------------------------------------------------------------------------
// Marketing
// ---------------------------------------------------------------------------

const monthsBetween = (period) => {
  const out = [];
  let [y, m] = period.from.slice(0, 7).split("-").map(Number);
  const last = period.to.slice(0, 7);
  for (let i = 0; i < 24; i += 1) {
    const month = `${y}-${String(m).padStart(2, "0")}`;
    out.push(month);
    if (month >= last) break;
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return out;
};

async function marketingOf(country, period) {
  const { start, end } = boundsFor(country, period);
  const [bySource, spendRows] = await Promise.all([
    Lead.aggregate([
      { $match: { createdAt: { $gte: start, $lt: end } } },
      { $lookup: { from: "jobs", localField: "job_id", foreignField: "_id", as: "job" } },
      {
        $project: {
          source: 1,
          status: 1,
          // Only a finished job is money in.
          revenue: {
            $sum: {
              $map: {
                input: "$job",
                as: "j",
                in: { $cond: [{ $eq: ["$$j.job_status", "completed"] }, { $ifNull: ["$$j.price", 0] }, 0] },
              },
            },
          },
        },
      },
      {
        $group: {
          _id: "$source",
          leads: { $sum: 1 },
          converted: { $sum: { $cond: [{ $eq: ["$status", "converted"] }, 1, 0] } },
          lost: { $sum: { $cond: [{ $eq: ["$status", "lost"] }, 1, 0] } },
          revenue: { $sum: "$revenue" },
        },
      },
      { $sort: { leads: -1 } },
      { $limit: 12 },
    ]),
    CountryCost.aggregate([
      { $match: { category: "marketing", month: { $in: monthsBetween(period) } } },
      { $group: { _id: null, total: { $sum: "$amount" } } },
    ]),
  ]);
  const names = new Map(
    (
      await Source.find({ _id: { $in: bySource.map((s) => s._id).filter(Boolean) } })
        .select("mainSourceName")
        .lean()
    ).map((s) => [String(s._id), s.mainSourceName])
  );
  const leads = bySource.reduce((n, s) => n + s.leads, 0);
  const converted = bySource.reduce((n, s) => n + s.converted, 0);
  const revenue = bySource.reduce((n, s) => n + s.revenue, 0);
  const spend = spendRows[0]?.total || 0;
  return {
    ...head(country),
    leads,
    converted,
    conversion: pct(converted, leads),
    revenue: money(revenue, country),
    spend: money(spend, country),
    // Marketing cost is written per month on the Financials page.
    cost_per_lead: spend && leads ? money(spend / leads, country) : null,
    cost_per_job: spend && converted ? money(spend / converted, country) : null,
    back_per_unit_spent: spend ? round2(revenue / spend) : null,
    sources: bySource.map((s) => ({
      source: names.get(String(s._id)) || "Other",
      leads: s.leads,
      converted: s.converted,
      lost: s.lost,
      conversion: pct(s.converted, s.leads),
      revenue: money(s.revenue, country),
    })),
  };
}

async function marketingAnswer(query = {}) {
  const period = parsePeriod(query);
  const countries = await eachCountry((country) => marketingOf(country, period), { only: parseOnly(query.countries) });
  const revenue = sumUsd(countries.map((c) => c.revenue));
  const spend = sumUsd(countries.map((c) => c.spend));
  const leads = countries.reduce((n, c) => n + c.leads, 0);
  const converted = countries.reduce((n, c) => n + c.converted, 0);
  return {
    period,
    months: monthsBetween(period),
    total: {
      leads,
      converted,
      conversion: pct(converted, leads),
      revenue_usd: revenue.usd,
      spend_usd: spend.usd,
      complete: revenue.complete && spend.complete,
    },
    countries,
  };
}

// ---------------------------------------------------------------------------
// Announcements
// ---------------------------------------------------------------------------

const shape = (row) => ({
  id: String(row._id),
  title: row.title,
  body: row.body || "",
  tone: row.tone || "info",
  countries: row.countries || [],
  active: row.active !== false && (!row.ends_at || new Date(row.ends_at) > new Date()),
  ends_at: row.ends_at || null,
  by: row.created_by_name || "",
  at: row.createdAt,
});

/** What the staff of one country should see now. */
async function currentAnnouncements(code) {
  const now = new Date();
  const rows = await Announcement.find({
    active: true,
    $and: [
      { $or: [{ ends_at: null }, { ends_at: { $gt: now } }] },
      { $or: [{ countries: { $size: 0 } }, { countries: code }] },
    ],
  })
    .sort({ createdAt: -1 })
    .limit(5)
    .lean();
  return rows.map(shape);
}

async function listAnnouncements() {
  const rows = await Announcement.find({}).sort({ createdAt: -1 }).limit(50).lean();
  return { announcements: rows.map(shape) };
}

async function createAnnouncement(body = {}, admin = {}) {
  const title = clean(body.title, 120);
  if (title.length < 3) return { error: "Write a short title" };
  const text = clean(body.body, 1000);
  const known = new Set((await runUnscoped(() => listCountries())).map((c) => c.code));
  const countries = Array.isArray(body.countries) ? [...new Set(body.countries.map((c) => String(c).toUpperCase()))] : [];
  if (countries.some((c) => !known.has(c))) return { error: "One of those countries does not exist" };
  const days = Number(body.days);
  if (body.days !== undefined && body.days !== null && body.days !== "" && (!Number.isFinite(days) || days < 1 || days > 90)) {
    return { error: "Days must be between 1 and 90" };
  }
  const row = await Announcement.create({
    title,
    body: text,
    tone: body.tone === "important" ? "important" : "info",
    countries,
    ends_at: Number.isFinite(days) && days >= 1 ? new Date(Date.now() + days * 24 * 3600 * 1000) : null,
    created_by: admin.id || null,
    created_by_name: admin.name || "",
  });
  return shape(row.toObject());
}

async function endAnnouncement(id) {
  if (!/^[0-9a-f]{24}$/i.test(String(id || ""))) return { error: "That announcement does not exist", status: 404 };
  const row = await Announcement.findByIdAndUpdate(id, { $set: { active: false } }, { new: true }).lean();
  if (!row) return { error: "That announcement does not exist", status: 404 };
  return shape(row);
}

// ---------------------------------------------------------------------------
// Group settings: the budget and the daily summary
// ---------------------------------------------------------------------------

const KEY = "group";
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function settingRow() {
  return (await HeadOfficeSetting.findOne({ key: KEY }).lean()) || { key: KEY, budget: {}, digest: {} };
}

const mailReady = () => Boolean(process.env.AZURE_COMMUNICATION_CONNECTION_STRING && process.env.AZURE_EMAIL_FROM);

async function settings() {
  const row = await settingRow();
  return {
    budget: {
      monthlyRevenueUsd: row.budget?.monthlyRevenueUsd ?? null,
      monthlyProfitUsd: row.budget?.monthlyProfitUsd ?? null,
      monthlyJobs: row.budget?.monthlyJobs ?? null,
    },
    digest: {
      enabled: row.digest?.enabled === true,
      to: row.digest?.to || [],
      hour: row.digest?.hour ?? 7,
      last_sent_at: row.digest?.lastSentAt || null,
      last_error: row.digest?.lastError || "",
      // Whether the server has a mail account to send from at all.
      mail_ready: mailReady(),
    },
  };
}

const amount = (value, { negative = false } = {}) => {
  if (value === null || value === "" || value === undefined) return null;
  const n = Number(value);
  return Number.isFinite(n) && (negative || n >= 0) ? n : NaN;
};

async function setBudget(body = {}, admin = {}) {
  const next = {
    monthlyRevenueUsd: amount(body.monthlyRevenueUsd),
    monthlyProfitUsd: amount(body.monthlyProfitUsd, { negative: true }),
    monthlyJobs: amount(body.monthlyJobs),
  };
  if (Object.values(next).some((v) => Number.isNaN(v))) return { error: "A budget figure must be a number, zero or more" };
  await HeadOfficeSetting.updateOne(
    { key: KEY },
    { $set: { budget: next, updated_by_name: admin.name || "" }, $setOnInsert: { key: KEY } },
    { upsert: true }
  );
  return settings();
}

async function setDigest(body = {}, admin = {}) {
  const to = (Array.isArray(body.to) ? body.to : String(body.to || "").split(/[,;\s]+/))
    .map((s) => String(s).trim().toLowerCase())
    .filter(Boolean);
  if (to.some((address) => !EMAIL.test(address))) return { error: "One of those is not an email address" };
  if (to.length > 10) return { error: "Ten addresses at most" };
  const hour = body.hour === undefined || body.hour === "" ? 7 : Number(body.hour);
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) return { error: "The hour must be between 0 and 23" };
  const enabled = body.enabled === true;
  if (enabled && !to.length) return { error: "Add at least one email address" };
  await HeadOfficeSetting.updateOne(
    { key: KEY },
    {
      $set: { "digest.enabled": enabled, "digest.to": to, "digest.hour": hour, updated_by_name: admin.name || "" },
      $setOnInsert: { key: KEY },
    },
    { upsert: true }
  );
  return settings();
}

/** Where the group stands against its budget for a month already added up. */
function budgetProgress(budget, total, month, now = new Date()) {
  if (!budget) return null;
  const [y, m] = month.split("-").map(Number);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const running = now.toISOString().slice(0, 7) === month;
  const factor = running ? daysInMonth / Math.max(1, now.getUTCDate()) : 1;
  const line = (target, actual) =>
    target == null
      ? null
      : {
          target,
          actual: round2(actual || 0),
          reached: target ? pct(actual || 0, target) : null,
          forecast: round2((actual || 0) * factor),
          forecast_reached: target ? pct((actual || 0) * factor, target) : null,
        };
  const lines = {
    revenue: line(budget.monthlyRevenueUsd, total.revenue_usd),
    profit: line(budget.monthlyProfitUsd, total.profit_usd),
    jobs: line(budget.monthlyJobs, total.jobs),
  };
  return lines.revenue || lines.profit || lines.jobs ? { ...lines, running, complete: total.complete !== false } : null;
}

// ---------------------------------------------------------------------------
// The daily summary by email
// ---------------------------------------------------------------------------

/** Sends the summary to the given addresses. Answers `{ sent }` or `{ error }`; never throws. */
async function sendDigest(to) {
  try {
    if (!to?.length) return { error: "Nobody to send it to" };
    if (!mailReady()) return { error: "The server has no mail account set up (AZURE_COMMUNICATION_CONNECTION_STRING, AZURE_EMAIL_FROM)" };
    const mail = await require("./superFinance").digest();
    const { EmailClient } = require("@azure/communication-email");
    const client = new EmailClient(process.env.AZURE_COMMUNICATION_CONNECTION_STRING);
    const poller = await client.beginSend({
      senderAddress: process.env.AZURE_EMAIL_FROM,
      content: { subject: mail.subject, plainText: mail.text, html: mail.html },
      recipients: { to: to.map((address) => ({ address })) },
    });
    await poller.pollUntilDone();
    return { sent: to.length };
  } catch (err) {
    return { error: String(err?.message || err).slice(0, 200) };
  }
}

const QATAR_OFFSET_MS = 3 * 3600 * 1000;
const qatarNow = (now = new Date()) => new Date(now.getTime() + QATAR_OFFSET_MS);

/**
 * Sends today's summary if it is due and has not gone out. Several server
 * instances may call this at once: the day is claimed in one atomic write,
 * so exactly one of them sends.
 */
async function sendDigestIfDue(now = new Date(), send = sendDigest) {
  const row = await settingRow();
  const digest = row.digest || {};
  if (!digest.enabled || !(digest.to || []).length) return { due: false };
  const local = qatarNow(now);
  const today = local.toISOString().slice(0, 10);
  if (local.getUTCHours() < (digest.hour ?? 7) || digest.lastSentDay === today) return { due: false };
  const claimed = await HeadOfficeSetting.findOneAndUpdate(
    { key: KEY, "digest.lastSentDay": { $ne: today } },
    { $set: { "digest.lastSentDay": today } }
  );
  if (!claimed) return { due: false };
  const result = await send(digest.to);
  await HeadOfficeSetting.updateOne(
    { key: KEY },
    { $set: { "digest.lastSentAt": result.sent ? now : digest.lastSentAt || null, "digest.lastError": result.error || "" } }
  );
  return { due: true, ...result };
}

/** The email for one or more urgent alerts. */
function urgentMail(alerts) {
  const lines = alerts.map((a) => `${a.country_name}: ${a.title}${a.detail ? ` (${a.detail})` : ""}`);
  const subject = alerts.length === 1 ? `Sanad RSA, urgent: ${lines[0]}` : `Sanad RSA: ${alerts.length} urgent alerts`;
  const text = `${lines.join("\n")}\n\nOpen head office: Alerts.`;
  const html = `<ul>${lines.map((l) => `<li>${l.replace(/[<>&]/g, "")}</li>`).join("")}</ul><p>Open head office: Alerts.</p>`;
  return { subject, text, html };
}

/** Sends a ready-made email. Answers `{ sent }` or `{ error }`; never throws. */
async function sendMail(to, mail) {
  try {
    if (!to?.length) return { error: "Nobody to send it to" };
    if (!mailReady()) return { error: "The server has no mail account set up" };
    const { EmailClient } = require("@azure/communication-email");
    const client = new EmailClient(process.env.AZURE_COMMUNICATION_CONNECTION_STRING);
    const poller = await client.beginSend({
      senderAddress: process.env.AZURE_EMAIL_FROM,
      content: { subject: mail.subject, plainText: mail.text, html: mail.html },
      recipients: { to: to.map((address) => ({ address })) },
    });
    await poller.pollUntilDone();
    return { sent: to.length };
  } catch (err) {
    return { error: String(err?.message || err).slice(0, 200) };
  }
}

/**
 * Emails urgent alerts that have not been emailed today, to the people who
 * get the daily summary. Each alert is claimed in one atomic write, so with
 * several server instances it still goes out once.
 */
async function sendUrgentIfNew(now = new Date(), send = sendMail) {
  const row = await settingRow();
  const digest = row.digest || {};
  if (!digest.enabled || digest.urgentToo === false || !(digest.to || []).length) return { sent: 0 };
  const today = qatarNow(now).toISOString().slice(0, 10);
  const { alerts } = await require("./superFinance").alertsAnswer({});
  const fresh = [];
  for (const alert of alerts.filter((a) => a.severity === "urgent")) {
    const key = `${today}|${alert.country}|${alert.kind}`;
    const claimed = await HeadOfficeSetting.findOneAndUpdate(
      { key: KEY, "digest.urgentSent": { $ne: key } },
      { $push: { "digest.urgentSent": { $each: [key], $slice: -200 } } }
    );
    if (claimed) fresh.push(alert);
  }
  if (!fresh.length) return { sent: 0 };
  const result = await send(digest.to, urgentMail(fresh));
  if (result.error) await HeadOfficeSetting.updateOne({ key: KEY }, { $set: { "digest.lastError": result.error } });
  return { sent: result.sent ? fresh.length : 0, alerts: fresh.map((a) => a.kind), error: result.error };
}

module.exports = {
  sendUrgentIfNew,
  pricesAnswer,
  marketingAnswer,
  currentAnnouncements,
  listAnnouncements,
  createAnnouncement,
  endAnnouncement,
  settings,
  setBudget,
  setDigest,
  budgetProgress,
  sendDigest,
  sendDigestIfDue,
  mailReady,
};
