/**
 * Soft-launch / production feature flags.
 * Defaults are permissive for local/staging; lock down in production env.
 */
function flag(name, defaultValue = false) {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return defaultValue;
  return ["1", "true", "yes", "on"].includes(String(raw).toLowerCase());
}

function getLaunchFlags() {
  const isProd = process.env.NODE_ENV === "production";
  const { getSkipcashConfig } = require("../../../clicks-shared/utils/skipcash");
  const gateway = getSkipcashConfig();
  const customerMembership = flag("LAUNCH_CUSTOMER_MEMBERSHIP", !isProd);
  return {
    publicSos: flag("LAUNCH_PUBLIC_SOS", !isProd),
    publicSignup: flag("LAUNCH_PUBLIC_SIGNUP", !isProd),
    customerMembership,
    region: process.env.LAUNCH_REGION || "QA",
    // Card payment for JOBS. The app shows "pay by card" on a job from this.
    skipcash: gateway.jobPayments,
    // Card payment for PACKAGES: the gateway is on and packages are sold.
    membershipCard: gateway.enabled && customerMembership,
    // A package bought by card renews by itself: SkipCash charges the card
    // again each period until the customer cancels. The app says so before
    // the customer pays. Off with SKIPCASH_MEMBERSHIP_RECURRING=false.
    membershipAutoRenew: gateway.membershipRecurring && customerMembership,
    // Customers can keep a card on SkipCash's page and pay with it next time.
    savedCards: gateway.savedCards,
    // Sign in with a code by text message. On unless switched off
    // (CUSTOMER_CODE_SIGN_IN=false), e.g. while the text provider is down:
    // the app then asks for the password first again.
    codeSignIn: flag("CUSTOMER_CODE_SIGN_IN", true),
    // Sign up with only a phone number and a code; the name and email can
    // wait. Needs code sign-in: such an account has no password its owner
    // knows. Off with CUSTOMER_QUICK_SIGN_UP=false: the app then asks for
    // the name, email and password again.
    quickSignUp: flag("CUSTOMER_QUICK_SIGN_UP", true) && flag("CUSTOMER_CODE_SIGN_IN", true),
  };
}

/**
 * Accounts that always sign in with their password, never with a code:
 * CUSTOMER_PASSWORD_ONLY_PHONES, full numbers separated by commas.
 *
 * For the account given to Apple's and Google's reviewers. They cannot
 * receive a text message, and that account's number is the company's own
 * support line, so a code would only reach whoever holds that phone. Asked
 * for a code, the server answers "use the password" and the app shows the
 * password form by itself.
 */
function passwordOnlyPhones() {
  return String(process.env.CUSTOMER_PASSWORD_ONLY_PHONES || "")
    .split(",")
    .map((p) => p.replace(/[^+0-9]/g, ""))
    .filter(Boolean);
}

function requirePublicSos(req, res, next) {
  const { publicSos } = getLaunchFlags();
  if (!publicSos) {
    return res.status(503).json({
      error: "SOS is temporarily disabled",
      code: "LAUNCH_PUBLIC_SOS_OFF",
    });
  }
  next();
}

function requirePublicSignup(req, res, next) {
  const { publicSignup } = getLaunchFlags();
  if (!publicSignup) {
    return res.status(503).json({
      error: "Public signup is temporarily disabled",
      code: "LAUNCH_PUBLIC_SIGNUP_OFF",
    });
  }
  next();
}

function requireCustomerMembership(req, res, next) {
  const { customerMembership } = getLaunchFlags();
  if (!customerMembership) {
    return res.status(404).json({
      error: "Membership is not available",
      code: "LAUNCH_CUSTOMER_MEMBERSHIP_OFF",
    });
  }
  next();
}

module.exports = {
  passwordOnlyPhones,
  getLaunchFlags,
  requirePublicSos,
  requirePublicSignup,
  requireCustomerMembership,
  flag,
};
