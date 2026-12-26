import { useState } from "react";
import { api } from "../api.js";
import Icon from "../components/Icons.jsx";
import { Field, Note } from "../components/Bits.jsx";

const POINTS = [
  "Open a case for any covered car in under a minute.",
  "Watch the technician on the map until they arrive.",
  "See response times and your monthly statement.",
];

export default function SignIn({ onSignedIn, notice }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [forgot, setForgot] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      onSignedIn(await api.signIn(email.trim(), password), remember);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <div className="signin">
      <section className="pitch">
        <div className="brand">
          <img src="/logo-white.png" alt="Sanad RSA" />
          <span className="tag">Insurance</span>
        </div>
        <h2>Roadside cover for your policyholders, tracked live.</h2>
        <ul>
          {POINTS.map((p) => (
            <li key={p}>
              <Icon name="check" />
              <span>{p}</span>
            </li>
          ))}
        </ul>
        <div className="foot">The insurance portal of Sanad RSA</div>
      </section>

      <section className="form">
        <form onSubmit={submit} noValidate>
          <h1>Sign in</h1>
          <div className="sub" style={{ marginBottom: 26 }}>
            For insurers' claims and assistance teams.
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
            <button type="button" className="link" onClick={() => setForgot((v) => !v)}>
              Forgot password?
            </button>
          </div>
          {forgot ? (
            <Note kind="warn">Ask Sanad RSA to set a new password for you. Your account owner can also ask for you.</Note>
          ) : null}
          <Note>{error}</Note>
          <button className="btn" type="submit" disabled={busy || !email || !password} style={{ width: "100%", height: 46, marginTop: 16 }}>
            {busy ? "Signing in…" : "Sign in"}
          </button>
          <div className="mut" style={{ marginTop: 22, textAlign: "center" }}>
            Accounts are created by Sanad RSA for each insurer's staff.
          </div>
        </form>
      </section>
    </div>
  );
}
