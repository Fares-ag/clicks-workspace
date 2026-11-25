const express = require("express");
const router = express.Router();
const authenticateToken = require("../middleware/auth");
const { requireRoles } = require("../middleware/rbac");
const ctrl = require("../controllers/superController");

// Head office only. A Country GM or a dispatcher is refused (403).
const requireSuperAdmin = requireRoles(["Super Admin"]);

const hq = [authenticateToken, requireSuperAdmin];

router.get("/comparison", ...hq, ctrl.comparison);
router.get("/series", ...hq, ctrl.series);
router.post("/enter-country", ...hq, ctrl.enterCountry);
router.get("/audit", ...hq, ctrl.audit);
router.get("/staff", ...hq, ctrl.staff);

// Zones: only head office draws and publishes.
router.get("/countries/:code/zones", ...hq, ctrl.listZones);
router.put("/countries/:code/zones/:zoneId", ...hq, ctrl.saveZoneDraft);
router.post("/countries/:code/zones/:zoneId/publish", ...hq, ctrl.publishZone);
router.post("/countries/:code/zones/:zoneId/restore", ...hq, ctrl.restoreZone);
router.post("/countries/:code/zones/:zoneId/unpublish", ...hq, ctrl.unpublishZone);

module.exports = router;
