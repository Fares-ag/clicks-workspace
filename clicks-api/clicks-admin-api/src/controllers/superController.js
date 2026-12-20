/**
 * Head office (Super Admin only): the markets side by side.
 *
 *   GET /api/super/comparison?from=&to=
 *
 * One row per market, the same measures in each. Counts, minutes and rates
 * can be compared across rows. Money cannot: each market's revenue is in its
 * own currency and says so, and nothing here adds one market's money to
 * another's or converts it. There is no total row.
 */
const {
  Job,
  SOSRequest,
  Technician,
  Customer,
  CustomerSubscription,
  Country,
  CoverageMiss,
  Admin,
  AdminAuditLog,
} = require("../../../clicks-shared/models");
const {
  listCountries,
  countryMatch,
  countryCodeOf,
  marketFlags,
  countryFlagsFromLaunchFlags,
  normalizeCode,
} = require("../../../clicks-shared/services/countryRegistry");
const zones = require("../../../clicks-shared/services/countryZones");
const { recordAudit } = require("../utils/auditLog");
const { serialize: serializeCountry } = require("./countryController");
const {
  runInCountryScope,
  runUnscoped,
} = require("../../../clicks-shared/utils/countryContext");
const { startOfBusinessDay } = require("../../../clicks-shared/utils/businessClock");
const { adminsWorkingIn } = require("../services/superStaff");
const { revenueForDayWindow } = require("../../../clicks-shared/utils/dashboardRevenue");
const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");

const metric = (value, unit, currency = null) => ({ value, unit, currency });
const { toUsd } = require("../../../clicks-shared/services/currencyUsd");

function round(n, places = 1) {
  if (n == null || !Number.isFinite(n)) return null;
  const f = 10 ** places;
  return Math.round(n * f) / f;
}

