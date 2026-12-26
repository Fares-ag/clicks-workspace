/** The insurance portal's own API: an insurer's staff, and nobody else (see the controller). */
const express = require("express");
const router = express.Router();
const authenticateInsurer = require("../middleware/authenticateInsurer");
const { authLimiter } = require("../middleware/rateLimiter");
const portal = require("../controllers/insurerPortalController");
const account = require("../controllers/insurerAccountController");
// Every route below the sign-in checks the login's role (clicks-shared/services/insurerRights.js).
const { requireRight: right } = require("../../../clicks-shared/services/insurerRights");

// Signing in, two-step, and the links that set a password.
router.post("/auth/login", authLimiter, account.login);
router.post("/auth/two-step", authLimiter, account.signInCode);
router.post("/auth/two-step/setup", authLimiter, account.signInSetup);
router.post("/auth/forgot", authLimiter, account.forgot);
router.post("/auth/link", authLimiter, account.checkLink);
router.post("/auth/reset", authLimiter, account.resetPassword);
// A private demo link: says only whether the demo may open (controllers/insurerDemoLinkController.js).
router.post("/demo/open", authLimiter, require("../controllers/insurerDemoLinkController").openDemo);

router.use(authenticateInsurer);

router.get("/me", portal.me);
// Alerts: the bell, read/unread, own choices and the account's defaults.
router.use("/alerts", require("./insurerAlerts"));
// Dealerships: workshop visits technicians advised (routes/insurerVisits.js).
router.use("/visits-advised", require("./insurerVisits"));
router.get("/cover", right("cases.view"), portal.lookUpCover);

// Own two-step sign-in, and the account's rule that every login uses it.
router.post("/account/two-step/start", account.startTwoStep);
router.post("/account/two-step/confirm", account.confirmTwoStep);
router.post("/account/two-step/off", account.stopTwoStep);
router.put("/account/two-step-required", right("team.manage"), account.setTwoStepRequired);

// The team: logins of this account.
router.get("/team", right("team.manage"), account.listTeam);
router.post("/team", right("team.manage"), account.addToTeam);
router.patch("/team/:userId", right("team.manage"), account.changeTeamLogin);
router.post("/team/:userId/reset-two-step", right("team.manage"), account.resetTeamTwoStep);
router.post("/team/:userId/resend", right("team.manage"), account.resendTeamInvitation);

// The account's activity history.
router.get("/activity/export", right("activity.view"), account.exportActivity);
router.get("/activity", right("activity.view"), account.listActivity);

router.get("/cases/live", right("cases.view"), portal.liveCases);
router.get("/cases", right("cases.view"), portal.listCases);
router.post("/cases", right("cases.open"), portal.openCase);
router.get("/cases/:id", right("cases.view"), portal.getCase);
// Proof of the job: the signature and photos of a finished case, with the sign-in.
router.get("/cases/:id/signature", right("cases.view"), require("../controllers/insurerProofController").caseSignature);
router.get("/cases/:id/photos/:photoId", right("cases.view"), require("../controllers/insurerProofController").casePhoto);
// A fresh tracking link to send the driver; the old one ends (controllers/insurerTrackController.js).
router.post("/cases/:id/track-link", right("cases.open"), require("../controllers/insurerTrackController").makeTrackLink);

// An insurer's garages and tow rules, upload history, moving a case's tow (controllers/insurerGaragesController.js).
const garages = require("../controllers/insurerGaragesController");
router.get("/garages", right("cars.view"), garages.listGarages);
router.post("/garages", right("garages.manage"), garages.addGarage);
router.patch("/garages/:id", right("garages.manage"), garages.changeGarage);
router.put("/tow-rules", right("garages.manage"), garages.saveRules);
router.get("/cars/uploads", right("cars.view"), garages.listUploads);
router.get("/cases/:id/destinations", right("cases.view"), garages.caseDestinations);
router.post("/cases/:id/destination", right("cases.open"), garages.moveCase);

router.get("/cars/export", right("cars.view"), portal.exportCars);
router.get("/cars/template", right("cars.manage"), portal.carsTemplate);
router.get("/cars", right("cars.view"), portal.listCars);
router.post("/cars/import", right("cars.manage"), portal.importCars);
router.post("/cars", right("cars.manage"), portal.addCar);
// QR stickers to print, and a new code for a lost one (controllers/carStickersController.js).
const stickers = require("../controllers/carStickersController");
router.post("/cars/stickers", right("cars.manage"), stickers.makeStickers);
router.post("/cars/:id/sticker/replace", right("cars.manage"), stickers.replaceSticker);
router.post("/cars/:id/cancel", right("cars.manage"), portal.cancelCar);
router.post("/cars/:id/restore", right("cars.manage"), portal.restoreCar);

router.get("/reports/export", right("reports.view"), portal.exportReport);
router.get("/reports", right("reports.view"), portal.reports);
// The monthly report: months, one month, its cases as Excel; sending and the logo are the owner's.
const monthlyReport = require("../controllers/insurerMonthlyReportController");
router.get("/reports/monthly", right("reports.view"), monthlyReport.listMonths);
router.get("/reports/monthly/:month", right("reports.view"), monthlyReport.getMonth);
router.get("/reports/monthly/:month/cases.xlsx", right("reports.view"), monthlyReport.exportMonth);
router.put("/reports/settings", right("team.manage"), monthlyReport.saveSettings);
router.put("/reports/logo", right("team.manage"), monthlyReport.saveLogo);
router.delete("/reports/logo", right("team.manage"), monthlyReport.removeLogo);
router.get("/statement/export", right("statement.view"), portal.exportStatement);
router.get("/statement", right("statement.view"), portal.statement);

// Dealerships: plans, branches, enrol at handover, cars towed in (routes/dealerPortal.js).
router.use(require("./dealerPortal"));

module.exports = router;
