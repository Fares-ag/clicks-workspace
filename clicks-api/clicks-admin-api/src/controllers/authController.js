const Admin = require("../models/Admin");
const PasswordReset = require("../models/PasswordReset");
const { hashPassword, comparePassword, generateAccessToken, generateRefreshToken } = require("../utils/authUtils");
const { countryCodeOf } = require("../../../clicks-shared/services/countryRegistry");
const { countriesPayload } = require("../../../clicks-shared/services/staffAccess");
const { recordAudit } = require("../utils/auditLog");

/** Sign-ins go in the staff activity log (Dispatcher Logs). Never holds up a sign-in. */
function auditSignIn(req, admin, action, detail) {
  recordAudit({
    req,
    adminId: admin._id,
    adminRole: admin.role,
    action,
    entityType: "admin",
    entityId: admin._id,
    countryCode: countryCodeOf(admin),
    changes: detail ? { detail } : null,
  }).catch(() => {});
}
const { sendPasswordResetEmail, sendPasswordResetConfirmationEmail } = require("../utils/emailService");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const { str, normaliseEmail } = require("../../../clicks-shared/utils/coerce");
const { escapeRegex } = require("../../../clicks-shared/utils/escapeRegex");
const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");
const twoStep = require("../utils/twoStep");

/**
 * A password someone is asked to choose. Returns what is wrong with it in
 * plain words, or null when it will do.
 */
function passwordProblem(candidate, admin) {
  const text = String(candidate || "");
  if (text.length < 10) return "Use at least 10 characters";
  if (text.length > 200) return "That password is too long";
  if (!/[A-Za-z]/.test(text) || !/\d/.test(text)) return "Use letters and at least one number";
  const lower = text.toLowerCase();
  if (/admin123|password|12345678|qwerty/.test(lower)) return "That password is too easy to guess";
  if (admin?.email && lower.includes(String(admin.email).toLowerCase().split("@")[0])) {
    return "Do not use your email address in the password";
  }
  if (admin?.password && comparePassword(text, admin.password)) return "Choose a password you have not used here before";
  return null;
}

const RESET_MAX_ATTEMPTS = Number(process.env.RESET_MAX_ATTEMPTS || 5);

/**
 * Look an admin up by email, case-insensitively.
 *
 * createAdmin stores the address lower-cased while the login form posts it
 * exactly as typed, so an exact match locked out every admin whose address was
 * issued with a capital letter. Matching on an anchored /^…$/i keeps rows that
 * predate the lower-casing reachable too, so no data migration is required.
 * Callers must use the returned `admin.email` as the canonical address for
 * anything they write (password reset rows, emails).
 */
async function findAdminByEmail(email, { withPassword = false } = {}) {
  if (!email) return null;
  const exact = new RegExp(`^${escapeRegex(email)}$`, "i");
  const query = Admin.findOne({ email: exact });
  if (withPassword) query.select("+password +twoStep.secret +twoStep.lastCounter");
  return query;
}

