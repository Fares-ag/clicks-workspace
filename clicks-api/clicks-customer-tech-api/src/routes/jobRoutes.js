const express = require("express");
const router = express.Router();
const jobController = require("../controllers/jobController");
const { authenticate } = require("../middleware/auth");
const {
  requireApprovedTechnician,
  requireApprovedTechnicianIfTechnician,
} = require("../middleware/requireApprovedTechnician");

// A technician token is issued at login whatever the application state, so the
// job lifecycle re-checks that the account is still Approved and still active
// on every request. Without this a rejected or self-deleted technician keeps
// working — and keeps reading the technician roster — for the 7-day life of the
// token they already hold.
const approvedTechnician = [authenticate(["technician"]), requireApprovedTechnician];
// Shared with customers: customer tokens pass through untouched.
const customerOrApprovedTechnician = [
  authenticate(["customer", "technician"]),
  requireApprovedTechnicianIfTechnician,
];

router.param("id", (req, res, next, id) => {
  if (!/^[a-f0-9]{24}$/i.test(String(id))) {
    return res.status(400).json({ error: "This job could not be found", code: "INVALID_JOB_ID" });
  }
  next();
});

// Session resume endpoints (must be before /:id routes)
router.get("/customer/session", authenticate(["customer"]), jobController.getCustomerSession);
router.get("/customer/active", authenticate(["customer"]), jobController.getCustomerActiveJob);
router.get("/customer/active-sos", authenticate(["customer"]), jobController.getCustomerActiveSOS);
router.get("/technician/session", approvedTechnician, jobController.getTechnicianSession);
router.get("/technician/active", approvedTechnician, jobController.getTechnicianActiveJob);

// POST "/" (customer job self-creation) removed: it let a customer set the job
// price, pick the assigned technician and hijack any SOS request by id.
router.get("/", customerOrApprovedTechnician, jobController.getJobs);
router.get("/customer/history", authenticate(["customer"]), jobController.getCustomerJobs);
router.patch("/:id/status", approvedTechnician, jobController.updateJobStatus);
router.patch("/:id/details", approvedTechnician, jobController.updateJobDetails);
router.post(
  "/:id/signature",
  approvedTechnician,
  (req, res, next) => {
    require("../middleware/upload").single("signature")(req, res, (err) => {
      if (!err) return next();
      const message = err.message || "Invalid upload";
      return res.status(400).json({ error: message });
    });
  },
  jobController.uploadCustomerSignature
);
// Proof of the job: the technician's arrival and end photos (controllers/jobPhotoController.js).
router.post(
  "/:id/photos",
  approvedTechnician,
  (req, res, next) => {
    const upload = require("../middleware/upload");
    return upload.withClearErrors(upload.single("photo"))(req, res, next);
  },
  require("../controllers/jobPhotoController").uploadJobPhoto
);
router.post("/:id/rate", authenticate(["customer"]), jobController.rateJob);
router.post(
  "/:id/rating-prompted",
  authenticate(["customer"]),
  jobController.markRatingPrompted
);
router.get(
  "/:id/activity-detail",
  approvedTechnician,
  jobController.getActivityDetail
);
router.get("/:id", customerOrApprovedTechnician, jobController.getJobById);

router.post("/:id/arrive", approvedTechnician, jobController.markArrived);
router.post("/:id/start", approvedTechnician, jobController.startJob);
router.post("/:id/repairs", approvedTechnician, jobController.addRepairProcedure);
router.get("/:id/total", customerOrApprovedTechnician, jobController.calculateTotal);
router.post("/:id/complete", approvedTechnician, jobController.markCompleted);
router.post("/:id/cancel", approvedTechnician, jobController.cancelJobByTechnician);
router.post(
  "/:id/cancel-customer",
  authenticate(["customer"]),
  jobController.cancelJobByCustomer
);
router.post("/:id/garage", approvedTechnician, jobController.sendCustomerJobToGarage);
router.post("/:id/payment", approvedTechnician, jobController.confirmPayment);
router.post("/:id/pay-cash", authenticate(["customer"]), jobController.payCash);
router.post(
  "/:id/skipcash/session",
  authenticate(["customer"]),
  require("../controllers/skipcashController").createSession
);
// SOS inspection fee: the customer pays it to confirm a held job.
router.post(
  "/:id/inspection-fee/session",
  authenticate(["customer"]),
  require("../controllers/inspectionFeeController").createSession
);
router.get(
  "/:id/inspection-fee/status",
  authenticate(["customer"]),
  require("../controllers/inspectionFeeController").getStatus
);
router.get(
  "/:id/inspection-fee/receipt",
  authenticate(["customer"]),
  require("../controllers/inspectionFeeController").getReceipt
);
router.get(
  "/:id/inspection-fee/receipt/download",
  authenticate(["customer"]),
  require("../controllers/inspectionFeeController").downloadReceipt
);
// Customer polling and the technician's "re-check card payment" button.
router.get(
  "/:id/skipcash/status",
  customerOrApprovedTechnician,
  require("../controllers/skipcashController").getStatus
);
router.post(
  "/:id/skipcash/recheck",
  customerOrApprovedTechnician,
  require("../controllers/skipcashController").getStatus
);
// Technician cancels an open card checkout (after a live SkipCash check).
router.post(
  "/:id/skipcash/cancel",
  approvedTechnician,
  require("../controllers/skipcashController").cancelCheckout
);
router.post("/:id/hold-request", approvedTechnician, jobController.requestHold);
router.delete(
  "/:id/hold-request",
  approvedTechnician,
  jobController.cancelHoldRequestHandler
);

// The technician takes their own job off hold; it returns to the stage it
// was held at.
router.post("/:id/resume", approvedTechnician, jobController.resumeHeldJob);
// A dealership's car: the technician advises the owner to visit the workshop (controllers/visitAdvisedController.js).
router.post("/:id/visit-advised", approvedTechnician, require("../controllers/visitAdvisedController").adviseVisit);

router.get("/technicians/nearby", customerOrApprovedTechnician, jobController.findNearbyTechnicians);

module.exports = router;
