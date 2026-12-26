// The driver's tracking link on the case page: when it was texted, or a
// button that makes a link for the staff to send themselves (a new link ends
// the old one). The link is shown once, right after it is made.
import { useState } from "react";
import { api, savedSignIn } from "../api.js";
import { when } from "../format.js";

export default function TrackLinkCard({ c }) {
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  if (!c || c.kind !== "job" || !c.trackLink) return null;
  const sentAt = c.trackLink.sentAt;
  const may = (savedSignIn()?.rights || []).includes("cases.open");
  const closed = c.status === "cancelled";
  if (!sentAt && (!may || closed)) return null;

  const make = async () => {
    setBusy(true);
    setError("");
    setCopied(false);
    try {
      const res = await api.trackLink(c.id);
      setLink(res.link || "");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="card pad no-print" style={{ marginTop: 16 }}>
      <div className="ct" style={{ marginBottom: 10 }}>
        Tracking link for the driver
      </div>
      {sentAt ? (
        <div className="mut">{`Tracking link texted to the driver at ${when(sentAt)}`}</div>
      ) : link ? (
        <>
          <div style={{ display: "flex", gap: 8 }}>
            <input className="inp ltr" readOnly value={link} onFocus={(e) => e.target.select()} style={{ flex: 1, minWidth: 0 }} data-no-translate />
            <button type="button" className="btn g" onClick={copy}>
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
          <div className="mut" style={{ marginTop: 8 }}>
            Send this to the driver. A new link ends the old one.
          </div>
        </>
      ) : (
        <>
          <div className="mut" style={{ marginBottom: 10 }}>
            No tracking link has been texted to the driver.
          </div>
          <button type="button" className="btn g" onClick={make} disabled={busy}>
            {busy ? "Getting a link…" : "Get a tracking link"}
          </button>
        </>
      )}
      {error ? (
        <div className="mut" style={{ marginTop: 8, color: "#B42318" }}>
          {error}
        </div>
      ) : null}
    </div>
  );
}
