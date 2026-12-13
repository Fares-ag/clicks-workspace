/** HR portal logins, managed from the admin portal by full admins (see the controller). */
const express = require("express");
const router = express.Router();
const authenticateToken = require("../middleware/auth");
const { requireFullAdmin } = require("../middleware/rbac");
const hrUsers = require("../controllers/hrUsersAdminController");

router.use(authenticateToken, requireFullAdmin);

router.get("/", hrUsers.listHrUsers);
router.post("/", hrUsers.createHrUser);
router.patch("/:id", hrUsers.updateHrUser);
router.post("/:id/reset-password", hrUsers.resetHrUserPassword);
router.post("/:id/reset-two-step", hrUsers.resetHrUserTwoStep);

module.exports = router;
