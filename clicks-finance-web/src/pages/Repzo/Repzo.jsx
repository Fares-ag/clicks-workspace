import React, { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import PrimaryButton from "../../components/PrimaryButton.jsx";
import {
  useCheckRepzoMutation,
  useClearRepzoItemChangedMutation,
  useGetRepzoStatusQuery,
  useListRepzoItemsQuery,
  useMarkRepzoItemHandledMutation,
  useRetryRepzoItemMutation,
  useRunRepzoNowMutation,
} from "../../store/repzoApi";
import { KIND_LABELS, day, dayTime, errorText, money, repzoDocument, standing } from "./repzoUi";
import "../Settlements/Settlements.css";
import "../Money/Money.css";
import "../MoneyRequests/MoneyRequests.css";
import "./Repzo.css";

const TABS = [
  { key: "failed", label: "Failed", status: "failed", count: "failed", hot: true },
  { key: "changed", label: "Changed after sending", status: "changed", count: "changed", hot: true },
  { key: "waiting", label: "Waiting", status: "pending,waiting", count: "queue" },
  { key: "sent", label: "In Repzo", status: "sent" },
  { key: "skipped", label: "Not sent", status: "skipped" },
];
const TAB_KEYS = TABS.map((tab) => tab.key);
const PAGE_SIZE = 25;

const EMPTY = {
  failed: "Nothing failed. Everything that could be sent is in Repzo.",
  changed: "No job was changed after it went to Repzo.",
  waiting: "Nothing is waiting to be sent.",
  sent: "Nothing has been sent to Repzo yet.",
  skipped: "Nothing was left out.",
};

function HandledDialog({ item, onClose }) {
  const [markHandled, { isLoading }] = useMarkRepzoItemHandledMutation();
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const trimmed = note.trim();

  useEffect(() => {
    const onKey = (event) => {
      if (event.key === "Escape" && !isLoading) onClose(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isLoading, onClose]);

  const submit = async (event) => {
    event.preventDefault();
    if (!trimmed || isLoading) return;
    setError("");
    try {
      await markHandled({ id: item.id, note: trimmed }).unwrap();
      onClose(`${item.label || "It"} is marked as handled by hand.`);
    } catch (err) {
      setError(errorText(err, "Could not mark it. Try again."));
    }
  };

  return (
    <div className="settlement-modal-backdrop" onClick={() => !isLoading && onClose(null)}>
      <form
        className="settlement-modal mr-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="rz-handled-title"
        onClick={(event) => event.stopPropagation()}
        onSubmit={submit}
      >
        <div className="mr-modal-head">
          <h2 id="rz-handled-title" className="settlement-modal-title">
            Handled by hand in Repzo
          </h2>
          <p className="mr-modal-sub">
            {item.kind === "job" ? `Job ${item.label}` : item.label || KIND_LABELS[item.kind]} ·{" "}
            {money(item.amount, item.currency)}
          </p>
        </div>
        <p className="rz-dialog-text">
          Use this after you entered it in Repzo yourself. It will not be sent again.
        </p>
        <div className="settlement-form-group">
          <label htmlFor="rz-handled-note">What you did in Repzo</label>
          <textarea
            id="rz-handled-note"
            rows={3}
            maxLength={300}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder="For example: credit note CN-000012 made by hand"
            autoFocus
            required
          />
        </div>
        {error && <p className="settlement-form-error">{error}</p>}
        <div className="settlement-modal-actions">
          <button
            type="button"
            className="settlement-secondary-btn"
            disabled={isLoading}
            onClick={() => onClose(null)}
          >
            Cancel
          </button>
          <PrimaryButton type="submit" height="40px" disabled={isLoading || !trimmed}>
            {isLoading ? "Saving…" : "Mark as handled"}
          </PrimaryButton>
        </div>
      </form>
    </div>
  );
}

/** What the set-up check found in Repzo, in plain words. */
function CheckPanel({ check, onClose }) {
  const rows = [];
  if (!check.configured) {
    rows.push({ ok: false, text: "The server has no Repzo key yet." });
  } else if (!check.reachable) {
    rows.push({ ok: false, text: `Repzo could not be reached: ${check.error || "no answer"}` });
  } else {
    rows.push({ ok: true, text: "Repzo answers." });
    rows.push(
      check.missing_methods.length
        ? {
            ok: false,
            text: `Payment methods missing in Repzo: ${check.missing_methods.join(", ")}. Add them there with exactly these names.`,
          }
        : { ok: true, text: "Fawran, Payment link and Card machine are there as payment methods." }
    );
    rows.push(
      check.cash_methods.length
        ? { ok: true, text: `Cash payment methods: ${check.cash_methods.join(", ")}.` }
        : {
            ok: false,
            text: 'No cash payment method yet. Each technician who takes cash needs one called "Cash - " and their name.',
          }
    );
    rows.push(
      check.fields.invoice && check.fields.contact
        ? { ok: true, text: 'The "Sanad reference" field is on invoices and contacts.' }
        : { ok: true, text: 'The "Sanad reference" field is added by itself with the first invoice.' }
    );
  }
  if (!check.on) rows.push({ ok: false, text: "Sending is switched off on the server." });
  else if (!check.from) rows.push({ ok: false, text: "The first day to send is not set on the server." });
  else rows.push({ ok: true, text: `Sending sales from ${day(`${check.from}T12:00:00Z`)} onwards.` });

  return (
    <div className="money-card rz-check" role="status">
      <div className="rz-check-head">
        <strong>Repzo check</strong>
        <button type="button" className="mr-notice-close" aria-label="Close" onClick={onClose}>
          ×
        </button>
      </div>
      <ul className="rz-check-list">
        {rows.map((row) => (
          <li key={row.text} className={row.ok ? "ok" : "bad"}>
            <span aria-hidden="true">{row.ok ? "✓" : "!"}</span>
            {row.text}
          </li>
        ))}
      </ul>
      <p className="mr-sub">
        Each technician who takes cash needs a payment method in Repzo called &quot;Cash - &quot; and
        their name, linked to their own cash account.
      </p>
    </div>
  );
}

function ItemRow({ item, tab, busyId, onRetry, onHandled, onClear }) {
  const state = standing(item);
  const document = repzoDocument(item);
  const busy = busyId === item.id;
  const open = item.status === "failed" || item.status === "waiting" || item.status === "pending";
  return (
    <tr>
      <td data-label="Date">
        <div className="mr-strong mr-nowrap">{day(item.doc_date)}</div>
      </td>
      <td data-label="What">
        <div className="mr-strong">
          {item.job_id ? (
            <Link to={`/jobs/${item.job_id}`} className="money-link">
              {item.label || KIND_LABELS[item.kind]}
            </Link>
          ) : (
            item.label || KIND_LABELS[item.kind]
          )}
        </div>
        <div className="mr-sub">
          {KIND_LABELS[item.kind]}
          {item.customer_name ? ` · ${item.customer_name}` : ""}
        </div>
      </td>
      <td className="mr-amount" data-label="Amount">
        <strong>{money(item.amount, item.currency)}</strong>
      </td>
      <td data-label="In Repzo">
        {document ? <div className="mr-strong mr-nowrap">{document}</div> : <span className="mr-none">—</span>}
        {item.sent_at ? <div className="mr-sub">Sent {dayTime(item.sent_at)}</div> : null}
      </td>
      <td className="rz-state" data-label="Status">
        <span className={`mr-pill rz-pill--${state.tone}`}>{state.text}</span>
        {item.last_error ? <div className="mr-reason">{item.last_error}</div> : null}
        {item.note ? <div className="mr-reason">{item.note}</div> : null}
        {item.changed_after_sent ? (
          <div className="mr-reason">
            The job was audited again with another total. Repzo still has the first one: correct
            the invoice there, then press Done.
          </div>
        ) : null}
        {item.status === "failed" && item.next_attempt_at ? (
          <div className="mr-sub">Next try by itself: {dayTime(item.next_attempt_at)}</div>
        ) : null}
        {item.handled_by ? <div className="mr-sub">by {item.handled_by}</div> : null}
      </td>
      <td className="mr-action-cell">
        <div className="mr-actions">
          {open ? (
            <button
              type="button"
              className="vendor-action-btn"
              disabled={busy}
              onClick={() => onHandled(item)}
            >
              Handled by hand
            </button>
          ) : null}
          {item.status === "failed" || item.status === "waiting" ? (
            <PrimaryButton
              height="32px"
              style={{ minWidth: 0, padding: "0 14px" }}
              disabled={busy}
              onClick={() => onRetry(item)}
            >
              {busy ? "Sending…" : "Send again"}
            </PrimaryButton>
          ) : null}
          {tab === "changed" ? (
            <PrimaryButton
              height="32px"
              style={{ minWidth: 0, padding: "0 14px" }}
              disabled={busy}
              onClick={() => onClear(item)}
            >
              Done
            </PrimaryButton>
          ) : null}
          {item.status === "skipped" && item.handled_by ? (
            <button type="button" className="vendor-action-btn" disabled={busy} onClick={() => onRetry(item)}>
              Send after all
            </button>
          ) : null}
        </div>
      </td>
    </tr>
  );
}

function Repzo() {
  const [params, setParams] = useSearchParams();
  const asked = params.get("tab");
  const tab = TAB_KEYS.includes(asked) ? asked : "failed";
  const tabDef = TABS.find((item) => item.key === tab);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [notice, setNotice] = useState(null);
  const [handling, setHandling] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [check, setCheck] = useState(null);

  const { data: status } = useGetRepzoStatusQuery(undefined, { pollingInterval: 60000 });
  const list = useListRepzoItemsQuery(
    { status: tabDef.status, q, page, limit: PAGE_SIZE },
    { pollingInterval: 60000 }
  );
  const [retry] = useRetryRepzoItemMutation();
  const [clearChanged] = useClearRepzoItemChangedMutation();
  const [runNow, runState] = useRunRepzoNowMutation();
  const [runCheck, checkState] = useCheckRepzoMutation();

  // Typing searches after a short pause.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setQ(search.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  const counts = status?.counts || {};
  const tabCount = (item) => {
    if (item.count === "queue") return (counts.pending || 0) + (counts.waiting || 0);
    return item.count ? counts[item.count] || 0 : 0;
  };
  const items = list.data?.items || [];
  const pages = list.data?.pages || 1;

  const switchTab = (key) => {
    setPage(1);
    setNotice(null);
    setParams(key === "failed" ? {} : { tab: key }, { replace: true });
  };

  const onRetry = async (item) => {
    setNotice(null);
    setBusyId(item.id);
    try {
      const out = await retry(item.id).unwrap();
      if (out.item.status === "sent") {
        setNotice({ kind: "ok", text: `${item.label || "It"} is in Repzo now.` });
      } else if (out.item.status === "failed") {
        setNotice({ kind: "error", text: out.item.last_error || "It failed again." });
      } else {
        setNotice({ kind: "ok", text: "It will be sent within a couple of minutes." });
      }
    } catch (err) {
      setNotice({ kind: "error", text: errorText(err, "Could not send it again.") });
    } finally {
      setBusyId(null);
    }
  };

  const onClear = async (item) => {
    setBusyId(item.id);
    try {
      await clearChanged(item.id).unwrap();
    } catch (err) {
      setNotice({ kind: "error", text: errorText(err, "Could not clear it.") });
    } finally {
      setBusyId(null);
    }
  };

  const sendNow = async () => {
    setNotice(null);
    try {
      const out = await runNow().unwrap();
      if (!out.ran) {
        setNotice({ kind: "error", text: `Nothing was sent: ${out.reason}.` });
      } else {
        const failed = out.failed ? `, ${out.failed} failed` : "";
        setNotice({ kind: out.failed ? "error" : "ok", text: `Sent ${out.sent} to Repzo${failed}.` });
      }
    } catch (err) {
      setNotice({ kind: "error", text: errorText(err, "Could not send to Repzo.") });
    }
  };

  const doCheck = async () => {
    try {
      setCheck(await runCheck().unwrap());
    } catch (err) {
      setNotice({ kind: "error", text: errorText(err, "Could not check Repzo.") });
    }
  };

  if (status && !status.available) {
    return (
      <div className="money-page mr-page">
        <div className="money-header">
          <div>
            <h1 className="money-title">Repzo</h1>
            <p className="money-subtitle">This market&apos;s books are not kept in Repzo.</p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="money-page mr-page">
      <div className="money-header">
        <div>
          <h1 className="money-title">Repzo</h1>
          <p className="money-subtitle">
            Audited jobs, refunds, packages and inspection fees go to Repzo&apos;s books by
            themselves. Nothing of a job goes before its audit, not even its inspection fee or
            refund. This page shows what went and what needs you.
          </p>
        </div>
        <div className="rz-head-actions">
          <button
            type="button"
            className="settlement-secondary-btn"
            disabled={checkState.isLoading}
            onClick={doCheck}
          >
            {checkState.isLoading ? "Checking…" : "Check Repzo"}
          </button>
          <PrimaryButton height="40px" disabled={runState.isLoading || !status?.ready} onClick={sendNow}>
            {runState.isLoading ? "Sending…" : "Send now"}
          </PrimaryButton>
        </div>
      </div>

      {status && !status.ready ? (
        <div className="mr-notice error" role="status">
          <span>
            Nothing is being sent to Repzo yet: it is not switched on for this server.
            {status.missing?.length ? ` (${status.missing.join("; ")})` : ""}
          </span>
        </div>
      ) : null}

      {check ? <CheckPanel check={check} onClose={() => setCheck(null)} /> : null}

      <div className="rz-toolbar">
        <div className="mr-tabs" role="tablist" aria-label="Repzo status">
          {TABS.map((item) => {
            const count = tabCount(item);
            return (
              <button
                key={item.key}
                type="button"
                role="tab"
                aria-selected={tab === item.key}
                className={`mr-tab${tab === item.key ? " active" : ""}`}
                onClick={() => switchTab(item.key)}
              >
                {item.label}
                {count > 0 ? <span className={`mr-tab-count${item.hot ? " hot" : ""}`}>{count}</span> : null}
              </button>
            );
          })}
        </div>
        <input
          type="search"
          className="rz-search"
          placeholder="Job ID, customer or invoice number"
          aria-label="Search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </div>

      {notice ? (
        <div className={`mr-notice ${notice.kind}`} role="status">
          <span>{notice.text}</span>
          <button type="button" className="mr-notice-close" aria-label="Dismiss" onClick={() => setNotice(null)}>
            ×
          </button>
        </div>
      ) : null}
      {list.error ? (
        <p className="money-error">{errorText(list.error, "Could not load the list. Try again.")}</p>
      ) : null}

      <div className={`money-card mr-card${list.isFetching && !list.isLoading ? " mr-fetching" : ""}`}>
        <div className="money-table-wrap">
          <table className="money-table mr-table rz-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>What</th>
                <th className="num">Amount</th>
                <th>In Repzo</th>
                <th>Status</th>
                <th>
                  <span className="mr-visually-hidden">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {list.isLoading ? (
                <tr>
                  <td colSpan={6} className="money-empty">
                    Loading…
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={6} className="money-empty">
                    {q ? "Nothing matches that search." : EMPTY[tab]}
                  </td>
                </tr>
              ) : (
                items.map((item) => (
                  <ItemRow
                    key={item.id}
                    item={item}
                    tab={tab}
                    busyId={busyId}
                    onRetry={onRetry}
                    onClear={onClear}
                    onHandled={(row) => {
                      setNotice(null);
                      setHandling(row);
                    }}
                  />
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {pages > 1 ? (
        <div className="mr-pager">
          <button
            type="button"
            className="settlement-secondary-btn"
            disabled={page <= 1}
            onClick={() => setPage(page - 1)}
          >
            ← Previous
          </button>
          <span>
            Page {page} of {pages}
          </span>
          <button
            type="button"
            className="settlement-secondary-btn"
            disabled={page >= pages}
            onClick={() => setPage(page + 1)}
          >
            Next →
          </button>
        </div>
      ) : null}

      {handling ? (
        <HandledDialog
          item={handling}
          onClose={(message) => {
            setHandling(null);
            if (message) setNotice({ kind: "ok", text: message });
          }}
        />
      ) : null}
    </div>
  );
}

export default Repzo;
