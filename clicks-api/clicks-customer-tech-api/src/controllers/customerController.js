const bcrypt = require("bcryptjs");
const crypto = require("crypto");
const {
  Customer,
  OTPVerification,
  CustomerSubscription,
} = require("../../../clicks-shared/models");
const { sendSMS } = require("../services/smsService");
const { str, pick } = require("../../../clicks-shared/utils/coerce");
const {
  findAndVerifyOtp,
  generateOtp,
} = require("../../../clicks-shared/utils/otpVerify");
const {
  normalizePhoneE164,
  findCustomerByPhone,
  phoneLookupValues,
  phoneAllowedByPolicy,
} = require("../../../clicks-shared/utils/phone");
const { getPhonePolicy } = require("../../../clicks-shared/services/opsSettings");
const { reserveOtpSend } = require("../../../clicks-shared/utils/otpSendGuard");
const { getLaunchFlags, passwordOnlyPhones } = require("../utils/featureFlags");
const {
  normalizeName,
  validateNames,
} = require("../../../clicks-shared/utils/customerName");
// Read-only guard helpers; the booking rules themselves live in that file.
const {
  findUnpaidJob,
  findLiveJob,
  findActiveSos,
  findActiveServiceRequest,
  upcomingBookingsForCustomer,
} = require("../../../clicks-shared/utils/customerBookingGuard");
const { captureException, captureHandledError } = require("../../../clicks-shared/middleware/sentry");
const { normalizeSearchName } = require("../../../clicks-shared/utils/searchFields");
const { escapeRegex } = require("../../../clicks-shared/utils/escapeRegex");
const {
  isUnclaimedStaffAccount,
  publicEmail,
  placeholderEmail,
  standInName,
} = require("../../../clicks-shared/utils/staffAccount");
const {
  markOnboardingSignedIn,
} = require("../../../clicks-shared/services/customerOnboardingClaim");
const {
  signCustomerToken,
  verifyForRefresh,
  needsRefresh,
  tokenVersionOf,
  claimVersion,
} = require("../utils/customerToken");

// Phone numbers: every write stores E.164 (normalizePhoneE164). Lookups go
// through findCustomerByPhone, which prefers the exact E.164 row and only
// falls back to legacy stored formats for unambiguous Qatar numbers. Legacy
// duplicates are merged by scripts/dedupe-customer-phones.js.

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const OTP_TTL_MS = 10 * 60 * 1000;

function normalizeEmail(raw) {
  return str(raw, { maxLength: 254 }).trim().toLowerCase();
}

/**
 * Email owner regardless of case. Rows written before emails were
 * lower-cased ("Ali@x.com") must still count as taken until
 * scripts/dedupe-customer-emails.js has normalised them (scenario 8).
 */
function findEmailOwner(email, excludeId) {
  const filter = { email: new RegExp(`^${escapeRegex(email)}$`, "i") };
  if (excludeId) filter._id = { $ne: excludeId };
  return Customer.findOne(filter).select("_id").lean();
}

function fail(res, status, code, error, extra = {}) {
  return res.status(status).json({ error, code, ...extra });
}

/** E11000 on a unique field → 409 with a stable code; never leak err.message. */
function duplicateKeyResponse(res, err) {
  const fields = Object.keys(err?.keyPattern || err?.keyValue || {});
  if (fields.includes("email")) {
    return fail(res, 409, "EMAIL_ALREADY_REGISTERED", "This email is already registered");
  }
  return fail(
    res,
    409,
    "PHONE_ALREADY_REGISTERED",
    "This phone number is already registered"
  );
}

function isDuplicateKey(err) {
  return err?.code === 11000 || err?.code === 11001;
}

/** The name as the customer's own app may show it: never the stand-in. */
function publicNames(customer) {
  const pending = Boolean(customer.name_pending);
  return {
    first_name: pending ? "" : customer.first_name,
    last_name: pending ? "" : customer.last_name,
    name_pending: pending,
  };
}

function publicCustomer(customer) {
  return {
    id: customer._id,
    phone_number: customer.phone_number,
    ...publicNames(customer),
    // "" while a staff-made account still has no real email (staffAccount.js).
    email: publicEmail(customer.email),
  };
}

const ARABIC_CODE_LABEL = {
  registration: "رمز التسجيل في سند",
  "password reset": "رمز إعادة تعيين كلمة المرور في سند",
  "sign-in": "رمز الدخول إلى سند",
};

/**
 * The language to write a code's text message in: what the app says it is
 * showing (Accept-Language, sent by app 1.3.0 and later), else the language
 * saved on the account, else English. SMS_ARABIC=false keeps every message
 * in English (if Arabic texts ever arrive unreadable).
 */
function otpLanguage(req, customer) {
  const off = ["0", "false", "no", "off"].includes(String(process.env.SMS_ARABIC || "").toLowerCase());
  if (off) return "en";
  const header = String(req?.headers?.["accept-language"] || "").trim().toLowerCase();
  if (header.startsWith("ar")) return "ar";
  if (header.startsWith("en")) return "en";
  return customer?.app_language === "ar" ? "ar" : "en";
}

function otpMessage(purposeLabel, otp, lang) {
  // The sender name is already "Sanad RSA"; the text said "Clicks".
  const english = `Your Sanad ${purposeLabel} code is: ${otp}. Valid for 10 minutes.`;
  const label = ARABIC_CODE_LABEL[purposeLabel];
  if (lang !== "ar" || !label) return english;
  // The code itself stays in 0-9: it is what the customer types and what the
  // phone's keyboard offers from the message.
  return `${label}: ${otp}. صالح لمدة ١٠ دقائق.`;
}

