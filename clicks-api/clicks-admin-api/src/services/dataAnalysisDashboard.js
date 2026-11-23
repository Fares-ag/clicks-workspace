/**
 * Everything the Data Analysis Overview shows, from ONE read of the jobs.
 *
 * The other analysis endpoints each run three to six aggregations over the
 * same jobs. The Overview needs a dozen cuts of them (trend, issues, services,
 * sources, areas, hours, payments, ratings, technicians...), so instead of a
 * dozen passes in the database it reads the matching jobs once, with only the
 * small fields it needs, and does every cut in memory in a single loop. The
 * result is cached like the other endpoints.
 */
const Job = require("clicks-shared/models/Job");
const Technician = require("clicks-shared/models/Technician");
const {
  normalizeJobVehicle,
  normalizeJobIssue,
  normalizeJobType,
  normalizeLocationArea,
  normalizePlate,
} = require("clicks-shared/utils/dataCleaning");
const { parseFilters, buildJobMatch } = require("./dataAnalysisFilters");
const { QATAR_OFFSET_MS } = require("../utils/qatarDay");

const FACT_FIELDS =
  "issue jobType vehicleMake vehicleModel source location licensePlate price search_phone " +
  "dateTime completed_at assigned_at accepted_at arrived_at started_at payment_method rating " +
  "assignedTechnician legacyTechnicianName locationCoordinates.coordinates";

/** Above this many jobs the answer is marked as a sample (never seen so far). */
const FACT_LIMIT = 60000;
const READ_TIME_LIMIT_MS = 20000;
const DAY_MS = 24 * 60 * 60 * 1000;
const WEEKDAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTH_LABELS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

