import React, { useState } from "react";
import { flushSync } from "react-dom";
import { useDispatch } from "react-redux";
import { useLoginMutation } from "../store/authApi";
import { setCredentials } from "../store/authSlice";
import { leaveMarket } from "../store/marketSlice";
import { detectShell, SUPER_ADMIN_ROLE } from "../utils/shell";
import { useLocation, useNavigate } from "react-router-dom";
import { prefetchCriticalAdminData } from "../utils/prefetchAdmin";
import { canAccessPath, homePathForRole } from "../utils/adminRoles";
import { getEffectiveRole, toStaffCountries } from "../utils/authRole";
import "./Login.css";

const WRONG_PASSWORD = "Invalid email or password. Please try again.";

/**
 * What to tell the person when sign-in fails, from what the server answered.
 *   kind "credentials"  wrong email or password: the boxes turn red;
 *   kind "account"      the account cannot sign in (deactivated): start over;
 *   kind "retry"        nothing wrong with what they typed: try again later.
 */
function describeSignInError(err) {
  const status = typeof err?.status === "number" ? err.status : err?.originalStatus;
  const serverSays = err?.data?.message;
  if (err?.status === "FETCH_ERROR" || err?.status === "TIMEOUT_ERROR") {
    return { kind: "retry", text: "No connection to the server. Check the internet and try again." };
  }
  if (status === 401) return { kind: "credentials", text: WRONG_PASSWORD };
  if (status === 403) {
    return {
      kind: "account",
      text: serverSays || "This account cannot sign in. Please contact an administrator."
    };
  }
  if (status === 429) {
    return {
      kind: "retry",
      text: serverSays || "Too many sign-in attempts. Please wait 15 minutes and try again."
    };
  }
  if (typeof status === "number" && status >= 500) {
    return {
      kind: "retry",
      text: "The server is not answering right now (it may be restarting). Please try again in a minute."
    };
  }
  return { kind: "retry", text: serverSays || "Sign-in did not work. Please try again." };
}

/**
 * Where to go once signed in: back to the page the sign-in interrupted, if
 * this role may open it, otherwise the role's own home page.
 */
function pathAfterSignIn(from, role, enter) {
  if (from?.pathname && from.pathname !== "/login" && canAccessPath(role, from.pathname)) {
    return `${from.pathname}${from.search || ""}${from.hash || ""}`;
  }
  const home = homePathForRole(role);
  // A country chosen at head office (?enter=EG) is carried through sign-in.
  return enter ? `${home}?enter=${encodeURIComponent(enter)}` : home;
}

/**
 * Sign in. For almost everyone it is email and password, as it always was.
 * Two more steps exist, each only for the people it is switched on for, and
 * the server says when one is due:
 *   "two_step"      a six-digit code from the person's authenticator app;
 *   "new_password"  head office asked for a new password, chosen here.
 */