async function sendOtpSms(phone, purposeLabel, otp, lang = "en") {
  const text = otpMessage(purposeLabel, otp, lang);
  try {
    await sendSMS(phone, text);
  } catch (err) {
    if (lang !== "ar") throw err;
    // The provider refused the Arabic text: the customer still needs a code.
    console.error("Arabic code message refused, sending in English:", err.message);
    await sendSMS(phone, otpMessage(purposeLabel, otp, "en"));
  }
}

function smsFailed(res, err, source) {
  console.error(`${source}: SMS send failed:`, err.message);
  captureException(err, { source });
  return fail(
    res,
    502,
    "SMS_SEND_FAILED",
    "We couldn't send the code right now. Please try again or contact support."
  );
}

/**
 * The market a new customer signs up in: where their pin is, else the market
 * the app says it is showing, else the default one. Only open markets count.
 * It records where they joined and nothing more; what they can book is
 * decided by the pin each time.
 */
async function signUpMarket(req) {
  const registry = require("../../../clicks-shared/services/countryRegistry");
  const { activeCountryAtPoint } = require("../../../clicks-shared/utils/serviceAreas");
  const body = req.body || {};
  const atPin = await activeCountryAtPoint(body.latitude, body.longitude);
  if (atPin) return atPin;
  const asked = registry.normalizeCode(body.country_code);
  if (asked) {
    const open = (await registry.listActiveCountries()).find((c) => c.code === asked);
    if (open) return open;
  }
  return registry.requireCountry(req);
}

const register = async (req, res) => {
  try {
    const phone_number = normalizePhoneE164(str(req.body.phone_number, { maxLength: 24 }));
    const first_name = normalizeName(str(req.body.first_name, { maxLength: 80 }));
    const last_name = normalizeName(str(req.body.last_name, { maxLength: 80 }));
    const email = normalizeEmail(req.body.email);
    const password = str(req.body.password, { maxLength: 200 });
    if (!phone_number || !first_name || !last_name || !email || !password) {
      return fail(res, 400, "REGISTRATION_FIELDS_REQUIRED", "All fields are required");
    }
    const nameError = validateNames({ first_name, last_name });
    if (nameError) {
      return fail(res, 400, nameError, "Names must be 1–50 letters (spaces, ' and - allowed)");
    }
    if (!EMAIL_RE.test(email)) {
      return fail(res, 400, "INVALID_EMAIL", "Enter a valid email address");
    }
    if (password.length < 8) {
      return fail(res, 400, "PASSWORD_TOO_SHORT", "Password must be at least 8 characters long");
    }

    // The app verifies the code via /otp/verify and then sends the SAME code
    // here; the record must be verified and the code must still match.
    const otpResult = await findAndVerifyOtp(OTPVerification, {
      phones: phoneLookupValues(phone_number),
      otp: req.body.otp,
      purpose: "registration",
      requireVerified: true,
    });
    if (!otpResult.ok) {
      return fail(res, otpResult.status, "REGISTRATION_OTP_REQUIRED", otpResult.error);
    }

    const existing = await findCustomerByPhone(Customer, phone_number);
    const clearOtps = () =>
      OTPVerification.deleteMany({
        phone: { $in: phoneLookupValues(phone_number) },
        purpose: "registration",
      });

    // Deleted but not yet anonymised: re-registering with an OTP-verified
    // phone restores the account (scenario 3). After anonymisation the phone
    // is a tombstone, no row matches, and a fresh account is created below.
    if (existing?.deleted_at && !existing.anonymized_at) {
      const unpaid = await findUnpaidJob(existing._id);
      if (unpaid) {
        return fail(
          res,
          409,
          "UNPAID_JOB_HOLD",
          "This number has unpaid jobs and cannot re-register"
        );
      }
      const emailOwner = await findEmailOwner(email, existing._id);
      if (emailOwner) {
        return fail(res, 409, "EMAIL_ALREADY_REGISTERED", "This email is already registered");
      }
      existing.status = "Active";
      existing.deleted_at = null;
      existing.deleted_reason = "";
      existing.phone_number = phone_number;
      existing.first_name = first_name;
      existing.last_name = last_name;
      existing.name_pending = false;
      existing.email = email;
      existing.password = await bcrypt.hash(password, 10);
      existing.token_version = tokenVersionOf(existing) + 1;
      await existing.save();
      await clearOtps();
      return res.status(201).json({
        message: "Account restored",
        code: "ACCOUNT_RESTORED",
        restored: true,
      });
    }
    // Staff made this account for an existing customer and nobody has signed
    // in to it yet. The code proved the phone is theirs, so signing up takes
    // the account over: their name, email and password replace what staff
    // typed, and the cars (and anything else) staff prepared stay on it.
    if (isUnclaimedStaffAccount(existing)) {
      const emailOwner = await findEmailOwner(email, existing._id);
      if (emailOwner) {
        return fail(res, 409, "EMAIL_ALREADY_REGISTERED", "This email is already registered");
      }
      existing.phone_number = phone_number;
      existing.first_name = first_name;
      existing.last_name = last_name;
      existing.name_pending = false;
      existing.email = email;
      existing.password = await bcrypt.hash(password, 10);
      existing.claimed_at = new Date();
      existing.token_version = tokenVersionOf(existing) + 1;
      await existing.save();
      await clearOtps();
      await markOnboardingSignedIn(existing, { via: "sign-up" });
      return res.status(201).json({
        message: "Registration successful",
        restored: false,
        claimed: true,
      });
    }
    if (existing) {
      return fail(res, 409, "PHONE_ALREADY_REGISTERED", "This phone number is already registered");
    }
    const existingEmail = await findEmailOwner(email);
    if (existingEmail) {
      return fail(res, 409, "EMAIL_ALREADY_REGISTERED", "This email is already registered");
    }

    const customer = new Customer({
      // Home market: where they signed up. Never a lock (see models/Customer).
      countryCode: (await signUpMarket(req)).code,
      phone_number,
      first_name,
      last_name,
      email,
      password: await bcrypt.hash(password, 10),
    });
    await customer.save();
    await clearOtps();
    res.status(201).json({ message: "Registration successful", restored: false });
  } catch (err) {
    // Double-tap on "Create account": both requests pass the existence
    // check and the unique index rejects the second (scenario 2).
    if (isDuplicateKey(err)) return duplicateKeyResponse(res, err);
    console.error("register failed:", err.message);
    captureHandledError(err, req);
    fail(res, 500, "REGISTRATION_FAILED", "Registration failed");
  }
};

