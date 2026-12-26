/**
 * Private links to the insurance portal's demo (controllers/insurerDemoLinkController.js).
 * Mounted inside routes/insurers.js after its sign-in and full-admin guard.
 */
const express = require("express");
const router = express.Router();
const demo = require("../controllers/insurerDemoLinkController");

router.get("/", demo.listLinks);
router.post("/", demo.createLink);
router.post("/:linkId/revoke", demo.revokeLink);

module.exports = router;
