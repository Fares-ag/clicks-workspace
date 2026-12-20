import { useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api.js";
import Icon from "../components/Icons.jsx";
import { Field, Note } from "../components/Bits.jsx";
import { CodeInput, KeyBox } from "../components/TwoStepBits.jsx";
import { t } from "../terms.js";
import { isArabic, setLang, switchLabel } from "../i18n.js";

export default function SignIn({ onSignedIn, notice }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // After the password: a code from the app, or setting the app up first.
  const [step, setStep] = useState(null);
  const [code, setCode] = useState("");

  const answer = (data) => {
    if (data.accessToken) return onSignedIn(data, remember);
    setStep(data);
    setCode("");
    setBusy(false);
  };

  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      answer(await api.signIn(email.trim(), password));
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  const submitCode = async (e) => {
    e.preventDefault();
    if (busy || code.length !== 6) return;
    setError("");
    setBusy(true);
    try {
      const send = step.step === "two_step_setup" ? api.signInSetup : api.signInCode;
      answer(await send(step.ticket, code));
    } catch (err) {
      setError(err.code === "TICKET_ENDED" ? "That took too long. Sign in again." : err.message);
      if (err.code === "TICKET_ENDED") setStep(null);
      setCode("");
      setBusy(false);
    }
  };

  const back = () => {
    setStep(null);
    setError("");
    setPassword("");
  };

  if (step) {
    const setup = step.step === "two_step_setup";
    return (
      <div className="signin">
        <section className="pitch">
          <div className="brand">
            <img src="/logo-white.png" alt="Sanad RSA" />
            <span className="tag">{t("tag")}</span>
          </div>
          <h2>{setup ? "Your account asks for two-step sign-in." : "One more step."}</h2>
          <div className="foot">{t("portalName")}</div>
        </section>
        <section className="form">
          <form onSubmit={submitCode} noValidate>
            <h1>{setup ? "Set up two-step sign-in" : "Enter your code"}</h1>
            <div className="sub" style={{ marginBottom: 22 }}>
              {setup
                ? "Add this account to an authenticator app on your phone, such as Google Authenticator or Microsoft Authenticator. Then type the 6-digit code it shows."
                : "Open your authenticator app and type the 6-digit code it shows for Sanad RSA."}
            </div>
            {setup ? <KeyBox secret={step.key} link={step.link} /> : null}
            <Field label="6-digit code">
              <CodeInput value={code} onChange={setCode} autoFocus />
            </Field>
            <Note>{error}</Note>
            <button className="btn" type="submit" disabled={busy || code.length !== 6} style={{ width: "100%", height: 46, marginTop: 16 }}>
              {busy ? "Checking…" : setup ? "Turn on and sign in" : "Sign in"}
            </button>
            <div className="mut" style={{ marginTop: 18, textAlign: "center" }}>
              {setup ? null : "Lost your phone? Ask your account owner or Sanad RSA to reset your two-step sign-in. "}
              <button type="button" className="link" onClick={back}>
                Back to sign in
              </button>
            </div>
          </form>
        </section>
      </div>
    );
  }

  return (
    <div className="signin">
      <section className="pitch">
        <div className="brand">
          <img src="/logo-white.png" alt="Sanad RSA" />
          <span className="tag">{t("tag")}</span>
          <button
            type="button"
            className="lang-switch on-dark"
            style={{ marginInlineStart: "auto" }}
            onClick={() => setLang(isArabic ? "en" : "ar")}
            data-no-translate
          >
            {switchLabel}
          </button>
        </div>
        <h2>{t("signInHeading")}</h2>
        <ul>
          {t("signInPoints").map((p) => (
            <li key={p}>
              <Icon name="check" />
              <span>{p}</span>
            </li>
          ))}
        </ul>
        <div className="foot">{t("portalName")}</div>
      </section>

      <section className="form">
        <form onSubmit={submit} noValidate>
          <h1>Sign in</h1>
          <div className="sub" style={{ marginBottom: 26 }}>
            {t("signInSub")}
          </div>
          {notice && !error ? <Note kind="warn">{notice}</Note> : null}
          <div style={{ height: notice && !error ? 16 : 0 }} />
          <Field label="Work email">
            <input
              className="inp"
              type="email"
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@your-company.com"
              autoFocus
              required
            />
          </Field>
          <div style={{ height: 16 }} />
          <Field label="Password">
            <input
              className="inp"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </Field>
          <div className="opts">
            <label>
              <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
              Keep me signed in
            </label>
            <Link className="link" to="/forgot-password" state={{ email: email.trim() }}>
              Forgot password?
            </Link>
          </div>
          <Note>{error}</Note>
          <button className="btn" type="submit" disabled={busy || !email || !password} style={{ width: "100%", height: 46, marginTop: 16 }}>
            {busy ? "Signing in…" : "Sign in"}
          </button>
          <div className="mut" style={{ marginTop: 22, textAlign: "center" }}>
            {t("signInAccounts")}
          </div>
        </form>
      </section>
    </div>
  );
}