function median(values) {
  const sorted = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function parseDate(raw) {
  if (raw == null || raw === "") return null;
  const d = new Date(String(raw));
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * One market's row. Runs inside that market, so every query below only sees
 * its rows.
 */
async function rowFor(country, { from, to }) {
  const now = new Date();
  // Without a range: today, by the market's own clock.
  const start = from || startOfBusinessDay(country.timezone, now);
  const end = to || now;
  const created = { createdAt: { $gte: start, $lte: end } };

  const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  const [roster, online, jobs, cancelled, assignedJobs, sosWaiting, revenue, everHadJobs, refusedPins] =
    await Promise.all([
      Technician.countDocuments({ isActive: true, applicationStatus: "Approved" }),
      Technician.countDocuments({ isActive: true, currentStatus: { $in: ["Online", "On Job"] } }),
      Job.countDocuments(created),
      Job.countDocuments({ ...created, job_status: "cancelled" }),
      Job.find({ ...created, assigned_at: { $ne: null } })
        .select("createdAt assigned_at sos_request_id service_request_id")
        .lean(),
      SOSRequest.countDocuments({ status: "pending" }),
      revenueForDayWindow(Job, start, end),
      Job.exists({}),
      // Not a market-owned collection: counted for this market by name.
      CoverageMiss.countDocuments({ countryCode: country.code, at: { $gte: weekAgo } }),
    ]);

  const minutes = (j) => (new Date(j.assigned_at) - new Date(j.createdAt)) / 60000;
  const fromSos = assignedJobs.filter((j) => j.sos_request_id).map(minutes);
  const booked = assignedJobs.filter((j) => !j.sos_request_id && j.service_request_id).map(minutes);

  // Packages: only where the market sells them.
  const flags = marketFlags(country, serverSwitchesAllOn());
  let attach = null;
  if (flags.customerMembership) {
    const [holders, customers] = await Promise.all([
      CustomerSubscription.distinct("customer_id", { status: "active" }),
      Customer.countDocuments({ ...countryMatch(country.code), deleted_at: null }),
    ]);
    attach = customers > 0 ? round((holders.length / customers) * 100) : null;
  }

  return {
    code: country.code,
    // The country's own name: the brand is the same in every country.
    name: country.names?.en || country.code,
    brandName: country.brandName,
    currency: country.currency,
    timezone: country.timezone,
    window: { from: start.toISOString(), to: end.toISOString() },
    // live: open. paused: closed after having worked. launching: not opened yet.
    status: country.active ? "live" : everHadJobs ? "paused" : "launching",
    techs_online: metric(online, "people"),
    techs_roster: metric(roster, "people"),
    jobs: metric(jobs, "count"),
    jobs_per_online_tech: metric(online > 0 ? round(jobs / online, 2) : null, "ratio"),
    median_minutes_to_assign_sos: metric(round(median(fromSos)), "minutes"),
    median_minutes_to_assign_booked: metric(round(median(booked)), "minutes"),
    cancel_rate: metric(jobs > 0 ? round((cancelled / jobs) * 100) : null, "percent"),
    sos_waiting: metric(sosWaiting, "count"),
    // Pins refused for being outside every zone, nearest to this market.
    pins_outside_zone_7d: metric(refusedPins, "count"),
    // In this market's own currency. Never add this across rows.
    // The country's own currency, with US dollars beside it.
    revenue: { ...metric(round(revenue, 2), "money", country.currency), usd: toUsd(revenue, country) },
    membership_attach: metric(attach, "percent"),
  };
}

/**
 * The admin server does not own the launch switches (the customer server
 * does), so a market that follows the server is read from its recorded
 * switches here.
 */
function serverSwitchesAllOn() {
  // Every server-wide switch counted as on: only the market's own decide.
  return countryFlagsFromLaunchFlags({
    publicSos: true,
    publicSignup: true,
    customerMembership: true,
    skipcash: true,
    membershipCard: true,
    membershipAutoRenew: true,
    savedCards: true,
  });
}

// GET /api/super/comparison
async function comparison(req, res) {
  try {
    const from = parseDate(req.query.from);
    const to = parseDate(req.query.to);
    if ((req.query.from && !from) || (req.query.to && !to) || (from && to && from > to)) {
      return res.status(400).json({ message: "from and to must be dates, from before to", code: "INVALID_RANGE" });
    }
    const countries = await runUnscoped(() => listCountries());
    const rows = [];
    for (const country of countries) {
      // One market at a time, each inside its own scope.
      rows.push(await runInCountryScope(country, () => rowFor(country, { from, to })));
    }
    // No totals on purpose: see the note at the top of this file.
    res.json({ countries: rows });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to load the comparison" });
  }
}

// ---------------------------------------------------------------------------
// 30 days of one measure, country by country
// ---------------------------------------------------------------------------

const SERIES = {
  jobs: "count",
  cancel_rate: "percent",
  revenue: "money",
};

/** The start of each of the last `days` local days, oldest first, plus "now". */
function dayEdges(timezone, days, now) {
  const edges = [];
  let cursor = startOfBusinessDay(timezone, now);
  for (let i = 0; i < days; i += 1) {
    edges.unshift(cursor);
    // The day before: one millisecond earlier is inside it, whatever its length.
    cursor = startOfBusinessDay(timezone, new Date(cursor.getTime() - 1));
  }
  edges.push(now);
  return edges;
}

function bucketOf(edges, at) {
  const t = new Date(at).getTime();
  for (let i = edges.length - 2; i >= 0; i -= 1) {
    if (t >= edges[i].getTime()) return i;
  }
  return -1;
}

async function seriesFor(country, metricName, days) {
  const now = new Date();
  const edges = dayEdges(country.timezone, days, now);
  const from = edges[0];
  const points = edges.slice(0, -1).map((start) => ({ date: start.toISOString(), value: 0 }));

  if (metricName === "revenue") {
    const paid = await Job.find({
      job_status: "completed",
      $or: [{ paid_at: { $gte: from } }, { paid_at: { $exists: false }, completed_at: { $gte: from } }],
    })
      .select("price paid_at completed_at")
      .lean();
    for (const job of paid) {
      const i = bucketOf(edges, job.paid_at || job.completed_at);
      if (i >= 0) points[i].value += Number(job.price) || 0;
    }
    for (const p of points) {
      p.value = round(p.value, 2);
      p.usd = toUsd(p.value, country);
    }
  } else {
    const made = await Job.find({ createdAt: { $gte: from } }).select("createdAt job_status").lean();
    const cancelled = points.map(() => 0);
    for (const job of made) {
      const i = bucketOf(edges, job.createdAt);
      if (i < 0) continue;
      points[i].value += 1;
      if (job.job_status === "cancelled") cancelled[i] += 1;
    }
    if (metricName === "cancel_rate") {
      points.forEach((p, i) => {
        p.value = p.value > 0 ? round((cancelled[i] / p.value) * 100) : null;
      });
    }
  }
  return {
    code: country.code,
    name: country.names?.en || country.code,
    brandName: country.brandName,
    // Money is in this country's own currency. Never add it across countries.
    currency: metricName === "revenue" ? country.currency : null,
    points,
  };
}

// GET /api/super/series?metric=jobs|cancel_rate|revenue&days=30
async function series(req, res) {
  try {
    const metricName = String(req.query.metric || "");
    if (!SERIES[metricName]) {
      return res.status(400).json({
        message: `metric must be one of: ${Object.keys(SERIES).join(", ")}`,
        code: "INVALID_METRIC",
      });
    }
    const days = Math.min(90, Math.max(2, Math.trunc(Number(req.query.days)) || 30));
    const countries = await runUnscoped(() => listCountries());
    const out = [];
    for (const country of countries) {
      out.push(await runInCountryScope(country, () => seriesFor(country, metricName, days)));
    }
    res.json({ metric: metricName, unit: SERIES[metricName], days, countries: out });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to load the series" });
  }
}

// ---------------------------------------------------------------------------
// Entering a country
// ---------------------------------------------------------------------------

/**
 * POST /api/super/enter-country { code }
 * Head office is about to work inside one country. Nothing is unlocked here
 * (X-Country already works for a Super Admin); this writes down that they
 * went in, every time, before the admin opens.
 */
async function enterCountry(req, res) {
  try {
    const code = normalizeCode(req.body?.code);
    const country = code ? await Country.findOne({ code }).lean() : null;
    if (!country) {
      return res.status(404).json({ message: "Country not found", code: "COUNTRY_NOT_FOUND" });
    }
    const self = await Admin.findById(req.user.id).select("countryCode").lean();
    await recordAudit({
      req,
      // Filed under the market that was entered.
      countryCode: country.code,
      action: "admin_country_enter",
      entityType: "Country",
      entityId: country._id,
      changes: { country: { from: countryCodeOf(self), to: country.code } },
    });
    res.json({ country: serializeCountry(country) });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to enter the country" });
  }
}

// ---------------------------------------------------------------------------
// Zones: draft, publish, earlier versions
// ---------------------------------------------------------------------------

function zoneFailure(res, err, req) {
  const status = err.status || 500;
  if (status >= 500) captureHandledError(err, req);
  return res.status(status).json({
    message: status >= 500 ? "That did not work. Try again." : err.message,
    ...(err.code ? { code: err.code } : {}),
  });
}

// GET /api/super/countries/:code/zones
async function listZones(req, res) {
  try {
    res.json({ zones: await zones.listZones(req.params.code) });
  } catch (err) {
    zoneFailure(res, err, req);
  }
}

// PUT /api/super/countries/:code/zones/:zoneId { name, draft }
async function saveZoneDraft(req, res) {
  try {
    const { country, zone } = await zones.saveDraft(req.params.code, req.params.zoneId, req.body || {});
    await recordAudit({
      req,
      action: "zone.draft",
      entityType: "Country",
      entityId: country._id,
      changes: { code: country.code, zone: zone.id, zone_name: zone.name },
    });
    res.json({ zones: await zones.listZones(country.code) });
  } catch (err) {
    zoneFailure(res, err, req);
  }
}

// POST /api/super/countries/:code/zones/:zoneId/publish
async function publishZone(req, res) {
  try {
    const { country, zone, version } = await zones.publishZone(
      req.params.code,
      req.params.zoneId,
      req.user.id
    );
    await recordAudit({
      req,
      action: "zone.publish",
      entityType: "Country",
      entityId: country._id,
      changes: { code: country.code, zone: zone.id, zone_name: zone.name, version },
    });
    res.json({ version, zones: await zones.listZones(country.code) });
  } catch (err) {
    zoneFailure(res, err, req);
  }
}

// POST /api/super/countries/:code/zones/:zoneId/restore { version }
async function restoreZone(req, res) {
  try {
    const { country, zone, version, restoredFrom } = await zones.restoreZoneVersion(
      req.params.code,
      req.params.zoneId,
      req.body?.version,
      req.user.id
    );
    await recordAudit({
      req,
      action: "zone.restore",
      entityType: "Country",
      entityId: country._id,
      changes: {
        code: country.code,
        zone: zone.id,
        zone_name: zone.name,
        version: restoredFrom,
        published_as: version,
      },
    });
    res.json({ version, zones: await zones.listZones(country.code) });
  } catch (err) {
    zoneFailure(res, err, req);
  }
}

// POST /api/super/countries/:code/zones/:zoneId/unpublish
async function unpublishZone(req, res) {
  try {
    const { country, zone } = await zones.unpublishZone(req.params.code, req.params.zoneId);
    await recordAudit({
      req,
      action: "zone.unpublish",
      entityType: "Country",
      entityId: country._id,
      changes: { code: country.code, zone: zone.id },
    });
    res.json({ zones: await zones.listZones(country.code) });
  } catch (err) {
    zoneFailure(res, err, req);
  }
}

// ---------------------------------------------------------------------------
// Activity and staff
// ---------------------------------------------------------------------------

const HEAD_OFFICE_ACTIONS = [
  "admin_country_enter",
  "admin_country_switch",
  "country.create",
  "country.update",
  "country.open",
  "country.pause",
  "zone.draft",
  "zone.publish",
  "zone.restore",
  "zone.unpublish",
  // Head office's People page (services/superStaff.js).
  "staff_create",
  "staff_access_change",
  "staff_active",
  "staff_password",
];

// GET /api/super/audit?limit=50
async function audit(req, res) {
  try {
    const limit = Math.min(200, Math.max(1, Math.trunc(Number(req.query.limit)) || 50));
    // Head office's own record, whichever market each step was filed under.
    const rows = await runUnscoped(() =>
      AdminAuditLog.find({ action: { $in: HEAD_OFFICE_ACTIONS } })
        .sort({ at: -1 })
        .limit(limit)
        .populate("admin_id", "firstName lastName")
        .lean()
    );
    const countries = await Country.find({}).select("code").lean();
    const codeById = new Map(countries.map((c) => [String(c._id), c.code]));
    res.json({
      entries: rows.map((row) => ({
        id: String(row._id),
        at: row.at,
        action: row.action,
        admin_name: row.admin_id
          ? `${row.admin_id.firstName || ""} ${row.admin_id.lastName || ""}`.trim()
          : "",
        country:
          row.changes?.country?.to ||
          (typeof row.changes?.code === "string" ? row.changes.code : row.changes?.code?.to) ||
          codeById.get(String(row.entity_id)) ||
          row.countryCode ||
          null,
        changes: row.changes || null,
        source: row.source || null,
      })),
    });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to load the activity" });
  }
}

// GET /api/super/staff: who runs each country, and how many people work there.
async function staff(req, res) {
  try {
    const countries = await runUnscoped(() => listCountries());
    const out = [];
    for (const country of countries) {
      const person = (g) => ({
        id: String(g._id),
        name: (g.name || `${g.firstName || ""} ${g.lastName || ""}`).trim(),
        email: g.email,
      });
      const [team, financeUsers, technicians] = await Promise.all([
        // Everyone who works here, with their role here: a person who also
        // works in another country is counted in both.
        adminsWorkingIn(country.code, { select: "firstName lastName email" }),
        // The country's own finance team (the finance portal's users), with
        // those who work here from another home country.
        runInCountryScope(country, () =>
          require("../../../clicks-shared/models").FinanceUser.find({ isActive: { $ne: false } })
            .select("name email")
            .lean()
        ),
        runInCountryScope(country, () => Technician.countDocuments({ isActive: { $ne: false } })),
      ]);
      const gms = team.filter((a) => a.roleHere === "Country GM");
      // The country's own admins: everything an admin does, inside this country.
      const admins = team.filter((a) => a.roleHere === "Admin");
      const dispatchers = team.length - gms.length - admins.length;
      out.push({
        code: country.code,
        name: country.names?.en || country.code,
        brandName: country.brandName,
        country_gms: gms.map(person),
        admins: admins.map(person),
        finance_users: financeUsers.map(person),
        dispatchers,
        technicians,
      });
    }
    res.json({ countries: out });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to load the staff" });
  }
}

module.exports = {
  comparison,
  series,
  enterCountry,
  listZones,
  saveZoneDraft,
  publishZone,
  restoreZone,
  unpublishZone,
  audit,
  staff,
};