function round2(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function pct(part, whole) {
  if (!whole) return 0;
  return Number(((part / whole) * 100).toFixed(1));
}

/** Change against the previous period, in percent. Null when there is nothing to compare with. */
function change(now, before) {
  if (before == null || !Number.isFinite(before) || before === 0) return null;
  return Number((((now - before) / before) * 100).toFixed(1));
}

function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function durationStats(minutes) {
  if (!minutes.length) return { jobs: 0, median: null, average: null };
  const total = minutes.reduce((sum, value) => sum + value, 0);
  return {
    jobs: minutes.length,
    median: Math.round(median(minutes)),
    average: Math.round(total / minutes.length),
  };
}

/** Remembers a normalizer's answers for the length of one request. */
function remember(fn) {
  const seen = new Map();
  return (key, ...rest) => {
    const hit = seen.get(key);
    if (hit !== undefined) return hit;
    const value = fn(key, ...rest);
    seen.set(key, value);
    return value;
  };
}

/** The moment a job counts for, shifted so UTC getters read Qatar time. */
function qatarClock(job) {
  const at = job.completed_at || job.dateTime;
  if (!at) return null;
  const time = new Date(at).getTime();
  return Number.isFinite(time) ? new Date(time + QATAR_OFFSET_MS) : null;
}

function ymd(date) {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(
    date.getUTCDate()
  ).padStart(2, "0")}`;
}

/** Day for up to six weeks, week for up to six months, month beyond that. */
function pickGrain(filters, firstSeen, lastSeen) {
  const from = filters.from ? filters.from.getTime() : firstSeen;
  const to = filters.to ? filters.to.getTime() : lastSeen;
  if (from == null || to == null) return "month";
  const days = Math.round((to - from) / DAY_MS) + 1;
  if (days <= 45) return "day";
  if (days <= 180) return "week";
  return "month";
}

function bucketStart(clock, grain) {
  const day = new Date(Date.UTC(clock.getUTCFullYear(), clock.getUTCMonth(), clock.getUTCDate()));
  if (grain === "month") return new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), 1));
  if (grain === "week") {
    // Weeks start on Sunday, as the working week does in Qatar.
    return new Date(day.getTime() - day.getUTCDay() * DAY_MS);
  }
  return day;
}

function nextBucket(start, grain) {
  if (grain === "month") return new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1));
  return new Date(start.getTime() + (grain === "week" ? 7 : 1) * DAY_MS);
}

function bucketLabel(start, grain) {
  const month = MONTH_LABELS[start.getUTCMonth()];
  if (grain === "month") return `${month} ${start.getUTCFullYear()}`;
  return `${start.getUTCDate()} ${month}`;
}

/** A continuous series: periods with no jobs are zeros, not gaps. */
function buildTrend(buckets, grain, filters) {
  const keys = [...buckets.keys()].sort();
  if (!keys.length) return [];
  let cursor = new Date(`${keys[0]}T00:00:00.000Z`);
  let end = new Date(`${keys[keys.length - 1]}T00:00:00.000Z`);
  if (filters.from) {
    const first = bucketStart(new Date(filters.from.getTime()), grain);
    if (first.getTime() < cursor.getTime()) cursor = first;
  }
  if (filters.to) {
    const last = bucketStart(new Date(Math.min(filters.to.getTime(), Date.now() + QATAR_OFFSET_MS)), grain);
    if (last.getTime() > end.getTime()) end = last;
  }
  const items = [];
  for (let guard = 0; cursor.getTime() <= end.getTime() && guard < 800; guard += 1) {
    const key = ymd(cursor);
    const row = buckets.get(key) || { jobs: 0, revenue: 0 };
    items.push({
      key,
      label: bucketLabel(cursor, grain),
      jobs: row.jobs,
      revenue: round2(row.revenue),
      avgTicket: row.jobs ? round2(row.revenue / row.jobs) : 0,
    });
    cursor = nextBucket(cursor, grain);
  }
  // A week or month the period only partly covers reads as a fall (or a slow
  // start) on the chart when it is nothing of the kind. Say so.
  if (items.length && grain !== "day") {
    const firstStart = new Date(`${items[0].key}T00:00:00.000Z`).getTime();
    if (filters.from && filters.from.getTime() - firstStart >= DAY_MS) items[0].partial = true;
    const lastStart = new Date(`${items[items.length - 1].key}T00:00:00.000Z`);
    const lastEnd = nextBucket(lastStart, grain).getTime();
    const nowQatar = Date.now() + QATAR_OFFSET_MS;
    const periodEnd = filters.to ? Math.min(filters.to.getTime(), nowQatar) : nowQatar;
    if (lastEnd - periodEnd >= DAY_MS) items[items.length - 1].partial = true;
  }
  return items;
}

function addTo(map, key, base, price) {
  const row = map.get(key) || { ...base, count: 0, revenue: 0 };
  row.count += 1;
  row.revenue += price;
  map.set(key, row);
  return row;
}

function ranked(map, limit) {
  const rows = [...map.values()].sort((a, b) => b.count - a.count || b.revenue - a.revenue);
  const total = rows.reduce((sum, row) => sum + row.count, 0);
  const out = (limit ? rows.slice(0, limit) : rows).map((row) => ({
    ...row,
    revenue: round2(row.revenue),
    avgTicket: row.count ? round2(row.revenue / row.count) : 0,
    share: pct(row.count, total),
  }));
  return out;
}

/** The same length of time immediately before the chosen range. */
function previousRange(filters) {
  if (!filters.from || !filters.to) return null;
  const length = filters.to.getTime() - filters.from.getTime() + DAY_MS;
  return {
    from: new Date(filters.from.getTime() - length),
    to: new Date(filters.from.getTime() - DAY_MS),
  };
}

async function previousTotals(filters, resolveMatch) {
  const range = previousRange(filters);
  if (!range) return null;
  const match = await resolveMatch({ ...filters, ...range });
  const rows = await Job.aggregate([
    { $match: match },
    {
      $group: {
        _id: { $ifNull: ["$search_phone", ""] },
        jobs: { $sum: 1 },
        revenue: { $sum: { $ifNull: ["$price", 0] } },
      },
    },
  ]).option({ maxTimeMS: READ_TIME_LIMIT_MS });
  const jobs = rows.reduce((sum, row) => sum + row.jobs, 0);
  const revenue = rows.reduce((sum, row) => sum + row.revenue, 0);
  return {
    from: range.from,
    to: range.to,
    jobs,
    revenue: round2(revenue),
    avgTicket: jobs ? round2(revenue / jobs) : 0,
    uniqueCustomers: rows.filter((row) => row._id).length,
  };
}

/** Customers whose first job ever falls inside the range, against those seen before it. */
async function newAndReturning(filters, phones, resolveMatch) {
  if (!filters.from || !phones.length) return null;
  const allTime = await resolveMatch({ ...filters, from: null, to: null });
  const dateField = filters.jobStatus === "completed" ? "$completed_at" : "$dateTime";
  const earlier = await Job.aggregate([
    { $match: { ...allTime, search_phone: { $in: phones } } },
    { $group: { _id: "$search_phone", first: { $min: dateField } } },
  ]).option({ maxTimeMS: READ_TIME_LIMIT_MS });
  const start = filters.from.getTime() - QATAR_OFFSET_MS;
  let returning = 0;
  for (const row of earlier) {
    if (row.first && new Date(row.first).getTime() < start) returning += 1;
  }
  return { new: phones.length - returning, returning };
}

/** How jobs created in the range ended up: used for the cancellation rate. */
async function statusMix(filters, resolveMatch) {
  const match = await resolveMatch({ ...filters, jobStatus: "all" });
  const rows = await Job.aggregate([
    { $match: match },
    { $group: { _id: "$job_status", count: { $sum: 1 } } },
  ]).option({ maxTimeMS: READ_TIME_LIMIT_MS });
  const total = rows.reduce((sum, row) => sum + row.count, 0);
  const cancelled = rows
    .filter((row) => row._id === "cancelled")
    .reduce((sum, row) => sum + row.count, 0);
  return {
    total,
    cancelled,
    cancelRate: pct(cancelled, total),
    items: rows
      .map((row) => ({ status: row._id || "unknown", count: row.count, share: pct(row.count, total) }))
      .sort((a, b) => b.count - a.count),
  };
}

async function technicianNames(ids) {
  if (!ids.length) return new Map();
  const rows = await Technician.find({ _id: { $in: ids } })
    .select("firstName lastName")
    .lean();
  return new Map(
    rows.map((row) => [String(row._id), `${row.firstName || ""} ${row.lastName || ""}`.trim()])
  );
}

/**
 * @param {object} query request query
 * @param {{ aliases: object, sources: Map<string,string>, resolveMatch: (filters: object) => Promise<object> }} deps
 */
async function computeDashboard(query, { aliases, sources, resolveMatch }) {
  const filters = parseFilters(query);
  const match = await resolveMatch(filters);

  const [jobs, previous, statuses] = await Promise.all([
    Job.find(match).select(FACT_FIELDS).limit(FACT_LIMIT).maxTimeMS(READ_TIME_LIMIT_MS).lean(),
    previousTotals(filters, resolveMatch),
    statusMix(filters, resolveMatch),
  ]);

  const issueOf = remember((raw) => normalizeJobIssue(raw, "", aliases.issue));
  const typeOf = remember((raw) => normalizeJobType(raw));
  const areaOf = remember((raw) => normalizeLocationArea(raw, null, aliases.area));
  const vehicleOf = remember((key, make, model) => normalizeJobVehicle({ make, model }));

  const issues = new Map();
  const services = new Map();
  const sourceRows = new Map();
  const areas = new Map();
  const makes = new Map();
  const payments = new Map();
  const technicians = new Map();
  const customers = new Map();
  const buckets = new Map();
  const hours = Array.from({ length: 24 }, (_, hour) => ({ hour, count: 0, revenue: 0 }));
  const weekdays = WEEKDAY_LABELS.map((label, i) => ({ weekday: i + 1, label, count: 0, revenue: 0 }));
  const matrix = Array.from({ length: 7 }, () => Array(24).fill(0));
  const ratingCounts = [0, 0, 0, 0, 0];
  const arrival = [];
  const onSite = [];

  let revenue = 0;
  let ratingSum = 0;
  let rated = 0;
  let unmatchedIssues = 0;
  let unmatchedVehicles = 0;
  let missingPlate = 0;
  let missingCoords = 0;
  let firstSeen = null;
  let lastSeen = null;
  const clocks = new Array(jobs.length);

  for (let i = 0; i < jobs.length; i += 1) {
    const job = jobs[i];
    const price = Number(job.price) || 0;
    revenue += price;

    const issue = issueOf(job.issue || "");
    if (issue.canonicalIssueId === "unmapped") unmatchedIssues += 1;
    addTo(issues, issue.canonicalIssueId, {
      id: issue.canonicalIssueId,
      label: issue.canonicalIssueLabel,
      jobType: issue.suggestedJobType,
    }, price);

    const type = typeOf(job.jobType || "");
    const typeLabel = type.canonicalJobType || "Unmapped";
    addTo(services, typeLabel, { jobType: typeLabel }, price);

    const sourceId = job.source ? String(job.source) : "";
    addTo(sourceRows, sourceId || "unknown", {
      sourceId,
      name: sources.get(sourceId) || "Unknown",
    }, price);

    const area = areaOf(job.location || "");
    addTo(areas, area.areaId, { areaId: area.areaId, areaLabel: area.areaLabel }, price);

    const make = job.vehicleMake || "";
    const model = job.vehicleModel || "";
    const vehicle = vehicleOf(`${make}\u0001${model}`, make, model);
    if (!vehicle.canonicalMake) unmatchedVehicles += 1;
    const makeLabel = vehicle.canonicalMake || "Unmapped";
    addTo(makes, makeLabel, { make: makeLabel }, price);

    if (!normalizePlate(job.licensePlate).canonicalPlate) missingPlate += 1;
    const coords = job.locationCoordinates && job.locationCoordinates.coordinates;
    if (!Array.isArray(coords) || coords.length < 2) missingCoords += 1;

    const method = job.payment_method || "unknown";
    addTo(payments, method, { method }, price);

    const phone = job.search_phone || "";
    if (phone) {
      const row = customers.get(phone) || { jobs: 0, revenue: 0 };
      row.jobs += 1;
      row.revenue += price;
      customers.set(phone, row);
    }

    const rating = Number(job.rating);
    if (rating >= 1 && rating <= 5) {
      ratingCounts[Math.round(rating) - 1] += 1;
      ratingSum += rating;
      rated += 1;
    }

    const sent = job.assigned_at || job.accepted_at;
    let arrivalMinutes = null;
    if (sent && job.arrived_at) {
      const minutes = (new Date(job.arrived_at).getTime() - new Date(sent).getTime()) / 60000;
      // Outside 0..24 h is a clock or data-entry slip, not a response time.
      if (minutes > 0 && minutes < 24 * 60) {
        arrivalMinutes = minutes;
        arrival.push(minutes);
      }
    }
    if (job.started_at && job.completed_at) {
      const minutes =
        (new Date(job.completed_at).getTime() - new Date(job.started_at).getTime()) / 60000;
      if (minutes > 0 && minutes < 24 * 60) onSite.push(minutes);
    }

    const techId = job.assignedTechnician ? String(job.assignedTechnician) : "";
    const techKey = techId || (job.legacyTechnicianName ? `name:${job.legacyTechnicianName}` : "");
    if (techKey) {
      const row =
        technicians.get(techKey) ||
        {
          technicianId: techId,
          name: techId ? "" : job.legacyTechnicianName,
          count: 0,
          revenue: 0,
          ratingSum: 0,
          rated: 0,
          arrivalSum: 0,
          arrivals: 0,
        };
      row.count += 1;
      row.revenue += price;
      if (rating >= 1 && rating <= 5) {
        row.ratingSum += rating;
        row.rated += 1;
      }
      if (arrivalMinutes != null) {
        row.arrivalSum += arrivalMinutes;
        row.arrivals += 1;
      }
      technicians.set(techKey, row);
    }

    const clock = qatarClock(job);
    clocks[i] = clock;
    if (clock) {
      const time = clock.getTime();
      if (firstSeen == null || time < firstSeen) firstSeen = time;
      if (lastSeen == null || time > lastSeen) lastSeen = time;
      const hour = clock.getUTCHours();
      const weekday = clock.getUTCDay();
      hours[hour].count += 1;
      hours[hour].revenue += price;
      weekdays[weekday].count += 1;
      weekdays[weekday].revenue += price;
      matrix[weekday][hour] += 1;
    }
  }

  const grain = pickGrain(filters, firstSeen, lastSeen);
  for (let i = 0; i < jobs.length; i += 1) {
    const clock = clocks[i];
    if (!clock) continue;
    const key = ymd(bucketStart(clock, grain));
    const row = buckets.get(key) || { jobs: 0, revenue: 0 };
    row.jobs += 1;
    row.revenue += Number(jobs[i].price) || 0;
    buckets.set(key, row);
  }

  const jobCount = jobs.length;
  const uniqueCustomers = customers.size;
  let repeatCustomers = 0;
  let repeatRevenue = 0;
  for (const row of customers.values()) {
    if (row.jobs >= 2) {
      repeatCustomers += 1;
      repeatRevenue += row.revenue;
    }
  }

  const techIds = [...technicians.values()].map((row) => row.technicianId).filter(Boolean);
  const [names, customerSplit] = await Promise.all([
    technicianNames(techIds),
    newAndReturning(filters, [...customers.keys()], resolveMatch),
  ]);

  let busiest = null;
  for (let weekday = 0; weekday < 7; weekday += 1) {
    for (let hour = 0; hour < 24; hour += 1) {
      const count = matrix[weekday][hour];
      if (count > 0 && (!busiest || count > busiest.count)) {
        busiest = { weekday: weekday + 1, label: WEEKDAY_LABELS[weekday], hour, count };
      }
    }
  }

  const avgTicket = jobCount ? round2(revenue / jobCount) : 0;

  return {
    generatedAt: new Date().toISOString(),
    sampled: jobCount >= FACT_LIMIT,
    jobs: jobCount,
    revenue: round2(revenue),
    avgTicket,
    uniqueCustomers,
    repeatCustomers,
    repeatRate: pct(repeatCustomers, uniqueCustomers),
    repeatRevenueShare: pct(repeatRevenue, revenue),
    coverage: {
      issueMatched: pct(jobCount - unmatchedIssues, jobCount),
      vehicleMatched: pct(jobCount - unmatchedVehicles, jobCount),
      hasPlate: pct(jobCount - missingPlate, jobCount),
      hasCoords: pct(jobCount - missingCoords, jobCount),
    },
    previous,
    changes: previous
      ? {
          jobs: change(jobCount, previous.jobs),
          revenue: change(revenue, previous.revenue),
          avgTicket: change(avgTicket, previous.avgTicket),
          uniqueCustomers: change(uniqueCustomers, previous.uniqueCustomers),
        }
      : null,
    trend: { grain, items: buildTrend(buckets, grain, filters) },
    topIssues: ranked(issues, 8),
    services: ranked(services, 8),
    sources: ranked(sourceRows, 8),
    topAreas: ranked(areas, 8),
    topMakes: ranked(makes, 8),
    payments: ranked(payments, 6),
    time: {
      hours: hours.map((row) => ({ ...row, revenue: round2(row.revenue) })),
      weekdays: weekdays.map((row) => ({ ...row, revenue: round2(row.revenue) })),
      matrix,
      busiest,
    },
    ratings: {
      rated,
      average: rated ? Number((ratingSum / rated).toFixed(2)) : null,
      ratedShare: pct(rated, jobCount),
      distribution: ratingCounts.map((count, i) => ({ stars: i + 1, count, share: pct(count, rated) })),
    },
    durations: {
      arrival: durationStats(arrival),
      onSite: durationStats(onSite),
    },
    technicians: [...technicians.values()]
      .sort((a, b) => b.count - a.count)
      .slice(0, 8)
      .map((row) => ({
        technicianId: row.technicianId,
        name: row.name || names.get(row.technicianId) || "Unknown",
        count: row.count,
        revenue: round2(row.revenue),
        rating: row.rated ? Number((row.ratingSum / row.rated).toFixed(2)) : null,
        rated: row.rated,
        arrivalMinutes: row.arrivals ? Math.round(row.arrivalSum / row.arrivals) : null,
      })),
    customerSplit,
    statuses,
  };
}

module.exports = { computeDashboard, pickGrain, bucketStart, buildTrend, previousRange, change };
