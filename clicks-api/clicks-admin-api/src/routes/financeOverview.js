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

// Technicians' money requests, as finance sees them. A full admin can also
// approve, refuse and mark them sent (owner, 3 Dec 2026), with the finance
// portal's own handlers: same checks, same settlement lines, same messages to
// the technician. "/counts" is declared before the ":id" routes.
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
router.post(
  "/money-requests/:id/approve",
  authenticateToken,
  requireFullAdmin,
  financeMoneyRequestController.approveMoneyRequest
);
router.post(
  "/money-requests/:id/refuse",
  authenticateToken,
  requireFullAdmin,
  financeMoneyRequestController.refuseMoneyRequest
);
router.post(
  "/money-requests/:id/sent",
  authenticateToken,
  requireFullAdmin,
  financeMoneyRequestController.markMoneyRequestSent
);

// Packages sold by technicians, as finance sees them, with the same Fawran
// confirm / not received buttons (the finance portal's own handlers).
const financePackageSaleController = require("../controllers/financePackageSaleController");
router.get(
  "/package-sales",
  authenticateToken,
  requireFullAdmin,
  financePackageSaleController.listPackageSales
);
router.get(
  "/package-sales/counts",
  authenticateToken,
  requireFullAdmin,
  financePackageSaleController.packageSaleCounts
);
router.post(
  "/package-sales/:id/confirm-fawran",
  authenticateToken,
  requireFullAdmin,
  financePackageSaleController.confirmFawranSale
);
router.post(
  "/package-sales/:id/reject-fawran",
  authenticateToken,
  requireFullAdmin,
  financePackageSaleController.rejectFawranSale
);

module.exports = router;
