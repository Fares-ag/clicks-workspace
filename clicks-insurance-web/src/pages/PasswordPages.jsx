import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { api } from "../api.js";
import { Field, Loading, Note } from "../components/Bits.jsx";
import { t } from "../terms.js";

const MIN_PASSWORD = 10;

function Frame({ heading, children }) {
  return (
    <div className="signin">
      <section className="pitch">
        <div className="brand">
          <img src="/logo-white.png" alt="Sanad RSA" />
          <span className="tag">{t("tag")}</span>
        </div>
        <h2>{heading}</h2>
        <div className="foot">{t("portalName")}</div>
      </section>
      <section className="form">{children}</section>
    </div>
  );
}

/** /forgot-password : ask for a link by email. The answer is the same for every email. */
export function ForgotPassword() {
  const location = useLocation();
  const [email, setEmail] = useState(location.state?.email || "");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState("");
  const [error, setError] = useState("");

  const submit = async (e) => {
    e.preventDefault();
    if (busy || !email.trim()) return;
    setBusy(true);
    setError("");
    try {
      const res = await api.forgotPassword(email.trim());
      setDone(res.message);
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  };

  return (
    <Frame heading="Choose a new password.">
      <form onSubmit={submit} noValidate>
        <h1>Forgot password</h1>
        <div className="sub" style={{ marginBottom: 22 }}>
          Type the email you sign in with. We will email you a link to choose a new password.
        </div>
        {done ? (
          <Note kind="good">{done}</Note>
        ) : (
          <>
            <Field label="Work email">
              <input
                className="inp"
                type="email"
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@your-company.com"
                autoFocus
              />
            </Field>
            <Note>{error}</Note>
            <button className="btn" type="submit" disabled={busy || !email.trim()} style={{ width: "100%", height: 46, marginTop: 16 }}>
              {busy ? "Sending…" : "Send the link"}
            </button>
          </>
        )}
        <div className="mut" style={{ marginTop: 22, textAlign: "center" }}>
          No email after a few minutes? Check your spam folder, or ask your account owner.{" "}
          <Link className="link" to="/sign-in">
            Back to sign in
          </Link>
        </div>
      </form>
    </Frame>
  );
}

/** /reset-password?token= and /set-password?token= : one page for a reset link and an invitation. */
export function SetPassword({ invitation }) {
  const location = useLocation();
  const navigate = useNavigate();
  const token = new URLSearchParams(location.search).get("token") || "";
  const [link, setLink] = useState(null);
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");

  useEffect(() => {
    let live = true;
    if (!token) {
      setLink({ valid: false });
      return undefined;
    }
    api
      .checkLink(token)
      .then((d) => live && setLink(d))
      .catch((err) => live && (setLink({ valid: false }), setError(err.message)));
    return () => {
      live = false;
    };
  }, [token]);

  const isInvite = link?.purpose ? link.purpose === "invite" : invitation;

  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    setError("");
    if (password.length < MIN_PASSWORD) return setError(`Use at least ${MIN_PASSWORD} characters.`);
    if (password !== again) return setError("The two passwords are not the same.");
    setBusy(true);
    try {
      const res = await api.setPassword(token, password);
      setDone(res.message);
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  };

  return (
    <Frame heading={isInvite ? "Welcome to Sanad RSA." : "Choose a new password."}>
      <form onSubmit={submit} noValidate>
        <h1>{isInvite ? "Choose your password" : "Reset password"}</h1>
        {!link ? (
          <Loading />
        ) : done ? (
          <>
            <Note kind="good">{done}</Note>
            <button type="button" className="btn" style={{ width: "100%", height: 46, marginTop: 16 }} onClick={() => navigate("/sign-in", { replace: true })}>
              Go to sign in
            </button>
          </>
        ) : !link.valid ? (
          <>
            <Note>This link has ended or was already used.</Note>
            <div className="mut" style={{ marginTop: 16 }}>
              {isInvite ? "Ask your account owner to send the invitation again. " : "Ask for a new link. "}
              <Link className="link" to="/forgot-password">
                Send me a new link
              </Link>
            </div>
          </>
        ) : (
          <>
            <div className="sub" style={{ marginBottom: 22 }}>
              {link.name ? `${link.name}, ` : ""}
              {isInvite ? `you are joining ${link.account}. ` : ""}
              You sign in with {link.email}. Use at least {MIN_PASSWORD} characters.
            </div>
            <Field label="New password">
              <input className="inp" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus />
            </Field>
            <div style={{ height: 16 }} />
            <Field label="Type it again">
              <input className="inp" type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} />
            </Field>
            <Note>{error}</Note>
            <button className="btn" type="submit" disabled={busy || !password || !again} style={{ width: "100%", height: 46, marginTop: 16 }}>
              {busy ? "Saving…" : "Save the password"}
            </button>
          </>
        )}
        <div className="mut" style={{ marginTop: 22, textAlign: "center" }}>
          <Link className="link" to="/sign-in">
            Back to sign in
          </Link>
        </div>
      </form>
    </Frame>
  );
}
