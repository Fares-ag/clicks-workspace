/**
 * What the customer's watch reads (Wear OS and Apple Watch). The contract is
 * in docs/specs/watch-sos/API.md.
 *
 * A watch creates its request with POST /api/sos and withdraws it with
 * POST /api/sos/:id/cancel (routes/sosRoutes.js); this file only adds the
 * small status answer both watch apps draw their screens from.
 */
const express = require("express");
const router = express.Router();
const { authenticate } = require("../middleware/auth");
const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");
const { buildWatchState } = require("../../../clicks-shared/services/watchState");

router.get("/state", authenticate(["customer"]), async (req, res) => {
  try {
    res.set("Cache-Control", "no-store");
    res.json(await buildWatchState({ customerId: req.user.id }));
  } catch (error) {
    captureHandledError(error, req);
    res.status(500).json({ message: "Could not read the request", code: "WATCH_STATE_FAILED" });
  }
});

module.exports = router;
