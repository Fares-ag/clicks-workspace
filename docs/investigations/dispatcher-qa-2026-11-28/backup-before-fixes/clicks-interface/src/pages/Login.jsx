import React, { useState } from "react";
import { useDispatch } from "react-redux";
import { useLoginMutation } from "../store/authApi";
import { setCredentials } from "../store/authSlice";
import { detectShell } from "../utils/shell";
import { useNavigate } from "react-router-dom";
import { prefetchCriticalAdminData } from "../utils/prefetchAdmin";
import "./Login.css";

/**
 * Sign in. For almost everyone it is email and password, as it always was.
 * Two more steps exist, each only for the people it is switched on for, and
 * the server says when one is due:
 *   "two_step"      a six-digit code from the person's authenticator app;
 *   "new_password"  head office asked for a new password, chosen here.
 */
function Login() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const [login, { isLoading }] = useLoginMutation();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [touched, setTouched] = useState({ email: false, password: false });
  const [error, setError] = useState("");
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
      setError("Invalid email or password. Please try again.");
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
      dispatch(
        setCredentials({
          ...res,
          user: {
            ...res.user,
            role: res.user?.role?.trim?.() ?? res.user?.role,
          },
        })
      );
      prefetchCriticalAdminData(dispatch);
      // Head office opens on the comparison; the country admin on its dashboard.
      // A country chosen at head office (?enter=EG) is carried through sign-in.
      const enter = new URLSearchParams(window.location.search).get("enter");
      navigate(
        detectShell() === "super" ? "/" : enter ? `/dashboard?enter=${encodeURIComponent(enter)}` : "/dashboard"
      );
    } catch (err) {
      const due = err?.data?.step;
      if (due && step !== "password") {
        setStep(due);
        setStepError(err?.data?.message || "That did not work. Try again.");
        if (due === "two_step") setCode("");
        return;
      }
      if (step !== "password") {
        // The password itself was refused part-way: begin again.
        startOver();
      }
      setError("Invalid email or password. Please try again.");
    }
  };

  const showError = error && (touched.email || touched.password);
  const firstStep = step === "password";

  return (
    <div className="login-root">
      <div className="login-left">
        <img
          src="/logo/sanad-rsa.png"
          alt="Sanad RSA"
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
                  className={`login-input${showError ? " error" : ""}`}
                  type="email"
                  placeholder="Enter your email"
                  value={email}
                  onChange={handleEmailChange}
                  onBlur={() => handleBlur("email")}
                  autoFocus
                  autoComplete="username"
                />
                {showError && (
                  <div className="login-error-message">
                    Invalid email or password. Please try again.
                  </div>
                )}
              </div>
              <div className="login-form-group" style={{ marginTop: 0 }}>
                <label className="login-label" htmlFor="login-password">
                  Password*
                </label>
                <input
                  id="login-password"
                  className={`login-input${showError ? " error" : ""}`}
                  type="password"
                  placeholder="Enter your password"
                  value={password}
                  onChange={handlePasswordChange}
                  onBlur={() => handleBlur("password")}
                  autoComplete="current-password"
                />
                {showError && (
                  <div className="login-error-message">
                    Invalid email or password. Please try again.
                  </div>
                )}
              </div>
              <div className="login-forgot-row">
                <a href="#" className="login-forgot-link">
                  Forgot password?
                </a>
              </div>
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
      <div className="login-right" />
    </div>
  );
}

export default Login;