/** A password nobody knows: the owner signs in with a code, or sets one with "Forgot password". */
function unknownPassword() {
  return bcrypt.hash(crypto.randomBytes(32).toString("base64url"), 10);
}

/**
 * POST /api/customers/register/quick  { phone_number, otp, country_code? }
 *   -> 201 { token, customer, restored?, claimed? }  (signed in, like /login)
 *
 * Sign-up for someone who may be stuck on the road: the number and the code
 * from /otp/send are enough. The name, email and password wait; the office
 * sees a stand-in name until the customer adds theirs (name_pending).
 * The same three cases as `register`: a deleted account comes back, an
 * account staff prepared is taken over, anything else is a new account.
 */
const quickRegister = async (req, res) => {
  try {
    if (!getLaunchFlags().quickSignUp) {
      return fail(res, 403, "QUICK_SIGN_UP_OFF", "Fill in your details to sign up.");
    }
    const phone_number = normalizePhoneE164(str(req.body.phone_number, { maxLength: 24 }));
    if (!phone_number) return fail(res, 400, "PHONE_REQUIRED", "phone_number is required");
    // Before the code is used up, so nobody ends with an account and no way in.
    if (!process.env.JWT_SECRET) {
      return fail(res, 503, "AUTH_NOT_CONFIGURED", "Auth not configured");
    }
    const code = await findAndVerifyOtp(OTPVerification, {
      phones: phoneLookupValues(phone_number),
      otp: req.body.otp,
      purpose: "registration",
    });
    if (!code.ok) {
      return fail(
        res,
        code.status,
        code.status === 429 ? "OTP_TOO_MANY_ATTEMPTS" : "OTP_INVALID",
        code.error
      );
    }

    const existing = await findCustomerByPhone(
      Customer,
      phone_number,
      {},
      "+deleted_at +status +token_version"
    );
    const signedIn = async (customer, extra = {}) => {
      // One use: only now, so a failure above can be tried again.
      await OTPVerification.deleteMany({
        phone: { $in: phoneLookupValues(phone_number) },
        purpose: "registration",
      });
      return res
        .status(201)
        .json({ token: signCustomerToken(customer), customer: publicCustomer(customer), ...extra });
    };

    if (existing?.deleted_at && !existing.anonymized_at) {
      if (await findUnpaidJob(existing._id)) {
        return fail(
          res,
          409,
          "UNPAID_JOB_HOLD",
          "This number has unpaid jobs and cannot re-register"
        );
      }
      existing.status = "Active";
      existing.deleted_at = null;
      existing.deleted_reason = "";
      existing.phone_number = phone_number;
      existing.password = await unknownPassword();
      existing.token_version = tokenVersionOf(existing) + 1;
      await existing.save();
      return signedIn(existing, { restored: true });
    }
    if (isUnclaimedStaffAccount(existing)) {
      existing.claimed_at = new Date();
      await existing.save();
      await markOnboardingSignedIn(existing, { via: "sign-up" });
      return signedIn(existing, { claimed: true });
    }
    if (existing) {
      return fail(res, 409, "PHONE_ALREADY_REGISTERED", "This phone number is already registered");
    }

    const customer = new Customer({
      countryCode: (await signUpMarket(req)).code,
      phone_number,
      ...standInName(phone_number),
      name_pending: true,
      password: await unknownPassword(),
    });
    customer.email = placeholderEmail(customer._id);
    await customer.save();
    return signedIn(customer);
  } catch (err) {
    if (isDuplicateKey(err)) return duplicateKeyResponse(res, err);
    console.error("quickRegister failed:", err.message);
    captureHandledError(err, req);
    fail(res, 500, "REGISTRATION_FAILED", "Registration failed");
  }
};

const login = async (req, res) => {
  try {
    // Coerced: an object here (e.g. {"$ne":null}) would otherwise reach the
    // filter and match an arbitrary customer record.
    const phone_number = str(req.body.phone_number, { maxLength: 24 });
    const password = str(req.body.password, { maxLength: 200 });
    if (!phone_number || !password) {
      return fail(res, 401, "INVALID_CREDENTIALS", "Invalid credentials");
    }
    const customer = await findCustomerByPhone(
      Customer,
      phone_number,
      {},
      "+password +deleted_at +status +token_version"
    );
    if (!customer) {
      return fail(res, 401, "INVALID_CREDENTIALS", "Invalid credentials");
    }
    const valid = await bcrypt.compare(password, customer.password);
    if (!valid) {
      return fail(res, 401, "INVALID_CREDENTIALS", "Invalid credentials");
    }
    if (customer.deleted_at) {
      return fail(
        res,
        403,
        "ACCOUNT_DELETED",
        "This account was deleted. Register again with this number to restore it."
      );
    }
    if (customer.status !== "Active") {
      return fail(res, 403, "ACCOUNT_INACTIVE", "Account is not active");
    }
    if (!process.env.JWT_SECRET) {
      return fail(res, 503, "AUTH_NOT_CONFIGURED", "Auth not configured");
    }
    res.json({ token: signCustomerToken(customer), customer: publicCustomer(customer) });
  } catch (err) {
    console.error("login failed:", err.message);
    captureHandledError(err, req);
    fail(res, 500, "LOGIN_FAILED", "Login failed");
  }
};

