const express = require("express");
const router = express.Router();
const { guardCountry } = require("../middleware/countryGuard");
// A row of another market named in the address is refused (403).
router.param("id", guardCountry(require("../../../clicks-shared/models/ServiceRequest")));
const authenticateToken = require("../middleware/auth");
const { requireOps } = require("../middleware/rbac");
const serviceRequestController = require("../controllers/serviceRequestController");

router.get(
  "/",
  authenticateToken,
  requireOps,
  serviceRequestController.getServiceRequests
);
router.get(
  "/:id",
  authenticateToken,
  requireOps,
  serviceRequestController.getServiceRequestById
);

router.post(
  "/:id/decline",
  authenticateToken,
  requireOps,
  serviceRequestController.declineServiceRequest
);

module.exports = router;
