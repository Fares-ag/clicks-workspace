const express = require("express");
const router = express.Router();
const authController = require("../controllers/authController");
const authenticateToken = require("../middleware/auth");
const { authLimiter } = require("../middleware/rateLimiter");

// POST /api/auth/login
router.post("/login", authLimiter, authController.login);

// POST /api/auth/logout
router.post("/logout", authController.logout);

// POST /api/auth/forgot-password
router.post("/forgot-password", authLimiter, authController.forgotPassword);

// POST /api/auth/reset-password
router.post("/reset-password", authLimiter, authController.resetPassword);

// POST /api/auth/refresh-token
router.post("/refresh-token", authController.refreshToken);

// GET /api/auth/me
router.get("/me", authenticateToken, authController.me);

// Two-step sign-in with an authenticator app, for head office's own accounts.
const { requireRoles } = require("../middleware/rbac");
const superOnly = [authenticateToken, requireRoles(["Super Admin"])];
router.get("/two-step", ...superOnly, authController.twoStepStatus);
router.post("/two-step/start", authLimiter, ...superOnly, authController.twoStepStart);
router.post("/two-step/confirm", authLimiter, ...superOnly, authController.twoStepConfirm);
router.post("/two-step/off", authLimiter, ...superOnly, authController.twoStepOff);

// PUT /api/auth/fcm-token
router.put("/fcm-token", authenticateToken, authController.saveFcmToken);

// DELETE /api/auth/fcm-token
router.delete("/fcm-token", authenticateToken, authController.clearFcmToken);

module.exports = router;