// Login
async function login(req, res) {
  // Express 4 does not forward async rejections to the error middleware, and
  // Node's default unhandledRejection mode is `throw` — an unwrapped await here
  // kills the container on any transient Mongo blip. Same shape as refreshToken.
  try {
    // Coerced: {"email":{"$ne":null}} would otherwise match an arbitrary admin.
    // Matched case-insensitively: createAdmin lower-cases on insert while the
    // login form posts the address exactly as typed, so an exact match locked
    // out every admin whose address was issued with a capital letter. Rows that
    // predate the lower-casing stay reachable, so no migration is needed.
    const email = str(req.body.email, { maxLength: 254 });
    const password = str(req.body.password, { maxLength: 200 });
    const admin = await findAdminByEmail(email, { withPassword: true });
    if (!admin) return res.status(401).json({ message: "Invalid credentials" });

    // Check if admin account is active
    if (!admin.isActive) {
      auditSignIn(req, admin, "admin.login_failed", "account deactivated");
      return res.status(403).json({ message: "Account is deactivated. Please contact an administrator." });
    }

    const valid = comparePassword(password, admin.password);
    if (!valid) {
      auditSignIn(req, admin, "admin.login_failed", "wrong password");
      return res.status(401).json({ message: "Invalid credentials" });
    }

    // Two more steps, each only for the people it is switched on for. Until
    // a step is passed the answer carries no tokens, only which step is next.
    // Everyone else signs in exactly as before.
    // A code is used up when the sign-in completes, not when it is checked:
    // someone asked for a new password sends the same code again with it.
    let usedCounter = null;
    if (admin.twoStep?.enabledAt && admin.twoStep.secret) {
      const code = str(req.body.code, { maxLength: 12 });
      if (!code) return res.json({ step: "two_step" });
      usedCounter = twoStep.matchingCounter(twoStep.open(admin.twoStep.secret), code, {
        after: admin.twoStep.lastCounter ?? null,
      });
      if (usedCounter === null) {
        auditSignIn(req, admin, "admin.login_failed", "wrong two-step code");
        return res.status(401).json({ message: "That code is not right. Use the newest code in your app.", step: "two_step" });
      }
    }
    if (admin.mustChangePassword) {
      const chosen = str(req.body.newPassword, { maxLength: 300 });
      if (!chosen) return res.json({ step: "new_password" });
      const problem = passwordProblem(chosen, admin);
      if (problem) return res.status(400).json({ message: problem, step: "new_password" });
      await Admin.updateOne(
        { _id: admin._id },
        { $set: { password: hashPassword(chosen), mustChangePassword: false } }
      );
    }
    if (usedCounter !== null) {
      await Admin.updateOne({ _id: admin._id }, { $set: { "twoStep.lastCounter": usedCounter } }, { timestamps: false });
    }

    const authTokenVersion = Number(admin.authTokenVersion) || 0;
    const payload = {
      id: admin._id,
      role: admin.role,
      email: admin.email,
      authTokenVersion,
      // The market this admin works in. Read again from the database on every
      // request; the claim is for clients that want to show it.
      countryCode: countryCodeOf(admin),
    };
    const accessToken = generateAccessToken(payload);
    const refreshToken = generateRefreshToken(payload);

    // The countries this login works in, home first, with its role in each
    // ([] for a Super Admin, who works from head office).
    const countries = await countriesPayload("admin", admin);

    // For head office's access list. Never holds up or fails a sign-in.
    Admin.updateOne({ _id: admin._id }, { $set: { lastLoginAt: new Date() } }, { timestamps: false }).catch(() => {});
    auditSignIn(req, admin, "admin.login");

    res.json({
      accessToken,
      refreshToken,
      user: {
        id: admin._id,
        firstName: admin.firstName,
        lastName: admin.lastName,
        role: admin.role,
        email: admin.email,
        phone: admin.phone,
        profilePicture: admin.profilePicture
      },
      countries,
    });
  } catch (err) {
    console.error("login failed:", err.message);
    captureHandledError(err, req);
    return res.status(503).json({ message: "Auth temporarily unavailable" });
  }
}

// ---------------------------------------------------------------------------
// Two-step sign-in: each person turns it on for themselves.
// ---------------------------------------------------------------------------

const withKeys = (id) => Admin.findById(id).select("+twoStep.secret +twoStep.pending +twoStep.lastCounter");

// GET /api/auth/two-step
async function twoStepStatus(req, res) {
  try {
    const admin = await Admin.findById(req.user.id).select("twoStep.enabledAt").lean();
    if (!admin) return res.status(401).json({ message: "Account no longer exists" });
    res.json({ enabled: Boolean(admin.twoStep?.enabledAt), enabled_at: admin.twoStep?.enabledAt || null });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to load two-step sign-in" });
  }
}

// POST /api/auth/two-step/start  -> the key to scan; not in force until confirmed
async function twoStepStart(req, res) {
  try {
    const admin = await withKeys(req.user.id);
    if (!admin) return res.status(401).json({ message: "Account no longer exists" });
    if (admin.twoStep?.enabledAt) return res.status(409).json({ message: "Two-step sign-in is already on" });
    const key = twoStep.newKey();
    await Admin.updateOne({ _id: admin._id }, { $set: { "twoStep.pending": twoStep.seal(key) } }, { timestamps: false });
    res.json({ key, link: twoStep.setupLink(key, admin.email) });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Two-step sign-in could not be started" });
  }
}

// POST /api/auth/two-step/confirm { code }  -> on
async function twoStepConfirm(req, res) {
  try {
    const admin = await withKeys(req.user.id);
    if (!admin) return res.status(401).json({ message: "Account no longer exists" });
    const key = twoStep.open(admin.twoStep?.pending);
    if (!key) return res.status(400).json({ message: "Start again: there is no key waiting to be confirmed" });
    const counter = twoStep.matchingCounter(key, str(req.body.code, { maxLength: 12 }));
    if (counter === null) return res.status(400).json({ message: "That code is not right. Use the newest code in your app." });
    await Admin.updateOne(
      { _id: admin._id },
      {
        $set: {
          "twoStep.secret": twoStep.seal(key),
          "twoStep.pending": null,
          "twoStep.enabledAt": new Date(),
          "twoStep.lastCounter": counter,
        },
      },
      { timestamps: false }
    );
    res.json({ enabled: true });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Two-step sign-in could not be turned on" });
  }
}

