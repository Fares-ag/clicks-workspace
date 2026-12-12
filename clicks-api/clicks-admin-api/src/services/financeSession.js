/**
 * Finance sign-ins.
 *
 * The finance website signs in for 8 hours, as it always has. Sanad Finance,
 * the finance team's phone app, asks to stay signed in (`keep_signed_in` on
 * sign-in) and also gets a refresh token. When its 8-hour token runs out it
 * trades the refresh token for a new pair. A phone left unused for 30 days
 * has to sign in again; the app itself is locked by a PIN or fingerprint.
 *
 * Every token carries the person's session version (`sv`). Resetting their
 * password raises it, which ends every sign-in made before, on the website
 * and on phones. Switching the person off ends them too: authenticateFinance
 * and the refresh both read the row.
 */
const jwt = require("jsonwebtoken");
const { FinanceUser } = require("../../../clicks-shared/models");

const ACCESS_TTL = "8h";
const REFRESH_TTL = "30d";
/** Marks a refresh token, so it can never be used as an access token. */
const REFRESH_TYPE = "finance_refresh";

const refreshSecret = () => process.env.JWT_REFRESH_SECRET || process.env.JWT_SECRET;
const versionOf = (user) => Number(user?.sessionVersion) || 0;

function accessTokenFor(user) {
  return jwt.sign(
    { id: String(user._id), role: "finance", email: user.email, sv: versionOf(user) },
    process.env.JWT_SECRET,
    { expiresIn: ACCESS_TTL }
  );
}

function refreshTokenFor(user) {
  return jwt.sign({ id: String(user._id), typ: REFRESH_TYPE, sv: versionOf(user) }, refreshSecret(), {
    expiresIn: REFRESH_TTL,
  });
}

/**
 * A new pair of tokens for a refresh token. Answers `{ accessToken,
 * refreshToken }`, or `{ status, code, message }` when the phone has to sign
 * in again (401) or the account is switched off (403).
 */
async function renew(token) {
  if (!token || typeof token !== "string" || token.length > 4096) {
    return { status: 401, code: "NO_REFRESH_TOKEN", message: "Sign in again" };
  }
  if (!process.env.JWT_SECRET || !refreshSecret()) {
    return { status: 503, code: "AUTH_NOT_CONFIGURED", message: "Auth is not configured" };
  }
  let claims;
  try {
    claims = jwt.verify(token, refreshSecret(), { algorithms: ["HS256"] });
  } catch {
    return { status: 401, code: "REFRESH_INVALID", message: "Sign in again" };
  }
  if (claims.typ !== REFRESH_TYPE || !claims.id || !/^[0-9a-f]{24}$/i.test(String(claims.id))) {
    return { status: 401, code: "REFRESH_INVALID", message: "Sign in again" };
  }
  const user = await FinanceUser.findById(claims.id).select("_id email isActive sessionVersion").lean();
  if (!user) return { status: 401, code: "REFRESH_INVALID", message: "Sign in again" };
  if (user.isActive === false) {
    return { status: 403, code: "ACCOUNT_INACTIVE", message: "This finance account is switched off" };
  }
  if ((Number(claims.sv) || 0) !== versionOf(user)) {
    return { status: 401, code: "SESSION_ENDED", message: "Your password was changed. Sign in again." };
  }
  return { accessToken: accessTokenFor(user), refreshToken: refreshTokenFor(user) };
}

module.exports = { accessTokenFor, refreshTokenFor, renew, versionOf, REFRESH_TYPE, ACCESS_TTL, REFRESH_TTL };
