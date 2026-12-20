import { useState } from "react";
import { api } from "../api.js";
import { Field, Note } from "../components/Bits.jsx";
import { CodeInput, KeyBox } from "../components/TwoStepBits.jsx";

/** /security : your own two-step sign-in, and for an owner the account's rule. */
export default function Security({ session, onChanged }) {
  const on = Boolean(session.user?.two_step);
  const required = Boolean(session.two_step_required);
  const canRule = (session.rights || []).includes("team.manage");
  const [setup, setSetup] = useState(null);
  const [turningOff, setTurningOff] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const run = async (fn) => {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await fn();
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  };

  const start = () => run(async () => setSetup(await api.startTwoStep()));
  const confirm = (e) => {
    e.preventDefault();
    run(async () => {
      const res = await api.confirmTwoStep(code);
      setSetup(null);
      setCode("");
      setNotice(res.message);
      await onChanged();
    });
  };
  const stop = (e) => {
    e.preventDefault();
    run(async () => {
      const res = await api.stopTwoStep(code);
      setTurningOff(false);
      setCode("");
      setNotice(res.message || "Two-step sign-in is off");
      await onChanged();
    });
  };
  const setRule = (value) =>
    run(async () => {
      await api.setTwoStepRequired(value);
      setNotice(value ? "Every login must now use two-step sign-in." : "Two-step sign-in is now optional.");
      await onChanged();
    });

  return (
    <>
      <div className="hd">
        <div>
          <h1>Sign-in and security</h1>
          <div className="sub">Protect your login with a code from your phone.</div>
        </div>
      </div>
      <Note kind="good">{notice}</Note>
      <Note>{error}</Note>

      <div className="card pad" style={{ marginTop: 16, maxWidth: 680 }}>
        <div className="ct">Two-step sign-in</div>
        <div className="sub" style={{ marginBottom: 14 }}>
          {on
            ? "On. Each sign-in asks for a 6-digit code from your authenticator app."
            : "Off. Turn it on so that a password alone cannot open your login."}
        </div>
        {!on && !setup ? (
          <button type="button" className="btn" onClick={start} disabled={busy}>
            Turn on two-step sign-in
          </button>
        ) : null}
        {setup ? (
          <form onSubmit={confirm} noValidate>
            <KeyBox secret={setup.key} link={setup.link} />
            <Field label="6-digit code from the app">
              <CodeInput value={code} onChange={setCode} autoFocus />
            </Field>
            <div className="row" style={{ marginTop: 14 }}>
              <button type="submit" className="btn" disabled={busy || code.length !== 6}>
                Turn on
              </button>
              <button type="button" className="btn g" onClick={() => (setSetup(null), setCode(""))}>
                Cancel
              </button>
            </div>
          </form>
        ) : null}
        {on && !turningOff ? (
          required ? (
            <div className="mut">Your account needs two-step sign-in for every login, so it stays on.</div>
          ) : (
            <button type="button" className="btn g" onClick={() => setTurningOff(true)}>
              Turn off
            </button>
          )
        ) : null}
        {on && turningOff ? (
          <form onSubmit={stop} noValidate>
            <Field label="Type a code from your app to turn it off">
              <CodeInput value={code} onChange={setCode} autoFocus />
            </Field>
            <div className="row" style={{ marginTop: 14 }}>
              <button type="submit" className="btn" disabled={busy || code.length !== 6}>
                Turn off
              </button>
              <button type="button" className="btn g" onClick={() => (setTurningOff(false), setCode(""))}>
                Cancel
              </button>
            </div>
          </form>
        ) : null}
      </div>

      {canRule ? (
        <div className="card pad" style={{ marginTop: 16, maxWidth: 680 }}>
          <div className="ct">For the whole account</div>
          <div className="sub" style={{ marginBottom: 14 }}>
            {required
              ? "Every login must use two-step sign-in. A login without it sets it up at its next sign-in."
              : "Ask every login to use two-step sign-in. Logins without it set it up at their next sign-in."}
          </div>
          <button type="button" className={required ? "btn g" : "btn"} onClick={() => setRule(!required)} disabled={busy || (!required && !on)}>
            {required ? "Make it optional" : "Make it required for everyone"}
          </button>
          {!required && !on ? <div className="mut" style={{ marginTop: 8 }}>Turn it on for yourself first.</div> : null}
        </div>
      ) : null}
    </>
  );
}
