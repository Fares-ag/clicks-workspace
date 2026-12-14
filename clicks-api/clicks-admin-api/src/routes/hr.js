/**
 * The HR portal's API (hr.clicks.qa), at /api/hr.
 *
 * Who may do what:
 *   write   HR manager and HR officer: staff files, documents, hiring, leave.
 *   manage  HR manager only: pay, bank details, payroll, settings, HR logins.
 *   pay     HR manager and head office: may see pay.
 * Head office HR reads everything in every country and changes nothing here.
 */
const express = require("express");
const router = express.Router();
const authenticateHr = require("../middleware/authenticateHr");
const { requireHrRole } = require("../middleware/authenticateHr");
const { authLimiter, documentReadLimiter } = require("../middleware/rateLimiter");
const upload = require("../middleware/upload");
const auth = require("../controllers/hr/authController");
const staff = require("../controllers/hr/staffController");
const hiring = require("../controllers/hr/hiringController");
const leave = require("../controllers/hr/leaveController");
const payroll = require("../controllers/hr/payrollController");
const office = require("../controllers/hr/settingsController");
const advances = require("../controllers/hr/advanceController");

const write = requireHrRole("manager", "officer");
const manage = requireHrRole("manager");
const pay = requireHrRole("manager", "head_office");
const headOffice = requireHrRole("head_office");
const scans = upload.fields([
  { name: "front", maxCount: 1 },
  { name: "back", maxCount: 1 },
]);
const cv = upload.fields([{ name: "cv", maxCount: 1 }]);

router.post("/auth/login", authLimiter, auth.login);
router.post("/auth/two-step/confirm", authLimiter, auth.confirmTwoStep);

router.use(authenticateHr);

router.get("/me", auth.me);
router.post("/auth/password", auth.changePassword);
router.get("/users", manage, auth.listUsers);
router.post("/users", manage, auth.createUser);
router.patch("/users/:id", manage, auth.updateUser);

router.get("/home", office.home);
// Head office: every country side by side.
router.get("/overview", headOffice, office.overview);
// Differences between staff files and their documents, and the days coming up.
router.get("/checks", staff.listChecks);
router.get("/settings", office.readSettings);
router.put("/settings", manage, office.saveSettings);
router.get("/audit", pay, office.auditLog);

router.get("/staff", staff.list);
router.post("/staff", write, staff.create);
router.post("/staff/bring-in", write, staff.bringIn);
router.get("/staff/:id", staff.read);
router.patch("/staff/:id", write, staff.update);
router.get("/staff/:id/pay", pay, staff.readPay);
router.post("/staff/:id/pay", manage, staff.setPay);
router.put("/staff/:id/bank", manage, staff.setBank);
router.post("/staff/:id/documents", write, scans, staff.addDocument);
router.post("/staff/:id/documents/override", manage, staff.overrideAppDocument);
router.post("/staff/:id/letters", write, office.issue);
// Salary advances: the request prints its form; a manager approves or refuses it (checked inside).
router.get("/staff/:id/advances", advances.list);
router.post("/staff/:id/advances", write, advances.create);
router.post("/advances/:id/decision", write, advances.decide);
router.post("/advances/:id/settle", manage, advances.settle);
router.post("/staff/:id/checks", write, staff.lookAtCheck);
router.post("/staff/:id/probation", write, staff.decideProbation);
router.post("/staff/:id/leaving", write, staff.startLeaving);
router.post("/staff/:id/leaving/check", write, staff.tickLeaving);
router.post("/staff/:id/leaving/cancel", write, staff.cancelLeaving);
router.post("/staff/:id/leaving/complete", write, staff.completeLeaving);

router.get("/documents", staff.listDocuments);
// Reads the details off a scan for HR to check. Saves nothing.
router.post("/documents/read", write, documentReadLimiter, scans, staff.readScan);
router.patch("/documents/:id", write, scans, staff.updateDocument);
router.delete("/documents/:id", write, staff.removeDocument);
router.post("/documents/:id/override", manage, staff.overrideDocument);
router.get("/files/:id", staff.readFile);

router.get("/letters", office.listIssued);
router.get("/letters/:id", office.readIssued);

router.get("/hiring", hiring.board);
router.post("/hiring/openings", write, hiring.createOpening);
router.patch("/hiring/openings/:id", write, hiring.updateOpening);
router.post("/hiring/applicants", write, cv, hiring.createApplicant);
router.patch("/hiring/applicants/:id", write, hiring.updateApplicant);
router.post("/hiring/applicants/:id/notes", write, hiring.addNote);
router.post("/hiring/applicants/:id/onboarding", write, hiring.tickOnboarding);
router.post("/hiring/applicants/:id/start", write, hiring.start);

router.get("/leave", leave.overview);
router.get("/leave/person/:id", leave.personLeave);
router.get("/leave/balances", leave.balances);
router.get("/leave/all", leave.allLeave);
router.post("/leave", write, leave.request);
router.post("/leave/:id/decision", write, leave.decide);
router.get("/attendance", leave.attendance);
router.put("/attendance/:employeeId/:day", write, leave.mark);

router.get("/leaving", staff.listLeaving);

router.get("/payroll", pay, payroll.listRuns);
router.post("/payroll/runs", manage, payroll.startRun);
router.get("/payroll/runs/:id", pay, payroll.readRun);
router.post("/payroll/runs/:id/recalculate", manage, payroll.recalculate);
// Sending a month to finance is the HR sign-off: a manager's or head office's.
router.post("/payroll/runs/:id/submit", pay, payroll.submit);
router.post("/payroll/runs/:id/withdraw", manage, payroll.withdraw);
router.delete("/payroll/runs/:id", manage, payroll.removeRun);
router.get("/payroll/runs/:id/bank-file", manage, payroll.bankFile);
router.get("/payroll/runs/:id/summary", pay, payroll.summary);
router.get("/payroll/runs/:id/payslips", pay, payroll.readPayslips);
router.get("/payroll/payslips/:id", pay, payroll.readPayslip);
router.get("/payroll/items", pay, payroll.listItems);
router.post("/payroll/items", manage, payroll.addItem);
router.delete("/payroll/items/:id", manage, payroll.removeItem);

module.exports = router;
