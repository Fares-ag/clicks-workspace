const express = require("express");
const router = express.Router();
const authenticateToken = require("../middleware/auth");
const { requireFullAdmin, requireGroupSettings } = require("../middleware/rbac");
const opsSettingsController = require("../controllers/opsSettingsController");
const { sendServicePhoto } = require("../../../clicks-shared/services/servicePhotos");

// Service photos are the pictures every customer sees: open, so an <img> can
// load them without a sign-in.
router.get("/service-photos/:id", sendServicePhoto);

router.get("/", authenticateToken, requireFullAdmin, opsSettingsController.getOpsSettings);
router.get("/meta", authenticateToken, requireFullAdmin, opsSettingsController.getOpsSettingsMeta);
// Shared by every market: head office and the default market's admins only.
router.put("/", authenticateToken, requireGroupSettings, opsSettingsController.updateOpsSettings);
router.post(
  "/service-photos",
  authenticateToken,
  requireGroupSettings,
  opsSettingsController.uploadServicePhoto
);

module.exports = router;
