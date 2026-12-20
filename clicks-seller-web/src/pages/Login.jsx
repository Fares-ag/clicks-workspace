import React, { useState } from "react";
import { Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { post } from "../api.js";
import { useAuth } from "../auth.jsx";
import { t, otherLang, otherLangLabel, setLang } from "../i18n.js";
import { Brand } from "../components/Layout.jsx";
import { ErrorBox, Notice } from "../components/ui.jsx";
import { Icon } from "../components/visuals.jsx";

/** Sign in with the email and password Sanad gave the shop. */
export default function Login() {
  const auth = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(false);
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  if (auth.me) return <Navigate to="/today" replace />;

  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const answer = await post("/auth/login", { email, password });
      const me = await auth.signIn(answer.token, { remember });
      if (me) navigate("/today", { replace: true });
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="sc-login">
      <div className="sc-login-panel">
        <div className="sc-login-top">
          <Brand />
          <button type="button" className="sc-lang-btn" onClick={() => setLang(otherLang)}>
            {otherLangLabel}
          </button>
        </div>
        <div className="sc-login-body">
          <h1>{t("Seller centre")}</h1>
          <p className="sc-login-sub">{t("Your Sanad Parts orders, parts, stock and statement, in one place.")}</p>
          <form onSubmit={submit} className="sc-login-form" autoComplete="on">
            <label className="sc-field">
              <span className="sc-field-label">{t("Email")}</span>
              <input type="email" dir="ltr" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@yourshop.com" required />
            </label>
            <label className="sc-field">
              <span className="sc-field-label">{t("Password")}</span>
              <span className="sc-input-with-btn">
                <input
                  type={show ? "text" : "password"}
                  dir="ltr"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
                <button type="button" className="sc-input-btn" onClick={() => setShow((s) => !s)}>
                  {t(show ? "Hide" : "Show")}
                </button>
              </span>
            </label>
            <label className="sc-check">
              <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
              <span>{t("Keep me signed in on this device")}</span>
            </label>
            {error ? <ErrorBox error={error} /> : params.get("ended") ? <Notice icon="lock">{t("Your sign-in ended. Sign in again.")}</Notice> : null}
            <button type="submit" className="sc-btn sc-btn--primary sc-btn--block" disabled={busy}>
              <Icon name="lock" size={17} />
              <span>{busy ? t("One moment…") : t("Sign in")}</span>
            </button>
          </form>
          <p className="sc-login-note">{t("No login yet, or forgot the password? Sanad sets up each shop's logins. Call your Sanad contact.")}</p>
        </div>
      </div>
      <div className="sc-login-art" aria-hidden="true">
        <div className="sc-login-art-card">
          <strong>{t("Every order: accept, ready, handed over.")}</strong>
          <span>{t("Prices and stock you control. A statement each month.")}</span>
        </div>
      </div>
    </div>
  );
}
