/**
 * The Sanad Parts seller centre's API, at /api/seller (controllers/sellerPortalController.js).
 * Every route after sign-in is the signed-in seller's own; the owner login
 * alone adds parts, changes prices and reads statements.
 */
const express = require("express");
const router = express.Router();
const authenticateSeller = require("../middleware/authenticateSeller");
const { requireSellerOwner } = require("../middleware/authenticateSeller");
const { authLimiter } = require("../middleware/rateLimiter");
const seller = require("../controllers/sellerPortalController");

router.post("/auth/login", authLimiter, seller.login);

router.use(authenticateSeller);

router.get("/me", seller.me);
router.post("/auth/password", seller.changePassword);
router.get("/home", seller.home);

router.get("/orders", seller.listOrders);
router.get("/orders/:orderId", seller.getOrder);
router.post("/orders/:orderId/actions", seller.actOnOrder);

router.get("/products", seller.listProducts);
router.post("/products", requireSellerOwner, seller.createProduct);
router.post("/products/check-sheet", requireSellerOwner, seller.checkSheet);
router.get("/products/:productId", seller.getProduct);
router.patch("/products/:productId", seller.updateProduct);
router.post("/products/:productId/status", requireSellerOwner, seller.setProductStatus);
router.get("/cars", seller.listCars);

router.get("/statement", requireSellerOwner, seller.statement);

module.exports = router;
