/** The dealership portal's Visits advised (controllers/insurerVisitsController.js). Mounted under /api/insurer after sign-in. */
const express = require("express");
const router = express.Router();
const { requireRight: right } = require("../../../clicks-shared/services/insurerRights");
const visits = require("../controllers/insurerVisitsController");

router.get("/", right("visits.view"), visits.listVisits);
router.patch("/:jobId", right("visits.manage"), visits.updateVisit);

module.exports = router;
