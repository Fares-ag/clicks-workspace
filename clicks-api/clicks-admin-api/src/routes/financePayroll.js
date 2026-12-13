/**
 * Payroll approval in the finance portal, at /api/finance/payroll.
 *
 * Finance never edits a payroll: a finance admin approves the month HR sent
 * (which locks it), or sends it back with a note, downloads the bank file and
 * the month's summary sheet, and marks the month paid. Finance operators do not see salaries.
 */
const express = require("express");
const router = express.Router();
const authenticateFinance = require("../middleware/authenticateFinance");
const { requireFinanceRole } = require("../middleware/authenticateFinance");
const { ensureIndexes } = require("../services/hr/common");
const payroll = require("../controllers/hr/payrollController");

router.use(authenticateFinance, requireFinanceRole("admin"), async (_req, _res, next) => {
  await ensureIndexes();
  next();
});

router.get("/", payroll.financeList);
router.get("/:id", payroll.financeRead);
router.post("/:id/approve", payroll.financeApprove);
router.post("/:id/return", payroll.financeReturn);
router.post("/:id/paid", payroll.financePaid);
router.get("/:id/bank-file", payroll.financeBankFile);
router.get("/:id/summary", payroll.financeSummary);

module.exports = router;
