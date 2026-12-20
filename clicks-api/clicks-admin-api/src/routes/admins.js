const express = require("express");
const router = express.Router();
const upload = require("../middleware/upload");
const adminController = require("../controllers/adminController");
const adminAuditController = require("../controllers/adminAuditController");
const authenticateToken = require("../middleware/auth");
const { requireFullAdmin } = require("../middleware/rbac");
const { guardCountry } = require("../middleware/countryGuard");

// Another market's member of staff named in the address is refused (403).
// Someone who works in several countries belongs to each of them.
router.param("id", guardCountry(require("../../../clicks-shared/models/Admin"), { accessList: true }));

router.get("/audit-log", authenticateToken, requireFullAdmin, adminAuditController.listAuditLog);

// Dispatcher Logs: everything office staff did, in words (full admins only).
const staffActivityController = require("../controllers/staffActivityController");
router.get("/staff-activity/filters", authenticateToken, requireFullAdmin, staffActivityController.staffActivityFilters);
router.get("/staff-activity", authenticateToken, requireFullAdmin, staffActivityController.listStaffActivity);

router.get("/", authenticateToken, requireFullAdmin, adminController.getAdmins);

router.post(
  "/",
  authenticateToken,
  requireFullAdmin,
  upload.single("profileImage"),
  adminController.createAdmin
);

router.get("/:id", authenticateToken, requireFullAdmin, adminController.getAdminById);

router.put("/:id", authenticateToken, requireFullAdmin, adminController.updateAdmin);

router.put(
  "/:id/status",
  authenticateToken,
  requireFullAdmin,
  adminController.toggleAdminStatus
);

router.delete("/:id", authenticateToken, requireFullAdmin, adminController.deleteAdmin);

router.post(
  "/:id/upload-profile",
  authenticateToken,
  requireFullAdmin,
  upload.single("file"),
  adminController.uploadProfilePicture
);

module.exports = router;
