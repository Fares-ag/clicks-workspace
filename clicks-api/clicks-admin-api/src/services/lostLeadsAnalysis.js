const Lead = require("clicks-shared/models/Lead");
const LostLeadReview = require("clicks-shared/models/LostLeadReview");
const { parseFilters } = require("./dataAnalysisFilters");
const { startOfQatarDay, endOfQatarDay } = require("../utils/qatarDay");

/**
 * Data Analysis > Lost leads: the latest reading of the country's lost leads
 * (models/LostLeadReview.js), counted for the chosen period by when the
 * inquiry came in, beside all leads that came in over the same days.
 */

const WANT_LABELS = {
  battery: "Battery",
  tyre_repair: "Puncture / flat tyre",
  tyre_new: "New tyres / rims",
  jump_start: "Jump start",
  lockout_keys: "Lock-out / keys",
  towing: "Towing",
  fuel: "Fuel",
  mechanical: "Breakdown / mechanical",
  electrical: "Electrical",
  servicing: "Oil change / servicing",
  body_glass: "Body, glass, accident",
  parts_only: "Buying a part only",
  other_company: "Looking for another company",
  not_a_customer: "Not a customer (wrong number, mistake)",
  unclear: "Not recorded",
};

const WHY_LABELS = {
  wrong_number: "Wrong number / called by mistake",
  looking_for_other_company: "Wanted another company or dealer",
  no_response: "Never answered / stopped answering",
  quoted_no_reply: "Went quiet after our price",
  price_too_high: "Said the price was too high",
  service_not_offered: "Service or vehicle we don't do",
  item_not_available: "Battery, tyre or part not in stock",
  no_technician_or_closed: "No technician free / shops closed",
  too_far: "Too far",
  solved_or_cancelled: "Sorted it themselves / cancelled",
  under_warranty: "Under warranty, went to the dealer",
  later: "Will come back later",
  unclear: "No reason recorded",
};

const VEHICLE_LABELS = { car: "Car", truck: "Truck / heavy", motorbike: "Motorbike", boat: "Boat", other: "Other" };
const WINNABLE_LABELS = { yes: "Could have been won", maybe: "Maybe", no: "Not winnable" };

/** Callers who were never customers: they leave the "real customers" count. */
const NOT_CUSTOMERS_WANT = new Set(["other_company", "not_a_customer"]);
const NOT_CUSTOMERS_WHY = new Set(["wrong_number", "looking_for_other_company"]);

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const BANDS = [
  { key: "night", label: "Night (00–06)", from: 0, to: 6 },
  { key: "morning", label: "Morning (06–12)", from: 6, to: 12 },
  { key: "afternoon", label: "Afternoon (12–18)", from: 12, to: 18 },
  { key: "evening", label: "Evening (18–24)", from: 18, to: 24 },
];
const QATAR_MS = 3 * 60 * 60 * 1000;

const pct = (part, whole) => (whole ? Math.round((part / whole) * 1000) / 10 : 0);

function countBy(rows, keyFn) {
  const map = new Map();
  for (const row of rows) {
    const key = keyFn(row);
    map.set(key, (map.get(key) || 0) + 1);
  }
  return map;
}

function ranked(map, labels, total) {
  return [...map.entries()]
    .map(([key, count]) => ({ key, label: labels ? labels[key] || key : key, count, share: pct(count, total) }))
    .sort((a, b) => b.count - a.count);
}

function isRealCustomer(row) {
  return !NOT_CUSTOMERS_WANT.has(row.want) && !NOT_CUSTOMERS_WHY.has(row.why);
}

function inPeriod(row, from, to) {
  const at = row.created || row.lostAt;
  if (!at) return !from && !to;
  const t = new Date(at).getTime();
  if (from && t < from.getTime()) return false;
  if (to && t > to.getTime()) return false;
  return true;
}

/** Not about anything we do: not a customer, another company, or a service we don't offer. */
function isUnrelated(row) {
  return !isRealCustomer(row) || row.why === "service_not_offered";
}

