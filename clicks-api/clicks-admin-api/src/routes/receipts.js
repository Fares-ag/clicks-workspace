const express = require("express");
const router = express.Router();
const { guardCountry } = require("../middleware/countryGuard");
// A row of another market named in the address is refused (403).
router.param("id", guardCountry(require("../../../clicks-shared/models/Receipt")));
router.param("jobId", guardCountry(require("../../../clicks-shared/models/Job")));
const authenticateToken = require("../middleware/auth");
const { requireOps } = require("../middleware/rbac");
const receiptController = require("../controllers/receiptController");

const ops = [authenticateToken, requireOps];

router.get("/job/:jobId/download", ...ops, receiptController.downloadReceiptByJob);
router.get(
  "/job/:jobId/inspection-fee/download",
  ...ops,
  receiptController.downloadFeeReceiptByJob
);
router.get("/job/:jobId", ...ops, receiptController.getReceiptByJob);
router.get("/:id/download", ...ops, receiptController.downloadReceipt);

module.exports = router;