/**
 * Sign in with a code sent by text message instead of the password.
 *
 * POST /api/customers/login/otp/send    { phone_number }
 * POST /api/customers/login/otp/verify  { phone_number, otp } -> same answer as /login
 *
 * Owner's decision, 24 Nov 2026: the code is the first way to sign in, the
 * password stays as the fallback (store reviewers, a text that does not
 * arrive, app versions that only know the password).
 *
 * It is as strong as "Forgot password" already was: whoever can read the
 * phone's messages can reach the account either way. The same guards apply:
 * the country list and the per-number caps (reserveOtpSend), five wrong tries
 * per code, ten minutes, and the code is sent to the number ON THE ACCOUNT.
 *
 * An unknown number is told so plainly, as sign-up already tells a known one
 * (owner's decision, 19 Nov 2026): a customer waiting for a text that will
 * never come is worse than what the answer gives away, and sign-up gives the
 * same fact away. Checked before the send is reserved, so nothing counts
 * toward the number's hourly codes. A deleted account is "not found" here:
 * signing up again is how it is restored. An inactive account still gets
 * the code and is refused after it, exactly like a correct password.
 */
function codeSignInEnabled() {
  return getLaunchFlags().codeSignIn;
}

const sendLoginOTP = async (req, res) => {
  try {
    if (!codeSignInEnabled()) {
      return fail(res, 403, "CODE_SIGN_IN_OFF", "Sign in with your password.");
    }
    const phone_number = str(req.body.phone_number, { maxLength: 24 });
    if (!phone_number) {
      return fail(res, 400, "PHONE_REQUIRED", "Phone number is required");
    }
    const customer = await findCustomerByPhone(Customer, phone_number, {}, "+deleted_at");
    if (!customer || customer.deleted_at) {
      return fail(res, 404, "ACCOUNT_NOT_FOUND", "There is no account for this number yet.");
    }
    const target = normalizePhoneE164(customer.phone_number);
    // The store reviewers' account (see passwordOnlyPhones): no text is
    // sent; the app is told to show the password form.
    if (passwordOnlyPhones().includes(target)) {
      return fail(res, 403, "USE_PASSWORD", "Sign in with your password.");
    }
    const reservation = await reserveOtpSend(target, { purpose: "login", ip: req.ip });
    if (!reservation.ok) {
      return fail(res, reservation.status, reservation.code, reservation.error);
    }
    const otp = generateOtp();
    await OTPVerification.deleteMany({
      phone: { $in: phoneLookupValues(target) },
      purpose: "login",
    });
    await OTPVerification.create({
      phone: target,
      otp,
      purpose: "login",
      expiresAt: new Date(Date.now() + OTP_TTL_MS),
    });
    try {
      await sendOtpSms(target, "sign-in", otp, otpLanguage(req, customer));
    } catch (smsErr) {
      return smsFailed(res, smsErr, "sendLoginOTP");
    }
    res.json({ message: "Code sent", phone_number: maskPhone(target) });
  } catch (err) {
    console.error("sendLoginOTP failed:", err.message);
    captureHandledError(err, req);
    fail(res, 500, "OTP_SEND_FAILED", "Failed to send the code");
  }
};

const verifyLoginOTP = async (req, res) => {
  try {
    if (!codeSignInEnabled()) {
      return fail(res, 403, "CODE_SIGN_IN_OFF", "Sign in with your password.");
    }
    const customer = await findCustomerByPhone(
      Customer,
      str(req.body.phone_number, { maxLength: 24 }),
      {},
      "+deleted_at +status +token_version"
    );
    // The same answer as a wrong code: this step must not say more than the
    // send step already did.
    if (!customer || customer.deleted_at) {
      return fail(res, 400, "OTP_INVALID", "Invalid or expired code");
    }
    const target = normalizePhoneE164(customer.phone_number);
    const result = await findAndVerifyOtp(OTPVerification, {
      phones: phoneLookupValues(target),
      otp: req.body.otp,
      purpose: "login",
    });
    if (!result.ok) {
      return fail(
        res,
        result.status,
        result.status === 429 ? "OTP_TOO_MANY_ATTEMPTS" : "OTP_INVALID",
        result.error
      );
    }
    // One use: the code is gone whatever happens next.
    await OTPVerification.deleteMany({
      phone: { $in: phoneLookupValues(target) },
      purpose: "login",
    });
    if (customer.status !== "Active") {
      return fail(res, 403, "ACCOUNT_INACTIVE", "Account is not active");
    }
    if (!process.env.JWT_SECRET) {
      return fail(res, 503, "AUTH_NOT_CONFIGURED", "Auth not configured");
    }
    // An account staff made, reached by its owner for the first time: the
    // code proved the phone, so this is them taking it over. It keeps the
    // name and cars staff entered; the password nobody knows stays until
    // they set one with "Forgot password".
    if (isUnclaimedStaffAccount(customer)) {
      customer.claimed_at = new Date();
      await customer.save();
      await markOnboardingSignedIn(customer, { via: "code-sign-in" });
    }
    res.json({ token: signCustomerToken(customer), customer: publicCustomer(customer) });
  } catch (err) {
    console.error("verifyLoginOTP failed:", err.message);
    captureHandledError(err, req);
    fail(res, 500, "LOGIN_FAILED", "Login failed");
  }
};

/**
 * POST /api/customers/token/refresh  (sliding session, scenario 12)
 *
 * Accepts the current token (Authorization header) even shortly after expiry
 * (CUSTOMER_TOKEN_REFRESH_GRACE_DAYS) and returns a fresh one once fewer than
 * CUSTOMER_TOKEN_REFRESH_WINDOW_DAYS remain. Revocation (`tv`) and account
 * status still apply.
 */
