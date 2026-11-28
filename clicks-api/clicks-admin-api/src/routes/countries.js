const express = require("express");
const router = express.Router();
const authenticateToken = require("../middleware/auth");
const { requireRoles, ALL_STAFF } = require("../middleware/rbac");
const ctrl = require("../controllers/countryController");

const requireSuperAdmin = requireRoles([ctrl.SUPER_ADMIN]);

// Everyone on staff may ask which market they are in; only head office sees
// the others, and only head office changes one.
router.get("/", authenticateToken, requireRoles(ALL_STAFF), ctrl.listAll);
router.post("/", authenticateToken, requireSuperAdmin, ctrl.create);
router.patch("/:code", authenticateToken, requireSuperAdmin, ctrl.update);

module.exports = router;
