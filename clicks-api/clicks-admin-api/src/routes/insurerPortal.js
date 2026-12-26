/** The insurance portal's own API: an insurer's staff, and nobody else (see the controller). */
const express = require("express");
const router = express.Router();
const authenticateInsurer = require("../middleware/authenticateInsurer");
const { authLimiter } = require("../middleware/rateLimiter");
const portal = require("../controllers/insurerPortalController");

router.post("/auth/login", authLimiter, portal.login);

router.use(authenticateInsurer);

router.get("/me", portal.me);
router.get("/cover", portal.lookUpCover);

router.get("/cases/live", portal.liveCases);
router.get("/cases", portal.listCases);
router.post("/cases", portal.openCase);
router.get("/cases/:id", portal.getCase);

router.get("/cars/export", portal.exportCars);
router.get("/cars/template", portal.carsTemplate);
router.get("/cars", portal.listCars);
router.post("/cars/import", portal.importCars);
router.post("/cars", portal.addCar);
router.post("/cars/:id/cancel", portal.cancelCar);
router.post("/cars/:id/restore", portal.restoreCar);

router.get("/reports/export", portal.exportReport);
router.get("/reports", portal.reports);
router.get("/statement/export", portal.exportStatement);
router.get("/statement", portal.statement);

module.exports = router;
