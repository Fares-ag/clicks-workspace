// Sign-in with a phone number and a texted code: no account, no password.
import React, { useEffect, useRef, useState } from "react";
import { lang, t } from "../i18n.js";
import { latinDigits } from "../format.js";
import { api, errorText } from "../api.js";
import { useShop } from "../shop.jsx";

const RESEND_AFTER = 30;

export default function PhoneSignIn({ onSignedIn, intro }) {
  const { meta, signIn } = useShop();
  const [phone, setPhone] = useState("");
  const [sentTo, setSentTo] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [wait, setWait] = useState(0);
  const codeBox = useRef(null);
  const calling = meta?.market?.callingCode || "+974";

  useEffect(() => {
    if (!wait) return undefined;
    const timer = setTimeout(() => setWait((w) => Math.max(0, w - 1)), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  async function send(e) {
    e?.preventDefault();
    const digits = latinDigits(phone).replace(/[^\d+]/g, "");
    if (digits.length < 7) {
      setError({ message: "Type a mobile number of this country" });
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await api.sendCode(digits.startsWith("+") ? digits : `${calling}${digits.replace(/^0+/, "")}`, lang);
      setSentTo(res.phone);
      setCode("");
      setWait(RESEND_AFTER);
      setTimeout(() => codeBox.current?.focus(), 30);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  async function verify(e) {
    e?.preventDefault();
    const typed = latinDigits(code).replace(/\D/g, "");
    if (typed.length !== 6) {
      setError({ message: "Type the 6 digits from the text" });
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await api.verifyCode(sentTo, typed);
      signIn({ token: res.token, phone: res.phone });
      onSignedIn?.(res);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="sp-signin">
      {intro && <p className="sp-muted sp-mt0">{intro}</p>}
      {!sentTo ? (
        <form onSubmit={send} className="sp-signin__row">
          <label className="sp-field sp-grow">
            <span>{t("Mobile number")}</span>
            <span className="sp-phone" dir="ltr">
              <span className="sp-phone__cc">{calling}</span>
              <input type="tel" inputMode="tel" autoComplete="tel-national" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="5512 3456" />
            </span>
          </label>
          <button type="submit" className="sp-btn sp-btn--dark" disabled={busy}>
            {busy ? t("Sending…") : t("Text me a code")}
          </button>
        </form>
      ) : (
        <form onSubmit={verify} className="sp-signin__row">
          <label className="sp-field sp-grow">
            <span>
              {t("Code sent to")} <bdi dir="ltr">{sentTo}</bdi>
            </span>
            <input
              ref={codeBox}
              className="sp-code"
              dir="ltr"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(latinDigits(e.target.value).replace(/\D/g, "").slice(0, 6))}
              placeholder="••••••"
            />
          </label>
          <button type="submit" className="sp-btn sp-btn--red" disabled={busy || code.length !== 6}>
            {busy ? t("Checking…") : t("Confirm")}
          </button>
          <div className="sp-signin__again sp-small">
            <button type="button" className="sp-linkbtn" onClick={() => setSentTo("")}>
              {t("Change number")}
            </button>
            {wait > 0 ? (
              <span className="sp-muted">{t("Send again in {n} s", { n: wait })}</span>
            ) : (
              <button type="button" className="sp-linkbtn" onClick={send} disabled={busy}>
                {t("Send the code again")}
              </button>
            )}
          </div>
        </form>
      )}
      {error && (
        <div className="sp-alert" role="alert">
          {errorText(error) || t(error.message)}
        </div>
      )}
      <p className="sp-small sp-muted">{t("No password: we text you a 6-digit code. Standard text rates may apply.")}</p>
    </div>
  );
}