const refreshToken = async (req, res) => {
  try {
    if (!process.env.JWT_SECRET) {
      return fail(res, 503, "AUTH_NOT_CONFIGURED", "Auth not configured");
    }
    const header = String(req.headers.authorization || "");
    const token = header.startsWith("Bearer ") ? header.slice(7) : str(req.body?.token, { maxLength: 4096 });
    if (!token) return fail(res, 401, "TOKEN_MISSING", "No token provided");

    const decoded = verifyForRefresh(token);
    if (!decoded) return fail(res, 401, "TOKEN_INVALID", "Session expired. Please sign in again.");

    const customer = await Customer.findById(decoded.id).select("status deleted_at token_version");
    if (!customer || customer.deleted_at || customer.status !== "Active") {
      return fail(res, 403, "ACCOUNT_INACTIVE", "Account is not active");
    }
    if (claimVersion(decoded) !== tokenVersionOf(customer)) {
      return fail(res, 401, "TOKEN_REVOKED", "Session revoked. Please sign in again.");
    }

    const expired = decoded.exp && decoded.exp * 1000 <= Date.now();
    if (!expired && !needsRefresh(decoded)) {
      return res.json({ token, refreshed: false, expires_at: new Date(decoded.exp * 1000) });
    }
    const fresh = signCustomerToken(customer);
    const { exp } = require("jsonwebtoken").decode(fresh);
    res.json({ token: fresh, refreshed: true, expires_at: new Date(exp * 1000) });
  } catch (err) {
    if (err?.name === "CastError") return fail(res, 401, "TOKEN_INVALID", "Invalid token");
    console.error("refreshToken failed:", err.message);
    captureHandledError(err, req);
    fail(res, 503, "TOKEN_REFRESH_FAILED", "Could not refresh the session");
  }
};

const getProfile = async (req, res) => {
  try {
    const { id } = req.user; // Assume user is set by auth middleware
    const customer = await Customer.findById(id);
    if (!customer) {
      return fail(res, 404, "CUSTOMER_NOT_FOUND", "Customer not found");
    }
    res.json({
      id: customer._id,
      phone_number: customer.phone_number,
      ...publicNames(customer),
      email: publicEmail(customer.email),
      status: customer.status
    });
  } catch (err) {
    console.error("getProfile failed:", err.message);
    captureHandledError(err, req);
    fail(res, 500, "PROFILE_FETCH_FAILED", "Profile fetch failed");
  }
};


const updatePassword = async (req, res) => {
  try {
    const { id } = req.user;
    const oldPassword = str(req.body.oldPassword, { maxLength: 200 });
    const newPassword = str(req.body.newPassword, { maxLength: 200 });
    if (!oldPassword || !newPassword) {
      return fail(res, 400, "PASSWORD_FIELDS_REQUIRED", "Old and new password are required");
    }
    if (newPassword.length < 8) {
      return fail(res, 400, "PASSWORD_TOO_SHORT", "Password must be at least 8 characters long");
    }
    // `password` is select:false on the schema, so without this the compare
    // below ran against undefined and every request 500'd.
    const customer = await Customer.findById(id).select("+password");
    if (!customer) {
      return fail(res, 404, "CUSTOMER_NOT_FOUND", "Customer not found");
    }
    const valid = await bcrypt.compare(oldPassword, customer.password);
    if (!valid) {
      return fail(res, 401, "OLD_PASSWORD_INCORRECT", "Old password incorrect");
    }
    customer.password = await bcrypt.hash(newPassword, 10);
    // Revoke every other session; this device gets a fresh token back.
    customer.token_version = tokenVersionOf(customer) + 1;
    await customer.save();
    res.json({ message: "Password updated", token: signCustomerToken(customer) });
  } catch (err) {
    console.error("updatePassword failed:", err.message);
    captureHandledError(err, req);
    fail(res, 500, "PASSWORD_UPDATE_FAILED", "Password update failed");
  }
};

/** Live work that makes deletion unsafe (scenario 4). Read-only. */
async function deletionBlockers(customerId) {
  const [sos, liveJob, activeBooking, upcoming, unpaid] = await Promise.all([
    findActiveSos(customerId),
    findLiveJob(customerId),
    findActiveServiceRequest(customerId),
    // A booking days away is not "active" for the session, but deleting the
    // account would still orphan it, so it blocks deletion too.
    upcomingBookingsForCustomer(customerId),
    findUnpaidJob(customerId),
  ]);
  const booking = activeBooking || upcoming[0] || null;
  const blockers = [];
  if (sos) {
    blockers.push({
      code: "DELETE_BLOCKED_LIVE_SOS",
      error: "You have an SOS in progress. Cancel it or wait until it is handled.",
      sos_id: String(sos._id),
    });
  }
  if (liveJob) {
    blockers.push({
      code: "DELETE_BLOCKED_LIVE_JOB",
      error: "You have a job in progress. Wait until it is finished.",
      job_id: String(liveJob._id),
    });
  }
  if (booking) {
    blockers.push({
      code: "DELETE_BLOCKED_ACTIVE_BOOKING",
      error: "You have an upcoming or active booking. Cancel it first.",
      service_request_id: String(booking._id),
    });
  }
  if (unpaid) {
    blockers.push({
      code: "UNPAID_JOB_HOLD",
      error: "Settle unpaid jobs before deleting this account",
      job_id: String(unpaid._id),
    });
  }
  return blockers;
}

function activeMemberships(customerId) {
  return CustomerSubscription.find({
    customer_id: customerId,
    status: { $in: ["active", "pending_payment"] },
  })
    .select("_id status planName endDate customer_vehicle_id")
    .lean();
}

