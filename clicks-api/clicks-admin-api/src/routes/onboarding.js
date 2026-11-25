const express = require("express");
const authenticateToken = require("../middleware/auth");
const { requireOnboarding } = require("../middleware/rbac");
const ctrl = require("../controllers/onboardingController");

const router = express.Router();

// Customer onboarding: full admins and the Mobile Support Specialist.
router.use(authenticateToken, requireOnboarding);

router.get("/", ctrl.list);
router.post("/", ctrl.create);
router.get("/summary", ctrl.summary);
router.get("/lookup", ctrl.lookup);
router.get("/catalog", ctrl.catalog);
router.get("/catalog/models", ctrl.catalogModels);
router.get("/staff", ctrl.staff);
router.get("/:id", ctrl.detail);
router.patch("/:id", ctrl.update);
router.post("/:id/notes", ctrl.addNote);
router.post("/:id/invite", ctrl.recordInvite);
router.post("/:id/inspection", ctrl.offerInspection);
router.post("/:id/inspection/withdraw", ctrl.withdrawInspection);
router.post("/:id/vehicles", ctrl.addVehicle);
router.delete("/:id/vehicles/:vehicleId", ctrl.removeVehicle);

module.exports = router;
