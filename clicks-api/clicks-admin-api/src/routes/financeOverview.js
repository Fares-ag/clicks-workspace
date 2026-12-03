const express = require("express");
const router = express.Router();
const authenticateToken = require("../middleware/auth");
const { requireFullAdmin } = require("../middleware/rbac");
const financeOverviewController = require("../controllers/financeOverviewController");
const financeMoneyRequestController = require("../controllers/financeMoneyRequestController");

// Read-only mirror of the finance portal's figures for full admins. The finance
// portal (mounted at /api/finance) remains the only place they can be edited.
router.get("/summary", authenticateToken, requireFullAdmin, financeOverviewController.getSummary);
router.get("/jobs", authenticateToken, requireFullAdmin, financeOverviewController.listJobs);

// Technicians' money requests, as finance sees them, to read only: only
// finance approves, refuses and marks them sent (owner, 1 Dec 2026).
// "/counts" is declared before the ":id" route.
router.get(
  "/money-requests",
  authenticateToken,
  requireFullAdmin,
  financeMoneyRequestController.listMoneyRequests
);
router.get(
  "/money-requests/counts",
  authenticateToken,
  requireFullAdmin,
  financeMoneyRequestController.moneyRequestCounts
);
router.get(
  "/money-requests/:id/photo",
  authenticateToken,
  requireFullAdmin,
  financeMoneyRequestController.getMoneyRequestPhoto
);

module.exports = router;