function Login() {
  const headOffice = detectShell() === "super";
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const location = useLocation();
  const [login, { isLoading }] = useLoginMutation();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [touched, setTouched] = useState({ email: false, password: false });
  const [error, setError] = useState("");
  // "credentials" marks the boxes red; anything else is shown once, below them.
  const [errorKind, setErrorKind] = useState("credentials");
  const [showForgot, setShowForgot] = useState(false);
  const [step, setStep] = useState("password");
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [again, setAgain] = useState("");
  const [stepError, setStepError] = useState("");

  const handleEmailChange = (e) => {
    setEmail(e.target.value);
    setError("");
  };

  const handlePasswordChange = (e) => {
    setPassword(e.target.value);
    setError("");
  };

  const handleBlur = (field) => {
    setTouched((prev) => ({ ...prev, [field]: true }));
  };

  const startOver = () => {
    setStep("password");
    setCode("");
    setNewPassword("");
    setAgain("");
    setStepError("");
    setPassword("");
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setTouched({ email: true, password: true });
    setError("");
    setStepError("");
    if (!email || !password) {
      setErrorKind("credentials");
      setError("Enter your email and password.");
      return;
    }
    const body = { email, password };
    if (code.trim()) body.code = code.trim();
    if (step === "two_step" && !code.trim()) {
      setStepError("Enter the six-digit code from your app.");
      return;
    }
    if (step === "new_password") {
      if (newPassword !== again) {
        setStepError("The two passwords are not the same.");
        return;
      }
      if (!newPassword) {
        setStepError("Choose a new password.");
        return;
      }
      body.newPassword = newPassword;
    }
    try {
      const res = await login(body).unwrap();
      // Not signed in yet: the server names the step that is due.
      if (res.step && !res.accessToken) {
        setStep(res.step);
        return;
      }
      const user = {
        ...res.user,
        role: res.user?.role?.trim?.() ?? res.user?.role,
        // The countries this login works in, with its role in each (empty
        // for a Super Admin). Kept with the sign-in; see utils/authRole.js.
        countries: toStaffCountries(res.countries ?? res.user?.countries),
      };
      // A country picked in this tab by whoever signed in before does not
      // carry over: someone with several countries chooses again. A Super
      // Admin's country comes from head office (?enter=EG).
      if (user.role !== SUPER_ADMIN_ROLE) dispatch(leaveMarket());
      // Head office opens on the comparison; a country admin goes back to the
      // page the sign-in interrupted, or to their own home page.
      const enter = new URLSearchParams(window.location.search).get("enter");
      const target =
        detectShell() === "super"
          ? "/"
          : pathAfterSignIn(location.state?.from, getEffectiveRole(user, res.accessToken), enter);
      // Both in one render: otherwise the sign-in route sees the new token
      // first and sends everyone to /dashboard before this navigate lands.
      flushSync(() => {
        dispatch(setCredentials({ ...res, user }));
        navigate(target, { replace: true });
      });
      prefetchCriticalAdminData(dispatch);
    } catch (err) {
      const due = err?.data?.step;
      if (due && step !== "password") {
        setStep(due);
        setStepError(err?.data?.message || "That did not work. Try again.");
        if (due === "two_step") setCode("");
        return;
      }
      const problem = describeSignInError(err);
      if (problem.kind === "retry" && step !== "password") {
        // Nothing wrong with the code or password: stay on this step.
        setStepError(problem.text);
        return;
      }
      if (step !== "password") {
        // The password itself was refused part-way: begin again.
        startOver();
      }
      setErrorKind(problem.kind);
      setError(problem.text);
    }
  };

  const showError = error && (touched.email || touched.password);
  const showFieldError = showError && errorKind === "credentials";
  const firstStep = step === "password";

  return (
    <div className="login-root">
      <div className="login-left">
        <img
          src={headOffice ? "/logo/sanad-qatar-navy.png" : "/logo/sanad-rsa.png"}
          alt={headOffice ? "Sanad" : "Sanad RSA"}
          className="login-logo"
        />
        <div className="login-title">
          {firstStep ? "Log In" : step === "two_step" ? "Enter your code" : "Choose a new password"}
        </div>
        <div className="login-subtitle">
          {firstStep
            ? "Enter your email and password to sign in!"
            : step === "two_step"
              ? "Open your authenticator app and enter the six-digit code for Sanad RSA."
              : "Head office has asked for a new password on this account. Choose one to finish signing in."}
        </div>
        <form onSubmit={handleSubmit} autoComplete="off" style={{ width: "100%" }}>
          {firstStep && (
            <>
              <div className="login-form-group">
                <label className="login-label" htmlFor="login-email">
                  Email*
                </label>
                <input
                  id="login-email"
                  className={`login-input${showFieldError ? " error" : ""}`}
                  type="email"
                  placeholder="Enter your email"
                  value={email}
                  onChange={handleEmailChange}
                  onBlur={() => handleBlur("email")}
                  autoFocus
                  autoComplete="username"
                />
                {showFieldError && <div className="login-error-message">{error}</div>}
              </div>
              <div className="login-form-group" style={{ marginTop: 0 }}>
                <label className="login-label" htmlFor="login-password">
                  Password*
                </label>
                <input
                  id="login-password"
                  className={`login-input${showFieldError ? " error" : ""}`}
                  type="password"
                  placeholder="Enter your password"
                  value={password}
                  onChange={handlePasswordChange}
                  onBlur={() => handleBlur("password")}
                  autoComplete="current-password"
                />
                {showFieldError && <div className="login-error-message">{error}</div>}
              </div>
              {showError && !showFieldError && (
                <div className="login-error-message login-error-banner" role="alert">
                  {error}
                </div>
              )}
              <div className="login-forgot-row">
                {/* No reset by email from this page: the server has no mail
                    account, so the reset code could never arrive. An
                    administrator resets the password instead. */}
                <button
                  type="button"
                  className="login-forgot-link login-forgot-button"
                  aria-expanded={showForgot}
                  onClick={() => setShowForgot((open) => !open)}
                >
                  Forgot password?
                </button>
              </div>
              {showForgot && (
                <div className="login-forgot-note" role="note">
                  Ask an administrator to reset your password.
                </div>
              )}
            </>
          )}

          {step === "two_step" && (
            <div className="login-form-group">
              <label className="login-label" htmlFor="login-code">
                Six-digit code*
              </label>
              <input
                id="login-code"
                className={`login-input${stepError ? " error" : ""}`}
                type="text"
                inputMode="numeric"
                pattern="[0-9 ]*"
                maxLength={7}
                placeholder="123456"
                value={code}
                onChange={(e) => {
                  setCode(e.target.value);
                  setStepError("");
                }}
                autoFocus
                autoComplete="one-time-code"
              />
              {stepError && <div className="login-error-message">{stepError}</div>}
            </div>
          )}

          {step === "new_password" && (
            <>
              <div className="login-form-group">
                <label className="login-label" htmlFor="login-new-password">
                  New password*
                </label>
                <input
                  id="login-new-password"
                  className={`login-input${stepError ? " error" : ""}`}
                  type="password"
                  placeholder="At least 10 characters, with a number"
                  value={newPassword}
                  onChange={(e) => {
                    setNewPassword(e.target.value);
                    setStepError("");
                  }}
                  autoFocus
                  autoComplete="new-password"
                />
              </div>
              <div className="login-form-group" style={{ marginTop: 0 }}>
                <label className="login-label" htmlFor="login-new-password-again">
                  The same password again*
                </label>
                <input
                  id="login-new-password-again"
                  className={`login-input${stepError ? " error" : ""}`}
                  type="password"
                  placeholder="Type it once more"
                  value={again}
                  onChange={(e) => {
                    setAgain(e.target.value);
                    setStepError("");
                  }}
                  autoComplete="new-password"
                />
                {stepError && <div className="login-error-message">{stepError}</div>}
              </div>
            </>
          )}

          <div className="login-signin-row">
            <button
              className="login-signin-btn"
              type="submit"
              disabled={isLoading}
            >
              {isLoading ? "Signing In..." : firstStep ? "Sign In" : step === "two_step" ? "Continue" : "Save and sign in"}
            </button>
          </div>
          {!firstStep && (
            <div className="login-forgot-row">
              <a
                href="#"
                className="login-forgot-link"
                onClick={(e) => {
                  e.preventDefault();
                  startOver();
                }}
              >
                Start again
              </a>
            </div>
          )}
        </form>
      </div>
      {headOffice ? (
        // Head office: the blue panel of the QTree HQ phone app.
        <div className="login-right login-right--ho">
          <span className="login-ho-tape login-ho-tape--a" aria-hidden="true" />
          <span className="login-ho-tape login-ho-tape--b" aria-hidden="true" />
          <img src="/logo/qtree-white.svg" alt="" className="login-ho-mark" />
          <div className="login-ho-name">QTree HQ</div>
          <div className="login-ho-line">
            Sanad RSA head office.
            <br />
            Every country, on one screen.
          </div>
        </div>
      ) : (
        <div className="login-right" />
      )}
    </div>
  );
}

export default Login;
