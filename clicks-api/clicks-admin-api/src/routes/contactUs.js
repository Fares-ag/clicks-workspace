const express = require("express");
const router = express.Router();
const authenticateToken = require("../middleware/auth");
const { requireSupportTickets } = require("../middleware/rbac");
const { publicContactLimiter } = require("../middleware/rateLimiter");
const controller = require("../controllers/contactUsAdminController");

router.post("/public", publicContactLimiter, controller.createPublicContact);

// Support tickets: the ops roles and the Mobile Support Specialist (see rbac.js).
router.get("/", authenticateToken, requireSupportTickets, controller.listTickets);
// Before "/:id", so "assignees" is not read as a ticket id.
router.get("/assignees", authenticateToken, requireSupportTickets, controller.listAssignees);
router.get("/:id", authenticateToken, requireSupportTickets, controller.getTicket);
router.patch("/:id", authenticateToken, requireSupportTickets, controller.updateTicket);
router.post("/:id/replies", authenticateToken, requireSupportTickets, controller.addReply);
router.post("/:id/notes", authenticateToken, requireSupportTickets, controller.addNote);

module.exports = router;