const topicOf = (row) => String(row.topic || "").trim() || "Not recorded";
const carOf = (row) => [row.make, row.model].map((v) => String(v || "").trim()).filter(Boolean).join(" ");

function topOf(map) {
  const [top] = [...map.entries()].sort((a, b) => b[1] - a[1]);
  return top ? top[0] : "";
}

/** Every topic asked about, with the kind of inquiry and the usual reason it was lost. */
function topicList(rows, total) {
  const map = new Map();
  for (const row of rows) {
    const key = topicOf(row);
    const entry = map.get(key) || { key, count: 0, wants: new Map(), whys: new Map(), real: 0, winnable: 0 };
    entry.count += 1;
    entry.wants.set(row.want, (entry.wants.get(row.want) || 0) + 1);
    entry.whys.set(row.why, (entry.whys.get(row.why) || 0) + 1);
    if (isRealCustomer(row)) entry.real += 1;
    if (row.winnable === "yes" || row.winnable === "maybe") entry.winnable += 1;
    map.set(key, entry);
  }
  return [...map.values()]
    .map((entry) => {
      const group = WANT_LABELS[topOf(entry.wants)] || "";
      const topWhy = WHY_LABELS[topOf(entry.whys)] || "";
      return {
        key: entry.key,
        label: entry.key,
        count: entry.count,
        share: pct(entry.count, total),
        group,
        topWhy,
        note: [group, topWhy].filter(Boolean).join(" · "),
        realCustomers: entry.real,
        winnable: entry.winnable,
      };
    })
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

/** Fixes written slightly differently are counted together. */
function fixKey(text) {
  return String(text || "").trim().toLowerCase().replace(/\s+/g, " ");
}

async function leadsByLine(from, to) {
  const match = {};
  if (from || to) {
    match.createdAt = {};
    if (from) match.createdAt.$gte = from;
    if (to) match.createdAt.$lte = to;
  }
  const rows = await Lead.aggregate([
    { $match: match },
    { $group: { _id: { line: "$subSource", status: "$status" }, n: { $sum: 1 } } },
  ]).option({ maxTimeMS: 20000 });
  const lines = new Map();
  let all = 0;
  let converted = 0;
  for (const row of rows) {
    const line = String(row._id.line || "").trim() || "Not recorded";
    const entry = lines.get(line) || { leads: 0, converted: 0 };
    entry.leads += row.n;
    if (row._id.status === "converted") entry.converted += row.n;
    lines.set(line, entry);
    all += row.n;
    if (row._id.status === "converted") converted += row.n;
  }
  return { lines, all, converted };
}

async function getLostLeads(query = {}) {
  const review = await LostLeadReview.findOne({}).sort({ readAt: -1 }).lean();
  if (!review) return { review: null };

  const filters = parseFilters(query);
  const from = filters.from ? startOfQatarDay(filters.from) : null;
  const to = filters.to ? endOfQatarDay(filters.to) : null;

  const rows = (review.leads || []).filter((row) => inPeriod(row, from, to));
  const total = rows.length;
  const real = rows.filter(isRealCustomer);
  const { lines: lineTotals, all: leadsInPeriod, converted } = await leadsByLine(from, to);

  // What they wanted, with the reason each kind is lost most often.
  const wantMap = new Map();
  for (const row of rows) {
    const entry = wantMap.get(row.want) || { count: 0, whys: new Map(), winnable: 0 };
    entry.count += 1;
    entry.whys.set(row.why, (entry.whys.get(row.why) || 0) + 1);
    if (row.winnable === "yes") entry.winnable += 1;
    wantMap.set(row.want, entry);
  }
  const want = [...wantMap.entries()]
    .map(([key, entry]) => {
      const [topWhy] = [...entry.whys.entries()].sort((a, b) => b[1] - a[1]);
      return {
        key,
        label: WANT_LABELS[key] || key,
        count: entry.count,
        share: pct(entry.count, total),
        topWhy: topWhy ? WHY_LABELS[topWhy[0]] || topWhy[0] : "",
        winnable: entry.winnable,
      };
    })
    .sort((a, b) => b.count - a.count);

  const why = ranked(countBy(rows, (r) => r.why), WHY_LABELS, total);
  const realWhy = ranked(countBy(real, (r) => r.why), WHY_LABELS, real.length);

  // Lost leads by line, beside every lead the line received.
  const lostByLine = countBy(rows, (r) => String(r.line || "").trim() || "Not recorded");
  const realByLine = countBy(real, (r) => String(r.line || "").trim() || "Not recorded");
  const lines = [...new Set([...lostByLine.keys(), ...lineTotals.keys()])]
    .map((line) => {
      const leads = lineTotals.get(line)?.leads || 0;
      const lost = lostByLine.get(line) || 0;
      return {
        key: line,
        label: line,
        lost,
        realLost: realByLine.get(line) || 0,
        leads,
        converted: lineTotals.get(line)?.converted || 0,
        lossRate: pct(lost, leads),
      };
    })
    .filter((row) => row.lost || row.leads)
    .sort((a, b) => b.lost - a.lost);

  // When real customers' inquiries came in (Qatar time).
  const bands = BANDS.map((band) => ({ ...band, count: 0 }));
  const weekdays = WEEKDAYS.map((label) => ({ key: label, label, count: 0 }));
  for (const row of real) {
    if (!row.created) continue;
    const local = new Date(new Date(row.created).getTime() + QATAR_MS);
    const hour = local.getUTCHours();
    const band = bands.find((b) => hour >= b.from && hour < b.to);
    if (band) band.count += 1;
    weekdays[local.getUTCDay()].count += 1;
  }

  // Month by month: lost leads and how many of them were real customers.
  const monthMap = new Map();
  for (const row of rows) {
    if (!row.created) continue;
    const month = new Date(new Date(row.created).getTime() + QATAR_MS).toISOString().slice(0, 7);
    const entry = monthMap.get(month) || { month, lost: 0, real: 0, winnable: 0 };
    entry.lost += 1;
    if (isRealCustomer(row)) entry.real += 1;
    if (row.winnable === "yes") entry.winnable += 1;
    monthMap.set(month, entry);
  }

  // What would have saved the ones that could have been won.
  const fixMap = new Map();
  for (const row of rows) {
    if (row.winnable === "no" || !row.fix) continue;
    const key = fixKey(row.fix);
    const entry = fixMap.get(key) || { key, label: row.fix.trim(), count: 0, yes: 0 };
    entry.count += 1;
    if (row.winnable === "yes") entry.yes += 1;
    fixMap.set(key, entry);
  }
  const fixes = [...fixMap.values()].sort((a, b) => b.count - a.count).slice(0, 15);

  // Prices we quoted before losing the lead, by what was asked for.
  const priced = rows.filter((r) => Number.isFinite(r.price) && r.price > 0);
  const priceMap = new Map();
  for (const row of priced) {
    const entry = priceMap.get(row.want) || { key: row.want, label: WANT_LABELS[row.want] || row.want, count: 0, sum: 0, tooHigh: 0 };
    entry.count += 1;
    entry.sum += row.price;
    if (row.why === "price_too_high" || row.why === "quoted_no_reply") entry.tooHigh += 1;
    priceMap.set(row.want, entry);
  }
  const prices = [...priceMap.values()]
    .map((e) => ({ key: e.key, label: e.label, count: e.count, avgQuoted: Math.round(e.sum / e.count), lostOnPrice: e.tooHigh }))
    .sort((a, b) => b.count - a.count);

  // Matrix: what was wanted x why it was lost (real customers only).
  const cells = new Map();
  for (const row of real) {
    const k = `${row.want}|${row.why}`;
    cells.set(k, (cells.get(k) || 0) + 1);
  }
  const wantWhy = {
    rows: Object.entries(WANT_LABELS).map(([key, label]) => ({ key, label })),
    cols: Object.entries(WHY_LABELS).map(([key, label]) => ({ key, label })),
    cells: [...cells.entries()].map(([k, count]) => {
      const [rowKey, colKey] = k.split("|");
      return { rowKey, colKey, count };
    }),
  };

  // The leads behind a bar, newest first.
  const pick = {
    want: String(query.want || ""),
    why: String(query.why || ""),
    line: String(query.line || ""),
    winnable: String(query.winnable || ""),
    realOnly: String(query.realOnly || "") === "true",
    topic: String(query.topic || ""),
    company: String(query.company || ""),
    make: String(query.make || ""),
    unrelated: String(query.unrelated || "") === "true",
  };
  const picked = rows
    .filter((r) => !pick.want || r.want === pick.want)
    .filter((r) => !pick.why || r.why === pick.why)
    .filter((r) => !pick.line || (String(r.line || "").trim() || "Not recorded") === pick.line)
    .filter((r) => !pick.winnable || r.winnable === pick.winnable)
    .filter((r) => !pick.realOnly || isRealCustomer(r))
    .filter((r) => !pick.unrelated || isUnrelated(r))
    .filter((r) => !pick.topic || topicOf(r) === pick.topic)
    .filter((r) => !pick.company || String(r.company || "").trim() === pick.company)
    .filter((r) => !pick.make || String(r.make || "").trim() === pick.make)
    .sort((a, b) => new Date(b.created || 0) - new Date(a.created || 0));
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 25));
  const page = Math.max(1, Number(query.page) || 1);

  // Everything asked about, and separately what was not for us at all.
  const topics = topicList(rows, total);
  const unrelatedRows = rows.filter(isUnrelated);
  const unrelated = topicList(unrelatedRows, unrelatedRows.length);

  // Other companies, dealers and brands callers were looking for.
  const withCompany = rows.filter((r) => String(r.company || "").trim());
  const companies = topicList(
    withCompany.map((r) => ({ ...r, topic: String(r.company).trim() })),
    withCompany.length
  );

  // The cars, where the lead recorded one.
  const withCar = rows.filter((r) => String(r.make || "").trim());
  const makes = ranked(countBy(withCar, (r) => String(r.make).trim()), null, withCar.length);
  const models = ranked(countBy(withCar.filter((r) => carOf(r) !== String(r.make).trim()), carOf), null, withCar.length).slice(0, 30);

  const winnable = countBy(rows, (r) => r.winnable);
  return {
    review: {
      readAt: review.readAt,
      readBy: review.readBy,
      leadsRead: review.leadsRead,
      findings: review.findings || [],
    },
    totals: {
      lost: total,
      leadsInPeriod,
      converted,
      lostShare: pct(total, leadsInPeriod),
      realCustomers: real.length,
      notCustomers: total - real.length,
      winnable: winnable.get("yes") || 0,
      maybe: winnable.get("maybe") || 0,
      quoted: priced.length,
      cameBack: rows.filter((r) => (r.cameBack || 0) > 0).length,
      topics: topics.length,
      unrelated: unrelatedRows.length,
      withCompany: withCompany.length,
      withCar: withCar.length,
    },
    topics,
    unrelated,
    companies,
    makes,
    models,
    want,
    why,
    realWhy,
    winnable: ranked(winnable, WINNABLE_LABELS, total),
    vehicles: ranked(countBy(rows, (r) => r.vehicle || "car"), VEHICLE_LABELS, total),
    lines,
    bands,
    weekdays,
    months: [...monthMap.values()].sort((a, b) => a.month.localeCompare(b.month)),
    fixes,
    prices,
    wantWhy,
    list: {
      total: picked.length,
      page,
      limit,
      rows: picked.slice((page - 1) * limit, page * limit).map((r) => ({
        lead: String(r.lead),
        created: r.created,
        line: r.line || "",
        want: WANT_LABELS[r.want] || r.want,
        topic: topicOf(r),
        company: r.company || "",
        car: carOf(r),
        why: WHY_LABELS[r.why] || r.why,
        winnable: WINNABLE_LABELS[r.winnable] || r.winnable,
        price: r.price,
        fix: r.fix || "",
        summary: r.summary || "",
      })),
    },
    labels: { want: WANT_LABELS, why: WHY_LABELS },
  };
}

module.exports = { getLostLeads, WANT_LABELS, WHY_LABELS };
