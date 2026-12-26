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
// What the month's tows brought into the workshops.
router.get("/reports/won-back", right("reports.view"), dealer.wonBack);

module.exports = router;
