/**
 * The dealership pages of the insurance portal (see controllers/dealerPortalController.js).
 * Mounted inside routes/insurerPortal.js, after its sign-in check: every
 * route here has a signed-in portal login and is refused for insurers.
 */
const express = require("express");
const router = express.Router();
const { requireRight: right } = require("../../../clicks-shared/services/insurerRights");
const dealer = require("../controllers/dealerPortalController");

router.get("/plans", right("cars.view"), dealer.listPlans);

router.get("/branches", right("cars.view"), dealer.listBranches);
router.post("/branches", right("branches.manage"), dealer.addBranch);
router.patch("/branches/:id", right("branches.manage"), dealer.changeBranch);
router.put("/logins/:userId/branch", right("branches.manage"), dealer.setLoginBranch);

router.get("/enrol/options", right("cars.enrol"), dealer.enrolOptions);
router.post("/enrol", right("cars.enrol"), dealer.enrol);

router.get("/incoming", right("incoming.view"), dealer.listIncoming);
router.post("/incoming/:id/repair-order", right("incoming.view"), dealer.saveRepairOrder);
router.post("/incoming/:id/:step", right("incoming.view"), dealer.markIncoming);
// Hire cars while a car is repaired, and a Sanad driver to take the repaired car home.
const cars = require("../controllers/dealerCarsController");
router.get("/hire-cars", right("incoming.view"), cars.overview);
router.put("/hire-cars/settings", right("branches.manage"), cars.saveSettings);
router.post("/hire-cars", right("incoming.view"), cars.bookHire);
router.post("/hire-cars/not-needed", right("incoming.view"), cars.notNeeded);
router.post("/hire-cars/:id/:step", right("incoming.view"), cars.stepHire);
router.post("/returns", right("incoming.view"), cars.bookReturn);
router.post("/returns/:id/cancel", right("incoming.view"), cars.cancelReturn);
// What the month's tows brought into the workshops.
router.get("/reports/won-back", right("reports.view"), dealer.wonBack);

module.exports = router;
