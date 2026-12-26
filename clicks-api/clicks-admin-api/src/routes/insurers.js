/**
 * Insurers, managed from the admin portal (see the controller).
 * Checking a plate's cover is for every office user; the rest is for full admins.
 */
const express = require("express");
const router = express.Router();
const authenticateToken = require("../middleware/auth");
const { requireFullAdmin } = require("../middleware/rbac");
const { guardCountry } = require("../middleware/countryGuard");
const { Insurer } = require("../../../clicks-shared/models");
const insurers = require("../controllers/insurerAdminController");

router.param("id", guardCountry(Insurer));

router.get("/cover-check", authenticateToken, insurers.coverCheck);
// Where an insurer's or dealership's towed car goes: every office user, with a reason (services/towRules.js).
router.get("/jobs/:jobId/destinations", authenticateToken, insurers.jobDestinations);
router.post("/jobs/:jobId/destination", authenticateToken, insurers.moveJobDestination);

router.use(authenticateToken, requireFullAdmin);

router.get("/tow-partners", insurers.listTowPartners);
router.patch("/tow-partners/vendors/:vendorId", insurers.updateTowPartner);
router.put("/tow-partners/drivers/:technicianId", insurers.setPartnerDriver);

// Private links to the portal's demo (routes/insurerDemoLinks.js). Before /:id.
router.use("/demo-links", require("./insurerDemoLinks"));

router.get("/", insurers.listInsurers);
router.post("/", insurers.createInsurer);
router.get("/:id", insurers.getInsurer);
router.patch("/:id", insurers.updateInsurer);

router.post("/:id/users", insurers.createUser);
router.patch("/:id/users/:userId", insurers.updateUser);
router.post("/:id/users/:userId/reset-password", insurers.resetUserPassword);
// Lost phone, invitation again, the two-step rule, and the account's history.
router.post("/:id/users/:userId/reset-two-step", require("../controllers/insurerAdminAccountController").resetTwoStep);
router.post("/:id/users/:userId/resend", require("../controllers/insurerAdminAccountController").resendInvitation);
router.put("/:id/two-step-required", require("../controllers/insurerAdminAccountController").setTwoStepRequired);
router.get("/:id/activity/export", require("../controllers/insurerAdminAccountController").exportActivity);
router.get("/:id/activity", require("../controllers/insurerAdminAccountController").listActivity);

// The drivers' scores: Sanad's own, with the quarter's totals to hand over (services/driverScores.js).
router.get("/:id/driver-scores", insurers.driverScores);

router.get("/:id/cars", insurers.listCars);
router.post("/:id/cars/import", insurers.importCars);
router.post("/:id/cars/:carId/cancel", insurers.cancelCar);
router.post("/:id/cars/:carId/restore", insurers.restoreCar);

// A dealership's cover plans and branches (routes/insurerDealerSetup.js).
router.use("/:id", require("./insurerDealerSetup"));

module.exports = router;
