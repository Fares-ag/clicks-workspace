/**
 * Texts for Sanad Parts, the parts shop (19 Dec 2026). The shop runs on the
 * admin API, but every text leaves through this API's sender, so the admin
 * API asks here (x-internal-secret). The words are written here, not sent in
 * the request: this route can only ever send a shop sign-in code.
 */
const express = require("express");
const { authenticateInternal } = require("../middleware/internalAuth");

const router = express.Router();

function codeText(code, lang) {
  const off = ["0", "false", "no", "off"].includes(String(process.env.SMS_ARABIC || "").toLowerCase());
  if (lang === "ar" && !off) {
    // The code stays in 0-9: it is what the customer types, and what the
    // phone's keyboard offers from the message.
    return `رمز الدخول إلى سند لقطع الغيار: ${code}. صالح لمدة ١٠ دقائق. لا تشاركه مع أحد.`;
  }
  return `Your Sanad Parts sign-in code is: ${code}. Valid for 10 minutes. Do not share it.`;
}

router.post("/shop-code-text", authenticateInternal, async (req, res) => {
  const to = String(req.body?.to || "");
  const code = String(req.body?.code || "");
  if (!/^\+\d{8,15}$/.test(to) || !/^\d{6}$/.test(code)) {
    return res.status(400).json({ message: "A phone number and a six-digit code are needed" });
  }
  const send = req.app.get("sendSms") || require("../services/smsService").sendSMS;
  try {
    await send(to, codeText(code, req.body?.lang === "ar" ? "ar" : "en"));
    res.json({ sent: true });
  } catch (err) {
    console.error("Shop code text not sent:", err.message);
    res.status(502).json({ message: "The text could not be sent" });
  }
});

module.exports = router;
module.exports.codeText = codeText;
