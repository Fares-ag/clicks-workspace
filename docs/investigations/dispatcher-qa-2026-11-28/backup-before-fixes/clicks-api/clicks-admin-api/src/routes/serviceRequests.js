const express = require("express");
const router = express.Router();
const { guardCountry } = require("../middleware/countryGuard");
const FreeInspection = require("../../../clicks-shared/models/FreeInspection");
const ServiceRequest = require("../../../clicks-shared/models/ServiceRequest");
// A row of another market named in the address is refused (403).
router.param("id", guardCountry(ServiceRequest));
router.param("offerId", guardCountry(FreeInspection));
const authenticateToken = require("../middleware/auth");
const { requireOps } = require("../middleware/rbac");
const serviceRequestController = require("../controllers/serviceRequestController");

router.get(
  "/",
  authenticateToken,
  requireOps,
  serviceRequestController.getServiceRequests
);
router.post(
  "/offers/:offerId/open-lead",
  authenticateToken,
  requireOps,
  serviceRequestController.openOfferLead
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
