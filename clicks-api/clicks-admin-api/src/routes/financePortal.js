const express = require("express");
const router = express.Router();
const authenticateFinance = require("../middleware/authenticateFinance");
const { requireFinanceRole } = require("../middleware/authenticateFinance");
const { authLimiter } = require("../middleware/rateLimiter");
const financePortalController = require("../controllers/financePortalController");
const financeVendorController = require("../controllers/financeVendorController");
const financePurchaseController = require("../controllers/financePurchaseController");
const financeSettlementController = require("../controllers/financeSettlementController");
const financeCashboxController = require("../controllers/financeCashboxController");
const financeReportController = require("../controllers/financeReportController");

router.post("/auth/login", authLimiter, financePortalController.login);
// The phone app's next pair of tokens (services/financeSession.js).
router.post("/auth/refresh", financePortalController.refresh);

// Sanad Finance, the phone app: each person's phones and the alerts they get.
const financeDevicesController = require("../controllers/financeDevicesController");
router.get("/devices", authenticateFinance, financeDevicesController.mine);
router.post("/devices", authenticateFinance, financeDevicesController.register);
router.patch("/devices/:id/prefs", authenticateFinance, financeDevicesController.setPrefs);
router.delete("/devices/:id", authenticateFinance, financeDevicesController.removeMine);

router.get("/me", authenticateFinance, financePortalController.me);
router.get("/dashboard", authenticateFinance, financePortalController.dashboard);

// Vendors are finance-owned: the admin console has no vendor CRUD.
router.get("/vendors", authenticateFinance, financeVendorController.listVendors);
router.post("/vendors", authenticateFinance, financeVendorController.createVendor);
router.patch("/vendors/:id", authenticateFinance, financeVendorController.updateVendor);
router.delete("/vendors/:id", authenticateFinance, financeVendorController.deleteVendor);

router.get("/purchases", authenticateFinance, financePurchaseController.listPurchases);
router.get("/purchases/summary", authenticateFinance, financePurchaseController.vendorSummary);
router.get("/purchases/export.csv", authenticateFinance, financePurchaseController.exportPurchasesCsv);
router.get("/jobs/:jobId/purchases", authenticateFinance, financePurchaseController.listJobPurchases);
router.post("/jobs/:jobId/purchases", authenticateFinance, financePurchaseController.createPurchase);
router.patch("/purchases/:id", authenticateFinance, financePurchaseController.updatePurchase);
router.delete("/purchases/:id", authenticateFinance, financePurchaseController.voidPurchase);

router.get("/technicians", authenticateFinance, financePortalController.listTechnicians);
router.get("/sources", authenticateFinance, financePortalController.listSources);

// Cash box: cash collected from technicians, deposits to the bank, cash in hand.
router.get("/cashbox", authenticateFinance, financeCashboxController.getCashbox);
router.post("/cashbox/movements", authenticateFinance, financeCashboxController.createMovement);
router.delete("/cashbox/movements/:id", authenticateFinance, financeCashboxController.voidMovement);

router.get("/reports/monthly", authenticateFinance, financeReportController.monthlyReport);

// Technicians' money requests: approve, refuse, mark sent after the Fawran
// transfer. "/counts" is declared before the ":id" routes.
const financeMoneyRequestController = require("../controllers/financeMoneyRequestController");
router.get("/money-requests", authenticateFinance, financeMoneyRequestController.listMoneyRequests);
router.get("/money-requests/counts", authenticateFinance, financeMoneyRequestController.moneyRequestCounts);
// The phone app's Home: asked, approved, sent and settled.
router.get("/money-requests/journey", authenticateFinance, financeMoneyRequestController.moneyRequestJourney);
router.get(
  "/money-requests/:id/photo",
  authenticateFinance,
  financeMoneyRequestController.getMoneyRequestPhoto
);
router.post(
  "/money-requests/:id/approve",
  authenticateFinance,
  financeMoneyRequestController.approveMoneyRequest
);
router.post(
  "/money-requests/:id/refuse",
  authenticateFinance,
  financeMoneyRequestController.refuseMoneyRequest
);
router.post(
  "/money-requests/:id/sent",
  authenticateFinance,
  financeMoneyRequestController.markMoneyRequestSent
);
// The receipt for a job's inspection fee (card payment apart from the bill).
router.get(
  "/jobs/:id/inspection-fee/receipt",
  authenticateFinance,
  require("../controllers/receiptController").downloadFeeReceiptByJob
);

// Packages sold by technicians; Fawran sales wait for finance here.
const financePackageSaleController = require("../controllers/financePackageSaleController");
router.get("/package-sales", authenticateFinance, financePackageSaleController.listPackageSales);
router.get("/package-sales/counts", authenticateFinance, financePackageSaleController.packageSaleCounts);
router.post(
  "/package-sales/:id/confirm-fawran",
  authenticateFinance,
  financePackageSaleController.confirmFawranSale
);
router.post(
  "/package-sales/:id/reject-fawran",
  authenticateFinance,
  financePackageSaleController.rejectFawranSale
);

