import React, { Suspense, useState } from "react";
import { Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { post } from "../api.js";
import { useAuth } from "../auth.jsx";
import "../components/Login.css";

const QRCode = React.lazy(() => import("antd/es/qr-code"));

// HR holds salaries and identity documents, so a password is not enough:
// every sign-in also needs the 6-digit code from an authenticator app. The
// first sign-in sets the app up.
function Login() {
  const auth = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [step, setStep] = useState("password");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [setup, setSetup] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  if (auth.user) return <Navigate to="/home" replace />;

  const finish = async (token) => {
    await auth.signIn(token);
    navigate("/home", { replace: true });
  };

  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if (step === "setup") {
        const done = await post("/auth/two-step/confirm", { setup_token: setup.setup_token, code });
        await finish(done.token);
        return;
      }
      const answer = await post("/auth/login", { email, password, ...(step === "code" ? { code } : {}) });
      if (answer.token) {
        await finish(answer.token);
      } else if (answer.step === "two_step") {
        setStep("code");
        setCode("");
      } else if (answer.step === "two_step_setup") {
        setSetup(answer);
        setStep("setup");
        setCode("");
      }
    } catch (err) {
      setError(err.message);
      if (err.code === "SETUP_EXPIRED") {
        setStep("password");
        setSetup(null);
      }
    } finally {
      setBusy(false);
    }
  };

  const codeField = (
    <div className="login-form-group">
      <label className="login-label" htmlFor="login-code">
        6-digit code*
      </label>
      <input
        id="login-code"
        className="login-input"
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={6}
        placeholder="123456"
        value={code}
        onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
        autoFocus
        required
      />
    </div>
  );

  return (
    <div className="login-root">
      <div className="login-left">
        <img src="/logo/SanadLogo.png" alt="Sanad RSA" className="login-logo" />
        <div className="login-title">HR Portal</div>
        <div className="login-subtitle">
          {step === "password" && "Sign in to look after staff files, leave and payroll."}
          {step === "code" && "Enter the code from your authenticator app."}
          {step === "setup" && "One more step, once: link your authenticator app."}
        </div>
        <form autoComplete="off" style={{ width: "100%" }} onSubmit={submit}>
          {step === "password" && (
            <>
              <div className="login-form-group">
                <label className="login-label" htmlFor="login-email">
                  Email*
                </label>
                <input
                  id="login-email"
                  className="login-input"
                  type="email"
                  placeholder="Enter your email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </div>
              <div className="login-form-group" style={{ marginTop: 0 }}>
                <label className="login-label" htmlFor="login-password">
                  Password*
                </label>
                <input
                  id="login-password"
                  className="login-input"
                  type="password"
                  placeholder="Enter your password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
              </div>
            </>
          )}

          {step === "setup" && setup && (
            <div className="hr-setup">
              <ol>
                <li>Open Google Authenticator, Microsoft Authenticator or a similar app on your phone.</li>
                <li>Scan this square, or type the key under it.</li>
                <li>Enter the 6-digit code the app shows.</li>
              </ol>
              <div className="hr-setup-qr">
                <Suspense fallback={<span className="hr-sub">Loading…</span>}>
                  <QRCode value={setup.link} size={168} bordered={false} />
                </Suspense>
              </div>
              <code className="hr-setup-key">{setup.key.replace(/(.{4})/g, "$1 ").trim()}</code>
            </div>
          )}

          {(step === "code" || step === "setup") && codeField}

          {error ? (
            <div className="hr-notice hr-notice--red" role="alert" style={{ marginBottom: 12 }}>
              {error}
            </div>
          ) : params.get("ended") ? (
            <div className="hr-notice" style={{ marginBottom: 12 }}>
              Your sign-in ended. Sign in again.
            </div>
          ) : null}

          <div className="login-signin-row">
            <button className="login-signin-btn" type="submit" disabled={busy}>
              {busy ? "One moment…" : step === "password" ? "Sign In" : "Continue"}
            </button>
          </div>
          {step === "password" ? (
            <p className="hr-login-note">
              Next you enter the 6-digit code from your authenticator app. Each country&apos;s HR sees only its own
              staff.
            </p>
          ) : (
            <p className="hr-login-note">
              <button
                type="button"
                className="hr-link"
                onClick={() => {
                  setStep("password");
                  setError("");
                }}
              >
                Back to email and password
              </button>
            </p>
          )}
        </form>
      </div>
      <div className="login-right" />
    </div>
  );
}

export default Login;
