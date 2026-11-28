const express = require("express");
const router = express.Router();
const authenticateToken = require("../middleware/auth");
const { requireFullAdmin } = require("../middleware/rbac");
const vehicleInsuranceController = require("../controllers/vehicleInsuranceController");

// Client names and phones. No dispatcher page uses them: full admins only.
router.get(
  "/",
  authenticateToken,
  requireFullAdmin,
  vehicleInsuranceController.getVehicleInsurances
);
router.post(
  "/",
  authenticateToken,
  requireFullAdmin,
  vehicleInsuranceController.createVehicleInsurance
);
router.get(
  "/:id",
  authenticateToken,
  requireFullAdmin,
  vehicleInsuranceController.getVehicleInsuranceById
);
router.put(
  "/:id",
  authenticateToken,
  requireFullAdmin,
  vehicleInsuranceController.updateVehicleInsurance
);
router.delete(
  "/:id",
  authenticateToken,
  requireFullAdmin,
  vehicleInsuranceController.deleteVehicleInsurance
);

module.exports = router;
