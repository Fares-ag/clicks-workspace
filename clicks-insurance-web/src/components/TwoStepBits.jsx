import { useState } from "react";

/** Six digits, nothing else. */
export function CodeInput({ value, onChange, autoFocus }) {
  return (
    <input
      className="inp big"
      inputMode="numeric"
      autoComplete="one-time-code"
      maxLength={6}
      value={value}
      onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, 6))}
      placeholder="123456"
      autoFocus={autoFocus}
      style={{ letterSpacing: "0.3em" }}
    />
  );
}

/** The key to type into an authenticator app, and the link that opens one on a phone. */
export function KeyBox({ secret, link }) {
  const [copied, setCopied] = useState(false);
  const grouped = String(secret || "").replace(/(.{4})/g, "$1 ").trim();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(secret);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };
  return (
    <div className="keybox">
      <div className="mut">In the app, choose to enter a setup key, and type this key:</div>
      <div className="key" data-no-translate>
        {grouped}
      </div>
      <div className="row" style={{ gap: 14 }}>
        <button type="button" className="link" onClick={copy}>
          {copied ? "Copied" : "Copy the key"}
        </button>
        <a className="link" href={link}>
          On this phone? Open it in your authenticator app
        </a>
      </div>
      <div className="mut" style={{ marginTop: 6 }}>
        Account: Sanad RSA. Type of key: time based.
      </div>
    </div>
  );
}
