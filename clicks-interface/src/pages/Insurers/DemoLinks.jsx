import React, { useState } from "react";
import {
  useCreateInsurerDemoLinkMutation,
  useGetInsurerDemoLinksQuery,
  useRevokeInsurerDemoLinkMutation,
} from "../../store/insurerDemoLinksApi";
import { marketTimeZone } from "../../utils/marketTime";

/** A moment as "12 Dec 2026, 14:05", on the market's clock. */
function whenText(value, withTime = false) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("en-GB", {
    timeZone: marketTimeZone(),
    day: "numeric",
    month: "short",
    year: "numeric",
    ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}),
  });
}

const STATUS = {
  live: { text: "Live", className: "active" },
  ended: { text: "Ended", className: "inactive" },
  revoked: { text: "Revoked", className: "inactive" },
};

/** One link in the list, with its Revoke button. */
function LinkRow({ link }) {
  const [revoke, { isLoading }] = useRevokeInsurerDemoLinkMutation();
  const [error, setError] = useState("");
  const status = STATUS[link.status] || STATUS.ended;

  const onRevoke = async () => {
    if (!window.confirm(`End the demo link for "${link.label}" now? It stops working at once.`)) return;
    setError("");
    try {
      await revoke(link.id).unwrap();
    } catch (err) {
      setError(err?.data?.message || "The link was not revoked.");
    }
  };

  return (
    <tr>
      <td>
        <div className="ins-strong">{link.label}</div>
        {link.createdBy && <div className="ins-sub">Made by {link.createdBy}</div>}
        {error && <div className="biz-error">{error}</div>}
      </td>
      <td>
        <span className={`biz-badge ${status.className}`}>{status.text}</span>
      </td>
      <td>{whenText(link.createdAt)}</td>
      <td>{link.status === "revoked" ? `Revoked ${whenText(link.revokedAt)}` : whenText(link.expiresAt)}</td>
      <td className="ins-number">{Number(link.opens || 0).toLocaleString()}</td>
      <td>{link.lastOpenedAt ? whenText(link.lastOpenedAt, true) : <span className="ins-sub">Not yet</span>}</td>
      <td>
        {link.status === "live" ? (
          <button type="button" className="ins-small-btn" onClick={onRevoke} disabled={isLoading}>
            {isLoading ? "Revoking…" : "Revoke"}
          </button>
        ) : (
          <span className="ins-sub">—</span>
        )}
      </td>
    </tr>
  );
}

/**
 * Demo links: private links to the insurance portal's demo, which runs on
 * made-up data in the visitor's browser. A link is shown once, when it is
 * made; the list shows who it was for, when it ends and how often it opened.
 */
function DemoLinks() {
  const { data, isLoading, error } = useGetInsurerDemoLinksQuery();
  const [createLink, { isLoading: creating }] = useCreateInsurerDemoLinkMutation();
  const [label, setLabel] = useState("");
  const [days, setDays] = useState("30");
  const [formError, setFormError] = useState("");
  const [made, setMade] = useState(null);
  const [copied, setCopied] = useState(false);

  const links = data?.links || [];

  const onCreate = async (e) => {
    e.preventDefault();
    setFormError("");
    const name = label.trim();
    const count = Number(days);
    if (!name) {
      setFormError("Say who the link is for.");
      return;
    }
    if (!Number.isInteger(count) || count < 1 || count > 90) {
      setFormError("Choose 1 to 90 days.");
      return;
    }
    try {
      const result = await createLink({ label: name, days: count }).unwrap();
      setMade({ link: result.link, label: name });
      setCopied(false);
      setLabel("");
      setDays("30");
    } catch (err) {
      setFormError(err?.data?.message || "The link was not made.");
    }
  };

  const onCopy = async () => {
    if (!made) return;
    try {
      await navigator.clipboard.writeText(made.link);
      setCopied(true);
    } catch {
      setCopied(false);
      window.prompt("Copy the link:", made.link);
    }
  };

  return (
    <>
      <p className="ins-modal-text">
        A private link opens a demo of the insurance portal with made-up cars, cases and reports.
        It runs in the visitor's browser and shows no real data. Only people with the link can open
        it, until it ends or you revoke it.
      </p>

      <form className="ins-card ins-demo-form" onSubmit={onCreate}>
        <h2 className="ins-card-title">Make a demo link</h2>
        <div className="ins-demo-fields">
          <div className="biz-field">
            <label htmlFor="ins-demo-label">Who is it for? *</label>
            <input
              id="ins-demo-label"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              maxLength={120}
              placeholder="Company and person, e.g. Example Insurance, claims manager"
              required
            />
          </div>
          <div className="biz-field">
            <label htmlFor="ins-demo-days">Works for (days)</label>
            <input
              id="ins-demo-days"
              type="number"
              min="1"
              max="90"
              step="1"
              value={days}
              onChange={(e) => setDays(e.target.value)}
            />
          </div>
          <button type="submit" className="biz-btn-primary" disabled={creating}>
            {creating ? "Making…" : "Make link"}
          </button>
        </div>
        {formError && <div className="biz-error">{formError}</div>}

        {made && (
          <div className="ins-demo-made" role="status">
            <div className="ins-strong">Link for {made.label}</div>
            <div className="ins-demo-link-row">
              <input
                className="ins-inline-input ins-demo-link"
                value={made.link}
                readOnly
                onFocus={(e) => e.target.select()}
                aria-label="The demo link"
              />
              <button type="button" className="ins-small-btn" onClick={onCopy}>
                {copied ? "Copied" : "Copy"}
              </button>
            </div>
            <div className="ins-sub">
              This link is shown once. Anyone with it can open the demo until it ends.
            </div>
          </div>
        )}
      </form>

      <div className="biz-table-wrap">
        {isLoading ? (
          <div className="biz-loading">Loading demo links…</div>
        ) : error ? (
          <div className="biz-empty">
            {error?.data?.message || "Failed to load demo links. Full admin access is required."}
          </div>
        ) : links.length === 0 ? (
          <div className="biz-empty">No demo links yet.</div>
        ) : (
          <div className="ins-table-scroll">
            <table className="ins-table">
              <thead>
                <tr>
                  <th>For</th>
                  <th>Status</th>
                  <th>Created</th>
                  <th>Ends</th>
                  <th>Opens</th>
                  <th>Last opened</th>
                  <th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {links.map((link) => (
                  <LinkRow key={link.id} link={link} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}

export default DemoLinks;
