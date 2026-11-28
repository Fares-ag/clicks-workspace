const express = require("express");
const router = express.Router();
const authenticateToken = require("../middleware/auth");
const { requireFullAdmin, requireGroupSettings } = require("../middleware/rbac");
const opsSettingsController = require("../controllers/opsSettingsController");

router.get("/", authenticateToken, requireFullAdmin, opsSettingsController.getOpsSettings);
router.get("/meta", authenticateToken, requireFullAdmin, opsSettingsController.getOpsSettingsMeta);
// Shared by every market: head office and the default market's admins only.
router.put("/", authenticateToken, requireGroupSettings, opsSettingsController.updateOpsSettings);

module.exports = router;
