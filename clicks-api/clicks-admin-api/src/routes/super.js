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
// The wall screen: its own extra layers, and the phone that points it.
router.get("/insights/wall", ...hq, insights.wall);
router.get("/insights/wall/live", ...hq, insights.wallLive);
router.get("/wall/aim", ...hq, insights.wallAim);
router.post("/wall/aim", ...hq, insights.setWallAim);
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

// Staff logins of all three kinds (admin site, finance, HR): who works in
// which countries, with which role in each. These carry the kind in the
// address, so they never meet the admin-only /people/:id/... routes.
const staffLogins = require("../controllers/superStaffController");
router.get("/people", ...hq, staffLogins.list);
router.post("/people", ...hq, staffLogins.create);
router.put("/people/:kind/:id/access", ...hq, staffLogins.setAccess);
router.post("/people/:kind/:id/active", ...hq, staffLogins.setActive);
router.post("/people/:kind/:id/password", ...hq, staffLogins.setPassword);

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

// Things to keep an eye on, and things head office can do.
const watch = require("../controllers/superWatchController");
router.get("/insights/care", ...hq, watch.care);
router.get("/insights/health", ...hq, watch.health);
router.get("/insights/oddities", ...hq, watch.oddities);
router.get("/insights/zones", ...hq, watch.zones);
router.get("/insights/workforce", ...hq, watch.workforce);
router.get("/insights/dispatchers", ...hq, watch.dispatchers);
router.get("/insights/business", ...hq, watch.business);
router.get("/insights/win-back", ...hq, watch.winBack);
router.post("/people/:id/active", ...hq, watch.setAccountActive);
router.post("/costs/repeat", ...hq, watch.repeatCosts);
router.get("/countries/:code/stale-jobs", ...hq, watch.staleCount);
router.post("/countries/:code/stale-jobs/close", ...hq, watch.closeStaleJobs);
router.get("/tasks", ...hq, watch.listTasks);
router.post("/tasks", ...hq, watch.createTask);
router.patch("/tasks/:id", ...hq, watch.updateTask);
router.delete("/tasks/:id", ...hq, watch.removeTask);
router.get("/notes", ...hq, watch.listNotes);
router.post("/notes", ...hq, watch.createNote);
router.delete("/notes/:id", ...hq, watch.removeNote);
router.get("/insights/board-pack.xlsx", ...hq, insights.boardPack);
router.get("/series", ...hq, ctrl.series);
router.post("/enter-country", ...hq, ctrl.enterCountry);
router.get("/audit", ...hq, ctrl.audit);
router.get("/staff", ...hq, ctrl.staff);

// QTree HQ, the head office phone app: the phones that get its pushes.
const hqDevices = require("../controllers/hqDevicesController");
router.post("/devices", ...hq, hqDevices.register);
router.get("/devices", ...hq, hqDevices.mine);
router.patch("/devices/:id/prefs", ...hq, hqDevices.setPrefs);
router.delete("/devices/:id", ...hq, hqDevices.removeMine);
router.get("/people/:id/devices", ...hq, hqDevices.ofPerson);
router.delete("/people/:id/devices/:deviceId", ...hq, hqDevices.removeOfPerson);

// Zones: only head office draws and publishes.
router.get("/countries/:code/zones", ...hq, ctrl.listZones);
router.put("/countries/:code/zones/:zoneId", ...hq, ctrl.saveZoneDraft);
router.post("/countries/:code/zones/:zoneId/publish", ...hq, ctrl.publishZone);
router.post("/countries/:code/zones/:zoneId/restore", ...hq, ctrl.restoreZone);
router.post("/countries/:code/zones/:zoneId/unpublish", ...hq, ctrl.unpublishZone);

module.exports = router;
