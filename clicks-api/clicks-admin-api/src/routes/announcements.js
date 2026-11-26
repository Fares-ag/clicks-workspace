const express = require("express");
const router = express.Router();
const authenticateToken = require("../middleware/auth");
const { requireRoles, ALL_STAFF } = require("../middleware/rbac");
const extras = require("../controllers/superExtrasController");

// What head office has told this country's staff, shown at the top of the
// country admin. Writing them is head office's: see routes/super.js.
router.get("/", authenticateToken, requireRoles(ALL_STAFF), extras.current);

module.exports = router;
