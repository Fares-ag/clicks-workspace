/**
 * The insurance portal's alerts, under /api/insurer/alerts. Mounted inside
 * routes/insurerPortal.js, after its sign-in check (req.insurerUser, req.insurer).
 */
const express = require("express");
const router = express.Router();
const { requireRight: right } = require("../../../clicks-shared/services/insurerRights");
const c = require("../controllers/insurerAlertsController");

router.get("/settings", c.getSettings);
router.put("/settings", c.saveSettings);
router.get("/account-defaults", right("alerts.account"), c.getDefaults);
router.put("/account-defaults", right("alerts.account"), c.saveDefaults);
router.post("/read", c.read);
router.get("/", c.list);

module.exports = router;
