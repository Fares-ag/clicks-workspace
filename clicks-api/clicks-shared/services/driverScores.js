/**
 * What drivers said about the help (22 Dec 2026): Sanad's own figures.
 *
 * After a job the driver scores it 0 to 10 on the tracking page
 * (services/insurerTrackLinks.js). The owner's rule: the scores are for
 * Sanad only. No insurer or dealership sees one in its portal, an alert, an
 * export or the monthly report. Sanad gives each account a report of the
 * totals once a quarter.
 *
 * quarterOf() answers two separate things:
 *   - `report`: the quarter's totals, for the page Sanad hands over. No
 *     case, plate, name or comment, and no figure at all from fewer than
 *     MIN_ANSWERS drivers, because the insurer knows whose cases they were;
 *   - `answers`: every score with its case, comment and technician, for the
 *     admin site alone.
 *
 * An answer belongs to the quarter its job was completed in, on the
 * market's clock. Drivers have 7 days to answer, so a quarter is `ready`
 * 7 days after it ends.
 */
const Job = require("../models/Job");
const InsurerTrackLink = require("../models/InsurerTrackLink");
const cases = require("./insurerCases");
const { countryCodeOf, countryMatch, getCountry } = require("./countryRegistry");
const { wallClock } = require("../utils/businessClock");
const { captureException } = require("../middleware/sentry");

/** A score of 0 to this is an unhappy driver. */
const UNHAPPY_AT_MOST = 6;
const HAPPY_FROM = 9;
/** Totals from fewer drivers than this would point at a person. */
const MIN_ANSWERS = 10;
const ANSWER_DAYS = 7;
const MAX_QUARTERS = 12;
const DAY_MS = 24 * 60 * 60 * 1000;
const QUARTER_RE = /^(\d{4})-Q([1-4])$/;
const TAGS = ["quick", "polite", "clear", "careful"];

const pad = (n) => String(n).padStart(2, "0");

function cleanQuarter(key) {
  const text = String(key || "").trim().toUpperCase();
  return QUARTER_RE.test(text) ? text : null;
}

function monthsOf(quarter) {
  const [, year, q] = quarter.match(QUARTER_RE);
  const first = (Number(q) - 1) * 3 + 1;
  return [0, 1, 2].map((i) => `${year}-${pad(first + i)}`);
}

function quarterOfDate(timezone, date) {
  const w = wallClock(timezone, new Date(date));
  return `${w.year}-Q${Math.floor(w.month / 3) + 1}`;
}

function before(quarter) {
  const [, year, q] = quarter.match(QUARTER_RE);
  return q === "1" ? `${Number(year) - 1}-Q4` : `${year}-Q${Number(q) - 1}`;
}

function boundsOf(timezone, quarter) {
  const months = monthsOf(quarter);
  const start = cases.monthBounds(timezone, months[0]);
  const end = cases.monthBounds(timezone, months[2]);
  return { from: start.from, to: end.to, first: start.first, last: end.last };
}

async function zoneOf(insurer) {
  try {
    const country = await getCountry(insurer?.countryCode || "QA");
    return country?.timezone || "Asia/Qatar";
  } catch {
    return "Asia/Qatar";
  }
}

const jobFilter = (insurer, range) => ({
  $and: [
    { "insurer.insurer_id": insurer._id, job_status: "completed", completed_at: range },
    countryMatch(insurer.countryCode || "QA"),
  ],
});

/** The quarter's completed jobs whose driver had the link, and those that answered. */
async function answersOf(insurer, bounds) {
  const jobs = await Job.find(jobFilter(insurer, { $gte: bounds.from, $lte: bounds.to }))
    .select("insurer.caseNumber insurer.plate licensePlate jobType completed_at assignedTechnician")
    .populate("assignedTechnician", "firstName lastName")
    .limit(20000)
    .lean();
  const links = await InsurerTrackLink.find({ job_id: { $in: jobs.map((j) => j._id) } })
    .select("job_id rating")
    .lean();
  const linkOf = new Map(links.map((l) => [String(l.job_id), l]));
  return {
    completed: jobs.length,
    asked: links.length,
    rows: jobs
      .map((job) => ({ job, rating: linkOf.get(String(job._id))?.rating }))
      .filter(({ rating }) => rating && rating.at && rating.score != null),
  };
}

const averageOf = (scores) => Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 10) / 10;
const share = (n, total) => ({ count: n, pct: Math.round((n / total) * 100) });

