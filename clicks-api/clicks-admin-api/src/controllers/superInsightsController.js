/**
 * Head office analytics (Super Admin only): the answers behind the Overview,
 * Map, Operations, Customers, Financials and Alerts pages.
 * The sums are in services/superInsights.js and services/superFinance.js.
 */
const insights = require("../services/superInsights");
const finance = require("../services/superFinance");
const control = require("../services/superControl");
const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");

/**
 * Remembers an answer for a few seconds. These pages are opened by a handful
 * of people and each answer walks every country, so two people on the same
 * page (or a wall screen refreshing) share one computation.
 */
const remembered = new Map();
async function memo(key, ttlMs, compute) {
  const hit = remembered.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.value;
  const value = compute();
  remembered.set(key, { at: Date.now(), value });
  if (remembered.size > 200) {
    for (const [k, v] of remembered) if (Date.now() - v.at > 120000) remembered.delete(k);
  }
  try {
    return await value;
  } catch (err) {
    remembered.delete(key);
    throw err;
  }
}

function clearInsightsCache() {
  remembered.clear();
}

const keyOf = (name, query) =>
  `${name}:${JSON.stringify(Object.keys(query || {}).sort().map((k) => [k, String(query[k])]))}`;

function answer(name, ttlMs, compute, failure) {
  return async function handler(req, res) {
    try {
      res.json(await memo(keyOf(name, req.query), ttlMs, () => compute(req.query || {})));
    } catch (err) {
      captureHandledError(err, req);
      res.status(500).json({ message: failure });
    }
  };
}

const overview = answer("overview", 20000, insights.overview, "Failed to load the overview");
const operations = answer("operations", 30000, insights.operations, "Failed to load operations");
const customers = answer("customers", 30000, insights.customersAnswer, "Failed to load customers");
const liveMap = answer("live", 10000, insights.liveMapAnswer, "Failed to load the live map");
const heatMap = answer("heat", 30000, insights.heatMapAnswer, "Failed to load the heat map");
const financials = answer("financials", 30000, finance.financialsAnswer, "Failed to load the financials");
const financeTrend = answer("finance-trend", 60000, finance.financeTrend, "Failed to load the trend");
const alerts = answer("alerts", 15000, finance.alertsAnswer, "Failed to load the alerts");
const digest = answer("digest", 60000, () => finance.digest(), "Failed to build the digest");
const staleJobs = answer("stale-jobs", 30000, control.staleJobsAnswer, "Failed to load the stale jobs");
const cashChase = answer("cash-chase", 30000, control.cashChaseAnswer, "Failed to load the cash list");
const launch = answer("launch", 15000, control.launchAnswer, "Failed to load the launch checklist");
const league = answer("league", 30000, control.leagueAnswer, "Failed to load the technician league");
const sensitive = answer("sensitive", 15000, control.sensitiveAnswer, "Failed to load the sensitive actions");
const shiftCover = answer("shift-cover", 60000, control.shiftCoverAnswer, "Failed to load the shift cover");
const wall = answer("wall", 60000, insights.wallAnswer, "Failed to load the wall");
const wallLive = answer("wall-live", 10000, insights.wallLiveAnswer, "Failed to load the wall");

// The phone "telescope": where a phone is pointing the wall screen.
// It is a place and a width only; it never carries a sign-in or a person.
const AIM_FRESH_MS = 30000;
const aimOf = (row) => {
  const a = row?.wallAim;
  if (!a || !a.at || a.lat == null || a.lng == null) return null;
  const age = Date.now() - new Date(a.at).getTime();
  return { country: a.country, lat: a.lat, lng: a.lng, km: a.km, at: a.at, by_name: a.by_name, fresh: age < AIM_FRESH_MS };
};

// A phone sends its aim several times a second: the name is looked up once.
const aimers = new Map();
async function aimerName(id) {
  if (!id) return "";
  if (aimers.has(String(id))) return aimers.get(String(id));
  const { Admin } = require("../../../clicks-shared/models");
  const self = await Admin.findById(id).select("firstName lastName").lean();
  const name = self ? `${self.firstName || ""} ${self.lastName || ""}`.trim().slice(0, 60) : "";
  if (aimers.size > 50) aimers.clear();
  aimers.set(String(id), name);
  return name;
}

// GET /api/super/wall/aim
async function wallAim(req, res) {
  try {
    const { HeadOfficeSetting } = require("../../../clicks-shared/models");
    const row = await HeadOfficeSetting.findOne({ key: "wall" }).select("wallAim").lean();
    res.json({ aim: aimOf(row) });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to read where the wall is looking" });
  }
}

// POST /api/super/wall/aim { country, lat, lng, km }  — or { off: true }
async function setWallAim(req, res) {
  try {
    const { HeadOfficeSetting } = require("../../../clicks-shared/models");
    const body = req.body || {};
    const name = await aimerName(req.user?.id);
    let set;
    if (body.off === true) {
      set = { "wallAim.at": null };
    } else {
      const lat = Number(body.lat);
      const lng = Number(body.lng);
      const km = Number(body.km);
      const country = /^[A-Z]{2}$/.test(String(body.country || "")) ? String(body.country) : null;
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180 || (lat === 0 && lng === 0)) {
        return res.status(400).json({ message: "A place on the map is needed" });
      }
      set = {
        wallAim: {
          country,
          lat,
          lng,
          km: Number.isFinite(km) ? Math.min(200, Math.max(0.5, km)) : 5,
          at: new Date(),
          by_name: name,
        },
      };
    }
    const row = await HeadOfficeSetting.findOneAndUpdate({ key: "wall" }, { $set: set }, { new: true, upsert: true, setDefaultsOnInsert: true })
      .select("wallAim")
      .lean();
    res.json({ aim: aimOf(row) });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "The wall could not be pointed there" });
  }
}

// GET /api/super/insights/board-pack.xlsx?month=2026-11
async function boardPack(req, res) {
  try {
    const xlsx = require("xlsx");
    const { month, sheets } = await finance.boardPack(req.query || {});
    const book = xlsx.utils.book_new();
    for (const [name, rows] of Object.entries(sheets)) {
      const sheet = xlsx.utils.aoa_to_sheet(rows);
      const widths = [];
      for (const row of rows) {
        row.forEach((cell, i) => {
          widths[i] = Math.min(40, Math.max(widths[i] || 10, String(cell ?? "").length + 2));
        });
      }
      sheet["!cols"] = widths.map((wch) => ({ wch }));
      xlsx.utils.book_append_sheet(book, sheet, name);
    }
    const file = xlsx.write(book, { type: "buffer", bookType: "xlsx" });
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="sanad-rsa-board-pack-${month}.xlsx"`);
    res.send(file);
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to build the board pack" });
  }
}

module.exports = {
  overview,
  operations,
  customers,
  liveMap,
  heatMap,
  financials,
  financeTrend,
  alerts,
  digest,
  staleJobs,
  cashChase,
  launch,
  league,
  sensitive,
  shiftCover,
  wall,
  wallLive,
  wallAim,
  setWallAim,
  boardPack,
  clearInsightsCache,
};
