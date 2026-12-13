/**
 * Office check-in, at /api/office-attendance (admin portal logins) and
 * /api/finance/office-attendance (finance portal logins). See
 * controllers/hr/officeAttendanceController.js: off until HR switches it on.
 */
const express = require("express");
const authenticateToken = require("../middleware/auth");
const authenticateFinance = require("../middleware/authenticateFinance");
const controller = require("../controllers/hr/officeAttendanceController");

function routerFor(authenticate) {
  const router = express.Router();
  router.use(authenticate);
  router.get("/", controller.status);
  router.post("/", controller.check);
  return router;
}

module.exports = { admin: routerFor(authenticateToken), finance: routerFor(authenticateFinance) };