/** The totals of some answers, or only their number when they are too few to be totals. */
function totalsOf(rows) {
  const scores = rows.map((r) => r.rating.score);
  const base = { answered: scores.length, enough: scores.length >= MIN_ANSWERS };
  if (!base.enough) return { ...base, average: null, recommend: null, happy: null, neutral: null, unhappy: null };
  const happy = scores.filter((s) => s >= HAPPY_FROM).length;
  const unhappy = scores.filter((s) => s <= UNHAPPY_AT_MOST).length;
  return {
    ...base,
    average: averageOf(scores),
    // The net promoter score: the share of happy drivers less the share of unhappy ones, -100 to 100.
    recommend: Math.round(((happy - unhappy) / scores.length) * 100),
    happy: share(happy, scores.length),
    neutral: share(scores.length - happy - unhappy, scores.length),
    unhappy: share(unhappy, scores.length),
  };
}

/** From this quarter back to the account's first completed job. */
async function quartersOf(insurer, timezone, now) {
  const first = await Job.findOne(jobFilter(insurer, { $ne: null })).sort({ completed_at: 1 }).select("completed_at").lean();
  const start = first ? quarterOfDate(timezone, first.completed_at) : null;
  const out = [];
  for (let q = quarterOfDate(timezone, now); out.length < MAX_QUARTERS; q = before(q)) {
    out.push(q);
    if (!start || q <= start) break;
  }
  return out;
}

async function quarterOf(insurer, key = null, { now = new Date() } = {}) {
  const timezone = await zoneOf(insurer);
  const quarter = cleanQuarter(key) || quarterOfDate(timezone, now);
  const bounds = boundsOf(timezone, quarter);
  const [quarters, current, previous] = await Promise.all([
    quartersOf(insurer, timezone, now),
    answersOf(insurer, bounds),
    answersOf(insurer, boundsOf(timezone, before(quarter))),
  ]);
  const totals = totalsOf(current.rows);
  const last = totalsOf(previous.rows);
  const monthKey = (d) => {
    const w = wallClock(timezone, new Date(d));
    return `${w.year}-${pad(w.month + 1)}`;
  };
  return {
    quarter,
    quarters: quarters.includes(quarter) ? quarters : [quarter, ...quarters].sort().reverse(),
    report: {
      quarter,
      ready: now.getTime() > bounds.to.getTime() + ANSWER_DAYS * DAY_MS,
      insurer: { name: insurer.name, kind: insurer.kind === "dealer" ? "dealer" : "insurer", logo: insurer.reportLogo || "" },
      period: { from: bounds.first, to: bounds.last },
      minAnswers: MIN_ANSWERS,
      completed: current.completed,
      asked: current.asked,
      ...totals,
      previous: { quarter: before(quarter), answered: last.answered, average: last.average },
      months: monthsOf(quarter).map((month) => {
        const t = totalsOf(current.rows.filter((r) => monthKey(r.job.completed_at) === month));
        return { month, answered: t.answered, average: t.average };
      }),
      praised: totals.enough
        ? TAGS.map((tag) => ({ tag, count: current.rows.filter((r) => (r.rating.tags || []).includes(tag)).length }))
            .filter((t) => t.count > 0)
            .sort((a, b) => b.count - a.count)
        : [],
      generatedAt: now,
    },
    // Sanad only: never in the report.
    answers: current.rows
      .map(({ job, rating }) => ({
        job_id: String(job._id),
        caseNumber: job.insurer?.caseNumber || "",
        plate: job.insurer?.plate || job.licensePlate || "",
        service: job.jobType || "",
        technician: [job.assignedTechnician?.firstName, job.assignedTechnician?.lastName].filter(Boolean).join(" "),
        score: rating.score,
        unhappy: rating.score <= UNHAPPY_AT_MOST,
        comment: rating.comment || "",
        tags: rating.tags || [],
        at: rating.at,
      }))
      .sort((a, b) => a.score - b.score || new Date(b.at) - new Date(a.at)),
  };
}

/**
 * A low score goes to Sanad's own office, in the admin site's bell, once per
 * job. Never throws: the driver's score is already saved.
 */
async function tellOfficeIfUnhappy(job, { score, comment = "" } = {}) {
  if (score == null || score > UNHAPPY_AT_MOST) return false;
  try {
    const said = String(comment).replace(/\s+/g, " ").trim().slice(0, 200);
    await require("../models/Notification").create({
      countryCode: countryCodeOf(job),
      audience: "admin",
      type: "job.unhappy_driver",
      title: `Unhappy driver: ${job.insurer?.caseNumber || "case"}`,
      body: `${score} out of 10 from a driver of ${String(job.insurer?.insurerName || "an insurer").replace(/\.+$/, "")}.${said ? ` They wrote: "${said}"` : ""} Call them today.`,
      data: { job_id: String(job._id) },
      read_by: [],
      dedupe_key: `unhappy-driver:${job._id}`,
    });
    return true;
  } catch (err) {
    if (err?.code !== 11000) captureException(err);
    return false;
  }
}

module.exports = { UNHAPPY_AT_MOST, MIN_ANSWERS, cleanQuarter, quarterOf, tellOfficeIfUnhappy };
