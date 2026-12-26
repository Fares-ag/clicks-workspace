const express = require("express");
const router = express.Router();
const technicianController = require("../controllers/technicianController");
const { authenticate } = require("../middleware/auth");
const { requireApprovedTechnician } = require("../middleware/requireApprovedTechnician");
const { authenticateInternal } = require("../middleware/internalAuth");
const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");
const {
  authLimiter,
  otpLimiter,
  applicationStatusLimiter,
} = require("../middleware/rateLimiter");
const upload = require("../middleware/upload");

// Operational endpoints additionally require a still-approved, still-active
// account, so a rejected or deactivated technician cannot keep working off a
// token that was issued before the change.
const approvedTechnician = [authenticate(["technician"]), requireApprovedTechnician];

router.post("/login", authLimiter, technicianController.login);
router.post("/forgot-password", authLimiter, technicianController.forgotPassword);
router.post("/verify-reset-otp", otpLimiter, technicianController.verifyResetOTP);
router.post("/reset-password", otpLimiter, technicianController.resetPassword);
router.get("/dashboard", approvedTechnician, technicianController.getDashboard);
router.patch("/status", approvedTechnician, technicianController.toggleStatus);
router.patch("/location", approvedTechnician, technicianController.updateLocation);
router.patch("/lifecycle", approvedTechnician, technicianController.updateAppLifecycle);
router.get("/jobs", approvedTechnician, technicianController.getJobs);
router.post("/jobs", approvedTechnician, technicianController.createTechnicianJob);
router.post("/jobs/:id/accept", approvedTechnician, technicianController.acceptJob);
router.post("/jobs/:id/reject", approvedTechnician, technicianController.rejectJob);
router.post(
  "/jobs/:id/reveal-phone",
  approvedTechnician,
  technicianController.revealCustomerPhone
);
router.post("/fcm-token", approvedTechnician, technicianController.saveFcmToken);
router.delete("/fcm-token", authenticate(["technician"]), technicianController.clearFcmToken);

// Profile routes
router.get("/profile", authenticate(["technician"]), technicianController.getProfile);
router.put("/profile", authenticate(["technician"]), technicianController.updateProfile);
router.post("/delete", authenticate(["technician"]), technicianController.deleteAccount);
router.get("/vehicle", approvedTechnician, technicianController.getVehicle);
router.post(
  "/home-hero",
  approvedTechnician,
  upload.single("homeHero"),
  technicianController.uploadHomeHero
);
router.get("/home-hero", approvedTechnician, technicianController.getHomeHero);

// Money requests: the technician asks finance for purchase money.
const moneyRequestController = require("../controllers/moneyRequestController");
router.get("/money-requests", approvedTechnician, moneyRequestController.listMoneyRequests);
// Before "/money-requests/:id", which would read "vendors" as an id.
router.get("/money-requests/vendors", approvedTechnician, moneyRequestController.listVendors);
router.post(
  "/money-requests",
  approvedTechnician,
  upload.withClearErrors(upload.single("photo")),
  moneyRequestController.createMoneyRequest
);
router.get("/money-requests/:id", approvedTechnician, moneyRequestController.getMoneyRequest);
router.get(
  "/money-requests/:id/photo",
  approvedTechnician,
  moneyRequestController.getMoneyRequestPhoto
);
router.post(
  "/money-requests/:id/cancel",
  approvedTechnician,
  moneyRequestController.cancelMoneyRequest
);
// Admin API -> here (outbox) after finance approved, sent or refused a request.
router.post(
  "/internal/money-request-updated",
  authenticateInternal,
  moneyRequestController.notifyMoneyRequestUpdated
);
// Retired 6 Dec 2026 (answers 410): replaced by package sales below.
router.post(
  "/subscriptions",
  approvedTechnician,
  technicianController.createTechnicianSubscription
);