// POST /api/auth/two-step/off { code }  -> off; needs a code, so only the owner can
async function twoStepOff(req, res) {
  try {
    const admin = await withKeys(req.user.id);
    if (!admin) return res.status(401).json({ message: "Account no longer exists" });
    if (!admin.twoStep?.enabledAt) return res.json({ enabled: false });
    const counter = twoStep.matchingCounter(twoStep.open(admin.twoStep.secret), str(req.body.code, { maxLength: 12 }), {
      after: admin.twoStep.lastCounter ?? null,
    });
    if (counter === null) return res.status(400).json({ message: "That code is not right. Use the newest code in your app." });
    await Admin.updateOne(
      { _id: admin._id },
      { $set: { "twoStep.secret": null, "twoStep.pending": null, "twoStep.enabledAt": null, "twoStep.lastCounter": null } },
      { timestamps: false }
    );
    res.json({ enabled: false });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Two-step sign-in could not be turned off" });
  }
}

// Logout (invalidate refresh token on client side)
function logout(req, res) {
  res.json({ message: "Logged out" });
}

// Forgot Password - Send OTP/Token via email
async function forgotPassword(req, res) {
  try {
    const email = str(req.body.email, { maxLength: 254 });

    if (!email) {
      return res.status(400).json({ message: "Email is required" });
    }

    const admin = await findAdminByEmail(email);

    // Only send when the account exists — but respond identically either way.
    // The old code returned 404 for unknown emails, which let an attacker
    // confirm which admin addresses are real before attacking them.
    if (admin) {
      // Key the reset record off the stored address, not the typed one, so the
      // lookup in resetPassword finds it whatever case the admin types.
      const canonicalEmail = admin.email;
      // 100000..999999 inclusive-exclusive upper bound; the original excluded
      // 999999. Kept as-is to avoid changing code length expectations.
      const resetToken = crypto.randomInt(100000, 999999).toString();
      const expiresAt = new Date(Date.now() + 15 * 60 * 1000);

      await PasswordReset.deleteMany({ email: canonicalEmail });
      await PasswordReset.create({
        email: canonicalEmail,
        token: resetToken,
        expiresAt,
        used: false,
      });

      await sendPasswordResetEmail(
        canonicalEmail,
        `${admin.firstName} ${admin.lastName}`,
        resetToken
      );
    }

    res.json({
      message: "If an account exists for that address, a reset code has been sent.",
    });
  } catch (error) {
    console.error("Forgot password error:", error);
    captureHandledError(error, req);
    res.status(500).json({ 
      message: "Failed to send password reset email", 
      error: error.message 
    });
  }
}

// Reset Password - Verify OTP and update password
async function resetPassword(req, res) {
  try {
    const email = str(req.body.email, { maxLength: 254 });
    const token = str(req.body.token, { maxLength: 6 });
    const newPassword = str(req.body.newPassword, { maxLength: 200 });

    if (!email || !token || !newPassword) {
      return res.status(400).json({
        message: "Email, token, and new password are required"
      });
    }
    if (!/^\d{6}$/.test(token)) {
      return res.status(400).json({ message: "Invalid or expired reset token" });
    }

    // Resolve the account first (case-insensitively) because forgotPassword
    // stores the reset record under the address exactly as it is stored on the
    // admin, which is not necessarily the case the admin types here.
    const admin = await findAdminByEmail(email);
    const lookupEmail = admin ? admin.email : email;

    // Look the record up by email + used only. The supplied token NEVER enters
    // the filter — that is what allowed `{"token":{"$gt":""}}` to reset any
    // admin's password without ever reading the emailed code.
    const resetRecord = await PasswordReset.findOne({
      email: lookupEmail,
      used: false
    }).sort({ createdAt: -1 });

    if (!resetRecord) {
      return res.status(400).json({
        message: "Invalid or expired reset token"
      });
    }

    if ((resetRecord.attempts || 0) >= RESET_MAX_ATTEMPTS) {
      await PasswordReset.deleteOne({ _id: resetRecord._id });
      return res.status(429).json({
        message: "Too many incorrect attempts. Please request a new code."
      });
    }

    // Constant-time comparison so latency does not leak matching digits.
    const storedBuf = Buffer.from(String(resetRecord.token || ""));
    const suppliedBuf = Buffer.from(token);
    const tokenMatches =
      storedBuf.length === suppliedBuf.length &&
      crypto.timingSafeEqual(storedBuf, suppliedBuf);

    if (!tokenMatches) {
      await PasswordReset.updateOne(
        { _id: resetRecord._id },
        { $inc: { attempts: 1 } }
      );
      return res.status(400).json({
        message: "Invalid or expired reset token"
      });
    }
    
    // Check if token has expired
    if (new Date() > resetRecord.expiresAt) {
      await PasswordReset.deleteOne({ _id: resetRecord._id });
      return res.status(400).json({ 
        message: "Reset token has expired. Please request a new one." 
      });
    }
    
    // Admin resolved above, alongside the reset record
    if (!admin) {
      return res.status(404).json({ message: "Admin not found" });
    }
    
    // Hash the new password and update
    const hashedPassword = hashPassword(newPassword);
    admin.password = hashedPassword;
    await admin.save();
    
    // Mark token as used
    resetRecord.used = true;
    await resetRecord.save();
    
    // Send confirmation email
    try {
      await sendPasswordResetConfirmationEmail(lookupEmail, `${admin.firstName} ${admin.lastName}`);
    } catch (emailError) {
      console.error("Failed to send confirmation email:", emailError);
      // Don't fail the request if confirmation email fails
    }
    
    res.json({ 
      message: "Password reset successful. You can now login with your new password." 
    });
  } catch (error) {
    console.error("Reset password error:", error);
    captureHandledError(error, req);
    res.status(500).json({ 
      message: "Failed to reset password", 
      error: error.message 
    });
  }
}

