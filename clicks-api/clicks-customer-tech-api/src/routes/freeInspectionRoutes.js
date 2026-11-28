const express = require("express");
const router = express.Router();
const { authenticate } = require("../middleware/auth");
const ctrl = require("../controllers/freeInspectionController");

// The free inspection offered to a customer staff brought into the app.
router.get("/", authenticate(["customer"]), ctrl.getFreeInspection);
router.post("/confirm", authenticate(["customer"]), ctrl.confirmFreeInspection);
router.post("/request-time", authenticate(["customer"]), ctrl.requestAnotherTime);

module.exports = router;
