const express = require("express");
const router = express.Router();
const authenticateToken = require("../middleware/auth");
const { requireSupportTickets } = require("../middleware/rbac");
const { publicContactLimiter } = require("../middleware/rateLimiter");
const controller = require("../controllers/contactUsAdminController");

router.post("/public", publicContactLimiter, controller.createPublicContact);

// Support tickets: the ops roles and the Mobile Support Specialist (see rbac.js).
router.get("/", authenticateToken, requireSupportTickets, controller.listTickets);
router.get("/:id", authenticateToken, requireSupportTickets, controller.getTicket);
router.patch("/:id", authenticateToken, requireSupportTickets, controller.updateTicket);
router.post("/:id/replies", authenticateToken, requireSupportTickets, controller.addReply);

module.exports = router;
