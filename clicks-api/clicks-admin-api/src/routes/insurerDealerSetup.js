/**
 * A dealership's cover plans and branches on the admin site
 * (controllers/insurerDealerSetupController.js). Mounted in routes/insurers.js
 * at /:id after the full-admin check.
 */
const express = require("express");
const router = express.Router({ mergeParams: true });
const setup = require("../controllers/insurerDealerSetupController");

router.get("/plans", setup.listPlans);
router.post("/plans", setup.createPlan);
router.patch("/plans/:planId", setup.updatePlan);
router.delete("/plans/:planId", setup.deletePlan);

router.get("/branches", setup.listBranches);
router.post("/branches", setup.createBranch);
router.patch("/branches/:branchId", setup.updateBranch);
router.delete("/branches/:branchId", setup.deleteBranch);

module.exports = router;
