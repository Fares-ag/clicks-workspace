/**
 * Dealership texts, sent from here because this API sends every text
 * (services/smsService.js). The admin API calls it when a dealership enrols
 * a car with "send welcome text" ticked (controllers/dealerPortalController.js),
 * having already checked that the dealership has the text on and that the
 * server's DEALER_WELCOME_TEXT is "true".
 *
 * The words are made here from the fields sent, so this cannot be used to
 * send any other text.
 */
const express = require("express");
const router = express.Router();
const { authenticateInternal } = require("../middleware/internalAuth");
const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");
const { welcomeTextOf } = require("../../../clicks-shared/services/dealerCover");

/** POST /api/internal/dealer-welcome-text { to, dealerName, coverEnd, appLink } */
router.post("/api/internal/dealer-welcome-text", authenticateInternal, async (req, res) => {
  const to = String(req.body?.to || "").trim();
  const dealerName = String(req.body?.dealerName || "").trim();
  if (to.replace(/\D/g, "").length < 7 || !dealerName) {
    return res.status(400).json({ message: "A phone number and the dealership's name are needed" });
  }
  const message = welcomeTextOf({ dealerName, coverEnd: req.body?.coverEnd, appLink: req.body?.appLink });
  try {
    // Tests replace the sender through app.set("sendSms").
    const send = req.app.get("sendSms") || require("../services/smsService").sendSMS;
    await send(to, message);
    return res.json({ sent: true });
  } catch (err) {
    console.error("[dealer] welcome text failed:", err.message);
    captureHandledError(err, req);
    return res.status(502).json({ message: "The text could not be sent" });
  }
});

module.exports = router;