// Refresh Token
async function refreshToken(req, res) {
  const rt = req.body && req.body.refreshToken;
  if (!rt || typeof rt !== "string") {
    return res.status(401).json({ message: "No refresh token" });
  }

  const secret = process.env.JWT_REFRESH_SECRET || process.env.JWT_SECRET;
  if (!secret) {
    return res.status(503).json({ message: "Auth is not configured" });
  }

  let decoded;
  try {
    decoded = jwt.verify(rt, secret, { algorithms: ["HS256"] });
  } catch (err) {
    // 401, not 403 — the admin console's interceptor treats 403 as
    // "permission denied" and 401 as "re-authenticate".
    return res.status(401).json({ message: "Invalid refresh token" });
  }

  try {
    // Role and status come from the DATABASE, never from the token being
    // refreshed. Previously this copied `user.role` straight off the old
    // token, so a demoted or deactivated admin kept minting valid access
    // tokens carrying their former role for the full 7-day refresh window.
    const admin = await Admin.findById(decoded.id).select(
      "_id role isActive email authTokenVersion countryCode"
    );
    if (!admin) {
      return res.status(401).json({ message: "Account no longer exists" });
    }
    if (admin.isActive === false) {
      return res.status(403).json({ message: "Account is deactivated" });
    }

    const tokenVer = Number(decoded.authTokenVersion) || 0;
    const currentVer = Number(admin.authTokenVersion) || 0;
    if (tokenVer !== currentVer) {
      return res.status(401).json({ message: "Session expired" });
    }

    const accessToken = generateAccessToken({
      id: String(admin._id),
      role: admin.role,
      email: admin.email,
      authTokenVersion: currentVer,
      countryCode: countryCodeOf(admin),
    });
    return res.json({ accessToken });
  } catch (err) {
    console.error("refreshToken failed:", err.message);
    captureHandledError(err, req);
    return res.status(503).json({ message: "Auth temporarily unavailable" });
  }
}


// GET /api/auth/me — current admin profile (mobile session validation)
async function me(req, res) {
  try {
    const admin = await Admin.findById(req.user.id).select(
      "-password"
    );
    if (!admin) {
      return res.status(401).json({ message: "Account no longer exists" });
    }
    if (admin.isActive === false) {
      return res.status(403).json({ message: "Account is deactivated" });
    }
    res.json({
      user: {
        id: admin._id,
        firstName: admin.firstName,
        lastName: admin.lastName,
        role: admin.role,
        email: admin.email,
        phone: admin.phone,
        profilePicture: admin.profilePicture,
      },
      // Home first, with the role in each; [] for a Super Admin.
      countries: await countriesPayload("admin", admin),
    });
  } catch (err) {
    console.error("me failed:", err.message);
    captureHandledError(err, req);
    return res.status(503).json({ message: "Auth temporarily unavailable" });
  }
}

async function saveFcmToken(req, res) {
  try {
    const { fcm_token } = req.body || {};
    if (!fcm_token || typeof fcm_token !== "string") {
      return res.status(400).json({ message: "fcm_token is required" });
    }
    await Admin.findByIdAndUpdate(req.user.id, {
      fcm_token: fcm_token.trim(),
    });
    res.json({ message: "FCM token saved" });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to save FCM token", error: err.message });
  }
}

async function clearFcmToken(req, res) {
  try {
    await Admin.findByIdAndUpdate(req.user.id, { fcm_token: null });
    res.json({ message: "FCM token cleared" });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to clear FCM token", error: err.message });
  }
}

module.exports = {
  login,
  logout,
  forgotPassword,
  resetPassword,
  refreshToken,
  me,
  saveFcmToken,
  clearFcmToken,
  twoStepStatus,
  twoStepStart,
  twoStepConfirm,
  twoStepOff,
  passwordProblem,
};
