const express = require("express");
const router = express.Router();
const authenticateToken = require("../middleware/auth");
const { requireRoles } = require("../middleware/rbac");
const ctrl = require("../controllers/superController");

// Head office only. A Country GM or a dispatcher is refused (403).
const requireSuperAdmin = requireRoles(["Super Admin"]);

const hq = [authenticateToken, requireSuperAdmin];

router.get("/comparison", ...hq, ctrl.comparison);

// Analytics: every country side by side, money in its own currency and in
// US dollars, totals in dollars.
const insights = require("../controllers/superInsightsController");
router.get("/insights/overview", ...hq, insights.overview);
router.get("/insights/operations", ...hq, insights.operations);
router.get("/insights/customers", ...hq, insights.customers);
router.get("/insights/map/live", ...hq, insights.liveMap);
router.get("/insights/map/heat", ...hq, insights.heatMap);
router.get("/insights/financials", ...hq, insights.financials);
router.get("/insights/financials/trend", ...hq, insights.financeTrend);
router.get("/insights/alerts", ...hq, insights.alerts);
router.get("/insights/digest", ...hq, insights.digest);
router.get("/insights/stale-jobs", ...hq, insights.staleJobs);
router.get("/insights/cash-chase", ...hq, insights.cashChase);
router.get("/insights/launch", ...hq, insights.launch);
router.get("/insights/league", ...hq, insights.league);
router.get("/insights/sensitive", ...hq, insights.sensitive);
router.get("/insights/shift-cover", ...hq, insights.shiftCover);

// Search in every country, who can sign in where, running costs per country.
const people = require("../controllers/superPeopleController");
router.get("/search", ...hq, people.search);
router.get("/access", ...hq, people.access);
router.get("/costs", ...hq, people.costs);
router.post("/countries/:code/costs", ...hq, people.addCost);
router.delete("/costs/:id", ...hq, people.removeCost);
router.post("/people/new-password/set-up-accounts", ...hq, people.askSeedAccounts);
router.post("/people/:id/new-password", ...hq, people.askNewPassword);
router.post("/people/:id/two-step/reset", ...hq, people.resetTwoStep);

// Prices, marketing, announcements, the group budget and the daily summary.
const extras = require("../controllers/superExtrasController");
router.get("/insights/prices", ...hq, extras.prices);
router.get("/insights/marketing", ...hq, extras.marketing);
router.get("/announcements", ...hq, extras.listAnnouncements);
router.post("/announcements", ...hq, extras.createAnnouncement);
router.delete("/announcements/:id", ...hq, extras.endAnnouncement);
router.get("/settings", ...hq, extras.settings);
router.put("/settings/budget", ...hq, extras.setBudget);
router.put("/settings/digest", ...hq, extras.setDigest);
router.post("/settings/digest/send-now", ...hq, extras.sendDigestNow);
router.get("/insights/board-pack.xlsx", ...hq, insights.boardPack);
router.get("/series", ...hq, ctrl.series);
router.post("/enter-country", ...hq, ctrl.enterCountry);
router.get("/audit", ...hq, ctrl.audit);
router.get("/staff", ...hq, ctrl.staff);

// Zones: only head office draws and publishes.
router.get("/countries/:code/zones", ...hq, ctrl.listZones);
router.put("/countries/:code/zones/:zoneId", ...hq, ctrl.saveZoneDraft);
router.post("/countries/:code/zones/:zoneId/publish", ...hq, ctrl.publishZone);
router.post("/countries/:code/zones/:zoneId/restore", ...hq, ctrl.restoreZone);
router.post("/countries/:code/zones/:zoneId/unpublish", ...hq, ctrl.unpublishZone);

module.exports = router;
