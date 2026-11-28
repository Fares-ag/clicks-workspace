const express = require("express");
const router = express.Router();
const { authenticate } = require("../middleware/auth");
const ctrl = require("../controllers/paymentCardController");

// The customer's saved cards (SkipCash tokens; no card numbers are held here).
router.get("/", authenticate(["customer"]), ctrl.list);
router.delete("/:id", authenticate(["customer"]), ctrl.remove);

module.exports = router;
