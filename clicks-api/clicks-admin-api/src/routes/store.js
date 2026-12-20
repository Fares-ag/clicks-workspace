/**
 * The Sanad Parts store's API, at /api/store (controllers/storeController.js):
 * what the public customer website reads, and the orders it places. Browsing
 * is open; ordering and reading one's orders need a sign-in by text code.
 */
const express = require("express");
const router = express.Router();
const { storeCodeLimiter, storeBrowseLimiter } = require("../middleware/rateLimiter");
const store = require("../controllers/storeController");

router.use(store.storeMarket);

// Pictures first: a page of parts asks for many, and the browser keeps them.
router.get("/products/:id/photos/:n", store.productPhoto);

router.use(storeBrowseLimiter);
router.get("/meta", store.meta);
router.get("/cars", store.cars);
router.get("/products", store.listProducts);
router.get("/products/:id", store.getProduct);

router.post("/auth/code", storeCodeLimiter, store.sendCode);
router.post("/auth/verify", storeCodeLimiter, store.verifyCode);

router.use(store.authenticateShopper);
router.post("/orders", store.placeOrders);
router.get("/orders", store.myOrders);
router.get("/orders/:number", store.myOrder);
router.post("/orders/:number/cancel", store.cancelOrder);

module.exports = router;
