/**
 * Sanad Parts, run from the admin portal (see controllers/shopAdminController.js).
 * Every route is for full admins; each market sees only its own shop.
 */
const express = require("express");
const router = express.Router();
const authenticateToken = require("../middleware/auth");
const { requireFullAdmin } = require("../middleware/rbac");
const { guardCountry } = require("../middleware/countryGuard");
const { ShopSeller, ShopProduct, ShopOrder } = require("../../../clicks-shared/models");
const shop = require("../controllers/shopAdminController");

router.param("id", guardCountry(ShopSeller));
router.param("productId", guardCountry(ShopProduct));
router.param("orderId", guardCountry(ShopOrder));

router.use(authenticateToken, requireFullAdmin);

router.get("/overview", shop.getOverview);
router.get("/attention", shop.listAttention);

router.get("/settings", shop.getSettings);
router.put("/settings", shop.updateSettings);
router.post("/settings/preview", shop.previewMargin);

router.get("/sellers", shop.listSellers);
router.post("/sellers", shop.createSeller);
router.get("/sellers/:id", shop.getSeller);
router.patch("/sellers/:id", shop.updateSeller);
router.post("/sellers/:id/users", shop.createUser);
router.patch("/sellers/:id/users/:userId", shop.updateUser);
router.post("/sellers/:id/users/:userId/reset-password", shop.resetUserPassword);

router.get("/products", shop.listProducts);
router.post("/products", shop.createProduct);
router.post("/products/check-sheet", shop.checkSheet);
router.get("/products/:productId", shop.getProduct);
router.patch("/products/:productId", shop.updateProduct);
router.post("/products/:productId/status", shop.setProductStatus);

router.get("/cars", shop.listCars);
router.post("/cars/import", shop.importCars);
router.patch("/cars/models/:modelId/years", shop.updateModelYears);

router.get("/orders", shop.listOrders);
router.post("/orders", shop.createOrder);
router.get("/orders/:orderId", shop.getOrder);
router.post("/orders/:orderId/actions", shop.actOnOrder);

module.exports = router;