// Technician cash settlements. "/settlements/next" is declared before
// "/settlements/:id" so the param route cannot swallow it.
router.get("/settlements", authenticateFinance, financeSettlementController.listSettlements);
router.post("/settlements", authenticateFinance, financeSettlementController.createSettlement);
router.get("/settlements/next", authenticateFinance, financeSettlementController.getNextSettlementDefaults);
router.get(
  "/settlements/technician-summary",
  authenticateFinance,
  financeSettlementController.getTechnicianCashSummary
);
router.get("/settlements/:id", authenticateFinance, financeSettlementController.getSettlement);
router.patch("/settlements/:id", authenticateFinance, financeSettlementController.updateSettlement);
router.delete("/settlements/:id", authenticateFinance, financeSettlementController.deleteSettlement);
router.get(
  "/settlements/:id/job-candidates",
  authenticateFinance,
  financeSettlementController.listJobCandidates
);
router.post("/settlements/:id/close", authenticateFinance, financeSettlementController.closeSettlement);
// Same split as job audits: closing is the operator's job, unlocking cash that
// was already collected is reserved for the "admin" finance role.
router.post(
  "/settlements/:id/reopen",
  authenticateFinance,
  requireFinanceRole("admin"),
  financeSettlementController.reopenSettlement
);

router.get("/jobs", authenticateFinance, financePortalController.listJobs);
// Declared before "/jobs/:id" — otherwise the param route swallows "export.csv".
router.get("/jobs/export.csv", authenticateFinance, financePortalController.exportJobsCsv);
router.get("/jobs/summary", authenticateFinance, financePortalController.jobsSummary);
router.get("/jobs/:id/neighbours", authenticateFinance, financePortalController.jobNeighbours);
router.get("/jobs/:id/history", authenticateFinance, financePortalController.getJobHistory);
router.post("/jobs/:id/issues", authenticateFinance, financePortalController.flagJobIssue);
router.post(
  "/jobs/:id/issues/:issueId/clear",
  authenticateFinance,
  financePortalController.clearJobIssue
);
router.get("/jobs/:id", authenticateFinance, financePortalController.getJob);
router.patch(
  "/jobs/:id/job-reference",
  authenticateFinance,
  financePortalController.updateJobReference
);
router.patch("/jobs/:id/finance", authenticateFinance, financePortalController.updateFinance);
router.post("/jobs/:id/audit", authenticateFinance, financePortalController.auditJob);
// Re-auditing an audited job is the one way past the lock without reopening it:
// it demands a reason and stamps the job as re-audited.
// Open to any finance operator by design, per the contract ("all under
// /api/finance, all behind authenticateFinance"): re-audit is the operator's
// correction path and every use records a mandatory reason in FinanceAuditLog.
// Reopening below stays admin-only because it clears the lock outright and
// leaves the money freely editable afterwards with no reason attached. If
// audited money must be admin-gated too, add requireFinanceRole("admin") here.
router.post("/jobs/:id/reaudit", authenticateFinance, financePortalController.reauditJob);
// Editing and auditing are the operator's day job; only unlocking an already
// audited job (which lets its revenue/cost/profit snapshot be rewritten) is
// restricted to the senior "admin" finance role.
router.post(
  "/jobs/:id/reopen",
  authenticateFinance,
  requireFinanceRole("admin"),
  financePortalController.reopenAudit
);

// Card / wallet / Fawran confirmed outside SkipCash: reference required, audited.
const paymentAdmin = require("../controllers/paymentAdminController");
router.post("/jobs/:id/mark-paid", authenticateFinance, paymentAdmin.markJobPaidByFinance);
// Refund cases: any finance user may request; approval needs the finance
// "admin" role and a different person from the requester.
router.get("/refunds", authenticateFinance, paymentAdmin.listRefundsHandler);
router.post("/refunds", authenticateFinance, paymentAdmin.requestRefundHandler);
router.get("/refunds/:id", authenticateFinance, paymentAdmin.getRefundHandler);
router.post("/refunds/:id/approve", authenticateFinance, paymentAdmin.approveRefundHandler);
router.post("/refunds/:id/reject", authenticateFinance, paymentAdmin.rejectRefundHandler);
router.get("/refunds/:id/credit-note", authenticateFinance, paymentAdmin.creditNotePdfHandler);

// Repzo, the accounting system: what was sent to its books, and what failed.
const financeRepzoController = require("../controllers/financeRepzoController");
router.get("/repzo/status", authenticateFinance, financeRepzoController.status);
router.get("/repzo/items", authenticateFinance, financeRepzoController.listItems);
router.get("/repzo/jobs/:jobId", authenticateFinance, financeRepzoController.jobItems);
router.post("/repzo/check", authenticateFinance, financeRepzoController.checkSetup);
router.post("/repzo/run", authenticateFinance, financeRepzoController.runNow);
router.post("/repzo/items/:id/retry", authenticateFinance, financeRepzoController.retryItem);
router.post("/repzo/items/:id/handled", authenticateFinance, financeRepzoController.markHandled);
router.post(
  "/repzo/items/:id/clear-changed",
  authenticateFinance,
  financeRepzoController.clearChanged
);

module.exports = router;