/** GET /api/customers/delete-check — what the delete dialog must show. */
const deleteCheck = async (req, res) => {
  try {
    const [blockers, memberships] = await Promise.all([
      deletionBlockers(req.user.id),
      activeMemberships(req.user.id),
    ]);
    res.json({
      can_delete: blockers.length === 0,
      blockers,
      active_membership: memberships.some((m) => m.status === "active"),
      memberships: memberships.map((m) => ({
        id: String(m._id),
        status: m.status,
        plan_name: m.planName || "",
        end_date: m.endDate || null,
      })),
      // Policy (open item 2, 7 Nov 2026): a membership is cancelled with the
      // account and is not refunded automatically.
      membership_policy: "forfeit_no_refund",
    });
  } catch (err) {
    console.error("deleteCheck failed:", err.message);
    captureHandledError(err, req);
    fail(res, 500, "DELETE_CHECK_FAILED", "Could not check the account");
  }
};

const deleteAccount = async (req, res) => {
  try {
    const { id } = req.user;
    const blockers = await deletionBlockers(id);
    if (blockers.length) {
      const [first] = blockers;
      return res.status(409).json({ ...first, blockers });
    }
    const customer = await Customer.findById(id);
    if (!customer) {
      return fail(res, 404, "CUSTOMER_NOT_FOUND", "Customer not found");
    }
    const reason = str(req.body?.reason, { maxLength: 200 }).trim() || "customer_request";
    const otherReason = str(req.body?.other_reason, { maxLength: 500 }).trim();
    const now = new Date();

    customer.status = "Inactive";
    customer.deleted_at = now;
    customer.deleted_reason = reason;
    customer.deletion_request = { reason, other_reason: otherReason, requested_at: now };
    customer.fcm_token = undefined;
    customer.token_version = tokenVersionOf(customer) + 1;
    await customer.save();

    // Saved cards go with the account: nothing of them is kept.
    await require("../../../clicks-shared/services/savedCards")
      .forgetCustomerCards(id)
      .catch((err) => console.warn("[saved-cards] cleanup failed:", err.message));

    // Open item 2: deleting the account deactivates the membership. No
    // automatic refund — finance can refund through the admin refund flow.
    const liveSubs = await CustomerSubscription.find({
      customer_id: id,
      status: { $in: ["active", "pending_payment"] },
    });
    const { cancelProviderRecurring } = require("../../../clicks-shared/services/membershipPayment");
    for (const sub of liveSubs) {
      await cancelProviderRecurring(sub).catch(() => {});
    }
    const cancelled = await CustomerSubscription.updateMany(
      { customer_id: id, status: { $in: ["active", "pending_payment"] } },
      {
        $set: {
          status: "cancelled",
          cancel_reason: "account_deleted",
          cancelled_at: now,
          cancel_at_period_end: false,
          cancelled_by: { type: "customer", id },
        },
        $push: {
          history: { action: "cancel", at: now, note: "account_deleted", by_type: "customer", by_id: id },
        },
      }
    );

    res.json({
      message: "Account deleted",
      memberships_cancelled: cancelled.modifiedCount || 0,
    });
  } catch (err) {
    console.error("deleteAccount failed:", err.message);
    captureHandledError(err, req);
    fail(res, 500, "ACCOUNT_DELETE_FAILED", "Account deletion failed");
  }
};

const updateProfile = async (req, res) => {
  try {
    const { id } = req.user;
    // Was `const update = req.body` — an unfiltered write that let a customer
    // set their own `status`, collide the unique `client_id`, and write an
    // UNHASHED `password` (permanent lockout, since login uses bcrypt.compare).
    const update = pick(req.body, [
      "first_name",
      "last_name",
      "email",
      "profile_picture",
    ]);
    for (const field of ["first_name", "last_name"]) {
      if (update[field] !== undefined) update[field] = normalizeName(str(update[field], { maxLength: 80 }));
    }
    const nameError = validateNames(update, { partial: true });
    if (nameError) {
      return fail(res, 400, nameError, "Names must be 1–50 letters (spaces, ' and - allowed)");
    }
    if (update.email !== undefined) {
      update.email = normalizeEmail(update.email);
      if (!EMAIL_RE.test(update.email)) {
        return fail(res, 400, "INVALID_EMAIL", "Enter a valid email address");
      }
      if (await findEmailOwner(update.email, id)) {
        return fail(res, 409, "EMAIL_ALREADY_REGISTERED", "This email is already registered");
      }
    }
    if (update.profile_picture !== undefined) {
      update.profile_picture = str(update.profile_picture, { maxLength: 2048 });
    }
    const before = await Customer.findById(id).select("first_name last_name name_pending").lean();
    if (!before) {
      return fail(res, 404, "CUSTOMER_NOT_FOUND", "Customer not found");
    }
    if (update.first_name !== undefined || update.last_name !== undefined) {
      if (before.name_pending) {
        // Half a name would leave "Ali 0001": the stand-in goes as a whole.
        if (!update.first_name || !update.last_name) {
          return fail(res, 400, "NAME_INCOMPLETE", "Enter your first and last name");
        }
        update.name_pending = false;
      }
      // findByIdAndUpdate skips the model's save hook, which keeps the name
      // the office searches by.
      update.search_name = normalizeSearchName(
        `${update.first_name ?? before.first_name} ${update.last_name ?? before.last_name}`
      );
    }
    const customer = await Customer.findByIdAndUpdate(id, update, {
      new: true,
      runValidators: true,
    });
    if (!customer) {
      return fail(res, 404, "CUSTOMER_NOT_FOUND", "Customer not found");
    }
    res.json({
      message: "Profile updated",
      customer: { ...customer.toObject(), ...publicNames(customer), email: publicEmail(customer.email) },
    });
  } catch (err) {
    if (isDuplicateKey(err)) return duplicateKeyResponse(res, err);
    if (err?.name === "ValidationError") {
      return fail(res, 400, "PROFILE_INVALID", "Some profile fields are not valid");
    }
    console.error("updateProfile failed:", err.message);
    captureHandledError(err, req);
    fail(res, 500, "PROFILE_UPDATE_FAILED", "Update profile failed");
  }
};

