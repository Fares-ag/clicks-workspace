const express = require("express");
const router = express.Router();
const authenticateToken = require("../middleware/auth");
const { requireRoles } = require("../middleware/rbac");
const ctrl = require("../controllers/superController");

// Head office only. A Country GM or a dispatcher is refused (403).
const requireSuperAdmin = requireRoles(["Super Admin"]);

router.get("/comparison", authenticateToken, requireSuperAdmin, ctrl.comparison);

module.exports = router;