// Package sales: Settings > Sell a package (controllers/packageSaleController.js).
const packageSales = require("../controllers/packageSaleController");
const selling = [...approvedTechnician, packageSales.requireSelling];
router.get("/package-sales/summary", approvedTechnician, packageSales.getSummary);
router.get("/package-sales/customer", selling, packageSales.lookupCustomer);
router.post("/package-sales/customers", selling, packageSales.createCustomer);
router.post("/package-sales/customers/:customerId/vehicles", selling, packageSales.addVehicle);
router.get("/package-sales/plans", selling, packageSales.listPlans);
router.get("/package-sales", approvedTechnician, packageSales.listSales);
router.post("/package-sales", selling, packageSales.createSale);
router.get("/package-sales/:id", approvedTechnician, packageSales.getSale);
router.post("/package-sales/:id/cancel", approvedTechnician, packageSales.cancelSale);
router.post(
  "/internal/package-sale-updated",
  authenticateInternal,
  packageSales.notifyPackageSaleUpdated
);

// Job submissions: photos of a completed job's papers, van receipts, and
// salary advances (docs/specs/job-papers.md).
const jobPapers = require("../controllers/jobPapersController");
const onePhoto = upload.withClearErrors(upload.single("photo"));
router.get("/papers/summary", approvedTechnician, jobPapers.summary);
router.get("/papers/jobs", approvedTechnician, jobPapers.listJobs);
router.get("/papers/jobs/:jobId", approvedTechnician, jobPapers.getJob);
router.put("/papers/jobs/:jobId", approvedTechnician, jobPapers.saveJob);
router.post("/papers/photos", approvedTechnician, onePhoto, jobPapers.uploadPhoto);
router.get("/papers/photos/:clientId", approvedTechnician, jobPapers.getPhoto);
router.get("/papers/van-receipts", approvedTechnician, jobPapers.listVanReceipts);
router.post("/papers/van-receipts", approvedTechnician, jobPapers.createVanReceipt);
router.post("/papers/van-receipts/:id/photo", approvedTechnician, jobPapers.resendVanReceipt);
router.get("/papers/questions", approvedTechnician, jobPapers.listQuestions);
router.post("/papers/questions/:number", approvedTechnician, jobPapers.answerQuestion);

const salaryAdvance = require("../controllers/salaryAdvanceController");
router.get("/salary-advance", approvedTechnician, salaryAdvance.get);
router.post("/salary-advance", approvedTechnician, salaryAdvance.create);
router.post("/salary-advance/:id/cancel", approvedTechnician, salaryAdvance.cancel);
router.get("/salary-advance/:id/form", approvedTechnician, salaryAdvance.form);

router.post(
  "/internal/notice",
  authenticateInternal,
  require("../controllers/technicianNoticeController").notifyTechnicianNotice
);

router.post(
  "/register",
  authLimiter,
  upload.withClearErrors(
    upload.fields([
      { name: "profilePicture" },
      { name: "licenseFront" },
      { name: "licenseBack" },
      { name: "permitFront" },
      { name: "permitBack" }
    ])
  ),
  technicianController.registerTechnician
);
router.post("/otp/send", otpLimiter, technicianController.sendOTP);
router.post("/otp/verify", otpLimiter, technicianController.verifyOTP);
router.get(
  "/application-status",
  applicationStatusLimiter,
  technicianController.getApplicationStatus
);

/**
 * Admin API -> here when the office deactivates a technician: drop every
 * live socket they hold, so the app stops receiving job events at once. Their
 * REST calls are refused already, and so is a new socket (account check).
 */
router.post("/internal/disconnect", authenticateInternal, (req, res) => {
  const technicianId = String(req.body?.technician_id || "");
  if (!/^[0-9a-fA-F]{24}$/.test(technicianId)) {
    return res
      .status(400)
      .json({ message: "technician_id is required", code: "TECHNICIAN_ID_REQUIRED" });
  }
  const io = req.app.get("io");
  if (!io) {
    return res.status(503).json({ message: "Socket service not initialized" });
  }
  try {
    io.of("/technician").in(`user:${technicianId}`).disconnectSockets(true);
    res.json({ message: "Technician sockets disconnected" });
  } catch (error) {
    console.error("technician socket disconnect failed:", error.message);
    captureHandledError(error, req);
    res.status(500).json({ message: "Failed to disconnect technician" });
  }
});

module.exports = router;
