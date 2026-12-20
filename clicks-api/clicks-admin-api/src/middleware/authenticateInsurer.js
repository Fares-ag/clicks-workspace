const jwt = require("jsonwebtoken");
const { Insurer, InsurerUser } = require("../../../clicks-shared/models");
const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");
const { runUnscoped, continueInCountryScope } = require("../../../clicks-shared/utils/countryContext");

/**
 * Sign-in check of the insurance portal (role "insurer").
 * Attaches req.user, req.insurerUser and req.insurer, and puts the request
 * in the insurer's own market.
 *
 * A token stops working when its login is switched off, when the insurer's
 * account is switched off, and when the login's password is reset (the
 * login's tokenVersion moves on).
 */
async function authenticateInsurer(req, res, next) {
  try {
    const authHeader = req.headers["authorization"];
    const token = authHeader && authHeader.split(" ")[1];
    if (!token) return res.status(401).json({ message: "Sign in first", code: "NO_TOKEN" });

    const secret = process.env.JWT_SECRET;
    if (!secret) return res.status(503).json({ message: "Sign-in is not set up" });

    let payload;
    try {
      payload = jwt.verify(token, secret);
    } catch {
      return res.status(401).json({ message: "Your sign-in has ended. Sign in again.", code: "TOKEN_ENDED" });
    }
    if (payload.role !== "insurer" || !payload.id || !payload.insurer_id) {
      return res.status(403).json({ message: "This is for insurers' logins only", code: "NOT_INSURER" });
    }

    const user = await InsurerUser.findById(payload.id);
    if (!user || !user.isActive || String(user.insurer_id) !== String(payload.insurer_id)) {
      return res.status(401).json({ message: "This login is no longer active", code: "LOGIN_OFF" });
    }
    if (Number(payload.tv || 0) !== Number(user.tokenVersion || 0)) {
      return res.status(401).json({ message: "Your sign-in has ended. Sign in again.", code: "TOKEN_ENDED" });
    }
    const insurer = await runUnscoped(() => Insurer.findById(user.insurer_id));
    if (!insurer || !insurer.isActive) {
      return res.status(403).json({ message: "This insurer's account is not active", code: "INSURER_OFF" });
    }

    req.user = payload;
    req.insurerUser = user;
    req.insurer = insurer;
    // An insurer works in one market: everything it reads is that market's.
    req.country = await require("../../../clicks-shared/services/countryRegistry").countryOf(insurer);
    continueInCountryScope(req, next);
  } catch (err) {
    console.error("authenticateInsurer error:", err);
    captureHandledError(err, req);
    return res.status(500).json({ message: "Sign-in check failed" });
  }
}

module.exports = authenticateInsurer;
