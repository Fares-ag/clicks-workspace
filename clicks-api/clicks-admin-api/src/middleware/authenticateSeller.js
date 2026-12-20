/**
 * Sign-in check for the Sanad Parts seller centre (tokens with role "seller").
 *
 * A seller login belongs to one seller, and the seller to one market: every
 * request runs inside that market, and every controller narrows its queries
 * to the seller's own orders and products.
 *
 * Every decision reads the ShopSellerUser and ShopSeller rows loaded here,
 * never the token: a login switched off or a password reset (tokenVersion)
 * ends every open session at once.
 */
const jwt = require("jsonwebtoken");
const { ShopSellerUser, ShopSeller } = require("../../../clicks-shared/models");
const registry = require("../../../clicks-shared/services/countryRegistry");
const { continueInCountryScope } = require("../../../clicks-shared/utils/countryContext");
const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");

async function authenticateSeller(req, res, next) {
  try {
    const header = req.headers["authorization"];
    const token = header && header.split(" ")[1];
    if (!token) return res.status(401).json({ code: "SESSION_ENDED", message: "Sign in again" });

    const secret = process.env.JWT_SECRET;
    if (!secret) return res.status(503).json({ message: "Auth is not configured" });

    let payload;
    try {
      payload = jwt.verify(token, secret, { algorithms: ["HS256"] });
    } catch {
      return res.status(401).json({ code: "SESSION_ENDED", message: "Sign in again" });
    }
    if (payload.role !== "seller" || !payload.id) {
      return res.status(403).json({ code: "NOT_A_SELLER", message: "Seller centre access required" });
    }

    const user = await ShopSellerUser.findById(payload.id);
    if (!user || !user.isActive) {
      return res.status(401).json({ code: "SESSION_ENDED", message: "This login is switched off. Ask Sanad." });
    }
    if ((Number(payload.tv) || 0) !== (Number(user.tokenVersion) || 0)) {
      return res.status(401).json({ code: "SESSION_ENDED", message: "Your password was changed. Sign in again." });
    }
    // Looked up before the market is known, so across every market.
    const seller = await ShopSeller.findById(user.seller_id);
    if (!seller) return res.status(401).json({ code: "SESSION_ENDED", message: "This shop is no longer on Sanad Parts" });

    // Never fall back to another market: its settings and prices would be wrong here.
    const country = await registry.getCountry(registry.countryCodeOf(seller));
    if (!country) return res.status(503).json({ code: "NO_MARKET", message: "This shop's country is not set up on Sanad yet" });

    req.user = payload;
    req.sellerUser = user;
    req.seller = seller;
    req.country = country;
    continueInCountryScope(req, next);
  } catch (err) {
    console.error("authenticateSeller error:", err);
    captureHandledError(err, req);
    return res.status(500).json({ message: "Auth failed" });
  }
}

/** The shop's owner login only: prices, new parts and statements. */
function requireSellerOwner(req, res, next) {
  if (req.sellerUser?.role !== "owner") {
    return res.status(403).json({ code: "OWNER_ONLY", message: "Only the shop's owner login can do this" });
  }
  next();
}

module.exports = authenticateSeller;
module.exports.requireSellerOwner = requireSellerOwner;