function maskPhone(phone) {
  return String(phone || "").replace(/.(?=.{4})/g, "*");
}

/** Active, non-deleted customer for a reset flow, or null. */
function findResetCustomer(rawPhone, select) {
  return findCustomerByPhone(
    Customer,
    rawPhone,
    { deleted_at: null, status: "Active" },
    select
  );
}

// Forgot Password - Send OTP to the STORED number of the matched account
const forgotPassword = async (req, res) => {
  try {
    const phone_number = str(req.body.phone_number, { maxLength: 24 });

    if (!phone_number) {
      return fail(res, 400, "PHONE_REQUIRED", "Phone number is required");
    }

    // Country allowlist + per-phone cap BEFORE the account lookup, so the
    // response cannot be used to tell registered numbers apart.
    const reservation = await reserveOtpSend(phone_number, {
      purpose: "password_reset",
      ip: req.ip,
    });
    if (!reservation.ok) {
      return fail(res, reservation.status, reservation.code, reservation.error);
    }

    const customer = await findResetCustomer(phone_number);

    // Only send when the account exists — but respond identically either way.
    // The old code returned 404 for unknown numbers, which made the entire
    // customer roster walkable (Qatari mobiles are 8 digits behind +974).
    if (customer) {
      // Scenario 6: the code goes to the number ON THE ACCOUNT, never to the
      // raw input, and the OTP record is keyed by that same number.
      const target = normalizePhoneE164(customer.phone_number);
      if (phoneAllowedByPolicy(target, await getPhonePolicy())) {
        const otp = generateOtp();
        await OTPVerification.deleteMany({
          phone: { $in: phoneLookupValues(target) },
          purpose: "password_reset",
        });
        await OTPVerification.create({
          phone: target,
          otp,
          expiresAt: new Date(Date.now() + OTP_TTL_MS),
          purpose: "password_reset",
        });
        try {
          await sendOtpSms(target, "password reset", otp, otpLanguage(req, customer));
        } catch (smsErr) {
          return smsFailed(res, smsErr, "forgotPassword");
        }
      }
    }

    res.json({
      message: "If an account exists for that number, a code has been sent.",
      phone_number: maskPhone(phone_number),
    });
  } catch (err) {
    console.error("forgotPassword failed:", err.message);
    captureHandledError(err, req);
    fail(res, 500, "OTP_SEND_FAILED", "Failed to send OTP");
  }
};

// Verify OTP for password reset (against the account's stored number)
const verifyResetOTP = async (req, res) => {
  try {
    const customer = await findResetCustomer(str(req.body.phone_number, { maxLength: 24 }));
    if (!customer) {
      return fail(res, 400, "OTP_INVALID", "Invalid or expired code");
    }
    const result = await findAndVerifyOtp(OTPVerification, {
      phone: normalizePhoneE164(customer.phone_number),
      otp: req.body.otp,
      purpose: "password_reset",
    });

    if (!result.ok) {
      return fail(res, result.status, result.status === 429 ? "OTP_TOO_MANY_ATTEMPTS" : "OTP_INVALID", result.error);
    }

    result.record.verified = true;
    await result.record.save();

    res.json({ message: "OTP verified successfully" });
  } catch (err) {
    console.error("verifyResetOTP failed:", err.message);
    captureHandledError(err, req);
    fail(res, 500, "OTP_VERIFY_FAILED", "OTP verification failed");
  }
};

// Reset Password after OTP verification
const resetPassword = async (req, res) => {
  try {
    const phone_number = str(req.body.phone_number, { maxLength: 24 });
    const new_password = str(req.body.new_password, { maxLength: 200 });
    const confirm_password = str(req.body.confirm_password, { maxLength: 200 });

    if (!phone_number || !new_password || !confirm_password) {
      return fail(res, 400, "PASSWORD_FIELDS_REQUIRED", "All fields are required");
    }
    if (new_password !== confirm_password) {
      return fail(res, 400, "PASSWORDS_DO_NOT_MATCH", "Passwords do not match");
    }
    if (new_password.length < 8) {
      return fail(res, 400, "PASSWORD_TOO_SHORT", "Password must be at least 8 characters long");
    }

    const customer = await findResetCustomer(phone_number, "+password +token_version");
    if (!customer) {
      return fail(res, 400, "OTP_INVALID", "Invalid or expired code");
    }
    const target = normalizePhoneE164(customer.phone_number);

    const result = await findAndVerifyOtp(OTPVerification, {
      phone: target,
      otp: req.body.otp,
      purpose: "password_reset",
      requireVerified: true,
    });

    if (!result.ok) {
      return fail(res, result.status, "OTP_INVALID", result.error);
    }

    // A staff-made account that its owner first reaches through "Forgot
    // password": the code proved the phone, so this is them taking it over.
    const takingOver = isUnclaimedStaffAccount(customer);
    if (takingOver) customer.claimed_at = new Date();
    customer.password = await bcrypt.hash(new_password, 10);
    // Scenario 13: a reset after a stolen phone must lock the thief out.
    customer.token_version = tokenVersionOf(customer) + 1;
    await customer.save();
    if (takingOver) await markOnboardingSignedIn(customer, { via: "password-reset" });

    await OTPVerification.deleteMany({
      phone: { $in: phoneLookupValues(target) },
      purpose: "password_reset",
    });

    res.json({
      message: "Password reset successfully. You can now login with your new password.",
    });
  } catch (err) {
    console.error("resetPassword failed:", err.message);
    captureHandledError(err, req);
    fail(res, 500, "PASSWORD_RESET_FAILED", "Password reset failed");
  }
};

// Register OTP (purpose: registration)
const sendRegisterOTP = async (req, res) => {
  try {
    const phone_number = normalizePhoneE164(str(req.body.phone_number, { maxLength: 24 }));
    if (!phone_number) {
      return fail(res, 400, "PHONE_REQUIRED", "phone_number is required");
    }
    const existing = await findCustomerByPhone(Customer, phone_number);
    // A live account is told so, plainly. This used to answer "OTP sent" and
    // send nothing, to keep the roster private; the customer then waited for
    // an SMS that was never coming (owner's decision, 19 Nov 2026). Checked
    // before the send is reserved: nothing is sent, so nothing counts toward
    // the number's hourly codes, and "Forgot password" still works right
    // after. Probing stays capped per IP by otpLimiter on the route.
    // A DELETED account does get a code: that is the restore path. So does
    // an account staff made that its owner has not signed in to yet: signing
    // up is how they take it over (see register).
    if (existing && !existing.deleted_at && !isUnclaimedStaffAccount(existing)) {
      return fail(
        res,
        409,
        "PHONE_ALREADY_REGISTERED",
        "This phone number is already registered"
      );
    }
    const reservation = await reserveOtpSend(phone_number, {
      purpose: "registration",
      ip: req.ip,
    });
    if (!reservation.ok) {
      return fail(res, reservation.status, reservation.code, reservation.error);
    }
    const otp = generateOtp();
    await OTPVerification.deleteMany({
      phone: { $in: phoneLookupValues(phone_number) },
      purpose: "registration",
    });
    await OTPVerification.create({
      phone: phone_number,
      otp,
      purpose: "registration",
      expiresAt: new Date(Date.now() + OTP_TTL_MS),
    });
    try {
      await sendOtpSms(phone_number, "registration", otp, otpLanguage(req, existing));
    } catch (smsErr) {
      return smsFailed(res, smsErr, "sendRegisterOTP");
    }
    res.json({ message: "OTP sent" });
  } catch (err) {
    console.error("sendRegisterOTP failed:", err.message);
    captureHandledError(err, req);
    fail(res, 500, "OTP_SEND_FAILED", "Send OTP failed");
  }
};

const verifyRegisterOTP = async (req, res) => {
  try {
    const result = await findAndVerifyOtp(OTPVerification, {
      phones: phoneLookupValues(normalizePhoneE164(str(req.body.phone_number, { maxLength: 24 }))),
      otp: req.body.otp,
      purpose: "registration",
    });

    if (!result.ok) {
      return fail(res, result.status, result.status === 429 ? "OTP_TOO_MANY_ATTEMPTS" : "OTP_INVALID", result.error);
    }

    result.record.verified = true;
    await result.record.save();

    res.json({ message: "OTP verified successfully" });
  } catch (err) {
    console.error("verifyRegisterOTP failed:", err.message);
    captureHandledError(err, req);
    fail(res, 500, "OTP_VERIFY_FAILED", "OTP verification failed");
  }
};

const saveFcmToken = async (req, res) => {
  try {
    const fcm_token = str(req.body.fcm_token, { maxLength: 4096 });
    if (!fcm_token) {
      return fail(res, 400, "FCM_TOKEN_REQUIRED", "fcm_token is required");
    }
    // A device token belongs to exactly one account. Detach it from anyone
    // else still holding it (previous owner of this handset), otherwise their
    // pushes keep being delivered to whoever signs in here next.
    await Customer.updateMany(
      { _id: { $ne: req.user.id }, fcm_token },
      { $unset: { fcm_token: 1 } }
    );
    // Older app builds send no language: leave what is stored.
    const language = ["en", "ar"].includes(req.body.language) ? req.body.language : null;
    await Customer.findByIdAndUpdate(req.user.id, {
      fcm_token,
      ...(language ? { app_language: language } : {}),
    });
    res.json({ message: "FCM token saved" });
  } catch (err) {
    console.error("saveFcmToken failed:", err.message);
    captureHandledError(err, req);
    fail(res, 500, "FCM_TOKEN_SAVE_FAILED", "Save FCM token failed");
  }
};

const logout = async (_req, res) => {
  // Stateless JWT — the client discards its token. Use /logout-all to revoke.
  res.json({ message: "Logged out" });
};

/** POST /api/customers/logout-all — revoke every session; this device stays in. */
const logoutAll = async (req, res) => {
  try {
    const customer = await Customer.findByIdAndUpdate(
      req.user.id,
      { $inc: { token_version: 1 } },
      { new: true }
    ).select("token_version");
    if (!customer) return fail(res, 404, "CUSTOMER_NOT_FOUND", "Customer not found");
    res.json({ message: "Signed out on all other devices", token: signCustomerToken(customer) });
  } catch (err) {
    console.error("logoutAll failed:", err.message);
    captureHandledError(err, req);
    fail(res, 500, "LOGOUT_ALL_FAILED", "Could not sign out other devices");
  }
};

module.exports = {
  register,
  quickRegister,
  login,
  refreshToken,
  getProfile,
  updatePassword,
  deleteCheck,
  deleteAccount,
  updateProfile,
  forgotPassword,
  verifyResetOTP,
  resetPassword,
  sendRegisterOTP,
  verifyRegisterOTP,
  sendLoginOTP,
  verifyLoginOTP,
  saveFcmToken,
  logout,
  logoutAll,
};
