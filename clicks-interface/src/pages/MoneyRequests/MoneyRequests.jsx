import React, { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  useGetAdminMoneyRequestsQuery,
  useLazyGetAdminMoneyRequestPhotoQuery,
} from "../../store/financeApi";
import { usePageVisible } from "../../hooks/usePageVisible";
import { currentMarket } from "../../utils/market";
import "./MoneyRequests.css";

/**
 * Technicians' money requests, as the finance portal lists them, to read only.
 * Only finance approves, refuses and marks a request sent (owner, 1 Dec 2026).
 */

const TABS = [
  { key: "waiting", label: "Waiting for finance", counted: true },
  { key: "approved", label: "Approved, to send", counted: true },
  { key: "sent", label: "Sent" },
  { key: "refused", label: "Refused" },
];
const TAB_KEYS = TABS.map((tab) => tab.key);
const PAGE_SIZE = 20;

const EMPTY = {
  waiting: "No requests waiting for finance.",
  approved: "Nothing approved and waiting to be sent.",
  sent: "No requests sent yet.",
  refused: "No refused or cancelled requests.",
};

const PURPOSE_LABELS = { job_part: "Parts", battery_stock: "Battery stock" };

function purposeLabel(request) {
  return request?.purpose_label || PURPOSE_LABELS[request?.purpose] || "Purchase";
}

function requestLabel(request) {
  if (request?.label) return request.label;
  return request?.number ? `MR-${request.number}` : "Request";
}

function money(value, currency) {
  const num = Number(value);
  if (value === null || value === undefined || !Number.isFinite(num)) return "—";
  return `${currency || currentMarket().currency || "QAR"} ${num.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function timeZone() {
  return currentMarket()?.timezone || "Asia/Qatar";
}

function dayKey(date) {
  return date.toLocaleDateString("en-CA", {
    timeZone: timeZone(),
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
}

/** "10:40 AM" today, "1 Dec, 10:40 AM" before, in the market's clock. */
function askedAt(iso) {
  if (!iso) return "—";
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "—";
  const time = at.toLocaleTimeString("en-US", { timeZone: timeZone(), hour: "numeric", minute: "2-digit" });
  if (dayKey(at) === dayKey(new Date())) return time;
  const day = at.toLocaleDateString("en-GB", { timeZone: timeZone(), day: "numeric", month: "short" });
  return `${day}, ${time}`;
}

/** "just now", "12 min ago", "3 h ago", "2 days ago". */
function timeAgo(iso, now = Date.now()) {
  if (!iso) return "";
  const at = new Date(iso).getTime();
  if (Number.isNaN(at)) return "";
  const minutes = Math.max(0, Math.round((now - at) / 60000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

/** A market calendar day "2026-12-01" shown as "1 Dec 2026". */
function formatDay(day) {
  if (!day) return "";
  const at = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(at.getTime())) return day;
  return at.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

function PhotoIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <circle cx="9" cy="9" r="2" />
      <path d="M21 15l-5-5L5 21" />
    </svg>
  );
}

function PhotoViewer({ request, onClose }) {
  const [load, { data, isFetching, error }] = useLazyGetAdminMoneyRequestPhotoQuery();

  useEffect(() => {
    load(request.id, true);
  }, [load, request.id]);

  useEffect(() => {
    const onKey = (event) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="amr-overlay" role="presentation" onClick={onClose}>
      <div
        className="amr-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="amr-photo-title"
        onClick={(event) => event.stopPropagation()}
      >
        <h2 id="amr-photo-title" className="amr-dialog-title">
          Photo from the technician
        </h2>
        <p className="amr-sub">
          {requestLabel(request)} · {request.technician?.name || "Technician"} · {purposeLabel(request)}
        </p>
        <div className="amr-photo-frame">
          {isFetching ? (
            <p className="amr-photo-state">Loading the photo…</p>
          ) : error ? (
            <p className="amr-photo-state">
              {error.status === 404 ? "This request has no photo." : "Could not load the photo. Try again."}
            </p>
          ) : data?.photo ? (
            <img src={data.photo} alt={`Photo sent with ${requestLabel(request)}`} className="amr-photo" />
          ) : (
            <p className="amr-photo-state">This request has no photo.</p>
          )}
        </div>
        <div className="amr-dialog-actions">
          <button type="button" className="amr-close-btn" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

/** What the request is for: purpose, the job (linked) and the shop. */
function ForCell({ request }) {
  const joiner = request.purpose === "job_part" ? " for job " : " · job ";
  return (
    <td data-label="For">
      <div className="amr-strong">
        {purposeLabel(request)}
        {request.job?.id ? (
          <>
            {joiner}
            <Link to={`/jobs/${request.job.id}`} className="amr-link amr-nowrap">
              {request.job.reference || "open"}
            </Link>
          </>
        ) : null}
      </div>
      {request.shop ? <div className="amr-sub">{request.shop}</div> : null}
    </td>
  );
}

function AmountCell({ request }) {
  const { currency, status } = request;
  const shown =
    status === "sent"
      ? request.amount_sent ?? request.amount_approved
      : status === "approved"
        ? request.amount_approved
        : request.amount_requested;
  const differs = (status === "sent" || status === "approved") && shown !== request.amount_requested;
  return (
    <td className="amr-amount" data-label="Amount">
      <strong>{money(shown, currency)}</strong>
      {differs ? <div className="amr-sub">asked {money(request.amount_requested, currency)}</div> : null}
    </td>
  );
}

/** Where the request stands, and who in finance moved it. */
function StatusCell({ request, now }) {
  if (request.status === "waiting") {
    return (
      <td data-label="Status">
        <span className="amr-pill amr-pill--amber">Waiting for finance</span>
        <div className="amr-sub">for {timeAgo(request.created_at, now).replace(" ago", "") || "a moment"}</div>
      </td>
    );
  }
  if (request.status === "approved") {
    return (
      <td data-label="Status">
        <span className="amr-pill amr-pill--blue">Approved, not sent yet</span>
        {request.approved_by_name ? (
          <div className="amr-sub">
            by {request.approved_by_name}
            {request.approved_at ? `, ${timeAgo(request.approved_at, now)}` : ""}
          </div>
        ) : null}
      </td>
    );
  }
  if (request.status === "sent") {
    return (
      <td data-label="Status">
        <span className="amr-pill amr-pill--green">
          Sent{request.sent_date ? ` ${formatDay(request.sent_date)}` : ""}
        </span>
        {request.sent_by_name ? <div className="amr-sub">by {request.sent_by_name}</div> : null}
        <div className="amr-sub">
          {request.settlement?.number ? `In settlement ${request.settlement.number}` : "Goes into the next settlement"}
        </div>
        {request.job ? (
          <div className={`amr-sub${request.job_cost_added ? " amr-ok" : " amr-warn"}`}>
            {request.job_cost_added ? "Added to the job's costs" : request.job_cost_note || "Not added to the job's costs"}
          </div>
        ) : null}
      </td>
    );
  }
  if (request.status === "cancelled") {
    return (
      <td data-label="Status">
        <span className="amr-pill amr-pill--grey">Cancelled by the technician</span>
        {request.cancelled_at ? <div className="amr-sub">{timeAgo(request.cancelled_at, now)}</div> : null}
      </td>
    );
  }
  return (
    <td data-label="Status">
      <span className="amr-pill amr-pill--red">Refused</span>
      {request.refused_reason ? <div className="amr-reason">{request.refused_reason}</div> : null}
      {request.refused_by_name ? <div className="amr-sub">by {request.refused_by_name}</div> : null}
    </td>
  );
}

function RequestRow({ request, onPhoto, now }) {
  return (
    <tr>
      <td data-label="Request">
        <div className="amr-strong amr-nowrap">{requestLabel(request)}</div>
        <div className="amr-sub amr-nowrap">{askedAt(request.created_at)}</div>
      </td>
      <td data-label="Technician">
        <div className="amr-strong">{request.technician?.name || "—"}</div>
        {request.technician?.phone ? <div className="amr-sub amr-nowrap">{request.technician.phone}</div> : null}
      </td>
      <ForCell request={request} />
      <td className="amr-note" data-label="Note">
        <div>{request.note || "—"}</div>
        {request.finance_note ? <div className="amr-sub">Finance: {request.finance_note}</div> : null}
      </td>
      <td data-label="Photo">
        {request.has_photo ? (
          <button
            type="button"
            className="amr-photo-btn"
            aria-label={`Open the photo of ${requestLabel(request)}`}
            onClick={() => onPhoto(request)}
          >
            <PhotoIcon />
          </button>
        ) : (
          <span className="amr-none">None</span>
        )}
      </td>
      <AmountCell request={request} />
      <StatusCell request={request} now={now} />
    </tr>
  );
}

function errorText(error) {
  if (error?.status === 401 || error?.status === 403) return "Full admin access is required.";
  return error?.data?.message || "Could not load the requests. Try again.";
}

function MoneyRequests() {
  const [params, setParams] = useSearchParams();
  const asked = params.get("status");
  const tab = TAB_KEYS.includes(asked) ? asked : "waiting";
  const [page, setPage] = useState(1);
  const [photo, setPhoto] = useState(null);
  const [now, setNow] = useState(() => Date.now());
  const pageVisible = usePageVisible();

  // The Refused tab lists refused and cancelled together (one server list).
  const { data, isLoading, isFetching, error } = useGetAdminMoneyRequestsQuery(
    { status: tab === "refused" ? "refused,cancelled" : tab, page, limit: PAGE_SIZE },
    { pollingInterval: pageVisible ? 60000 : 0, refetchOnMountOrArgChange: true }
  );

  // "12 min ago" moves on without a reload.
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60000);
    return () => window.clearInterval(timer);
  }, []);

  const requests = data?.requests || [];
  const total = data?.total || 0;
  const counts = data?.counts || {};
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const switchTab = (key) => {
    setPage(1);
    setParams(key === "waiting" ? {} : { status: key }, { replace: true });
  };

  return (
    <div className="amr-page">
      <div className="amr-header">
        <div>
          <h1 className="amr-title">Money requests</h1>
          <p className="amr-subtitle">
            What technicians asked finance for from their app: parts and battery stock, sent by Fawran.
          </p>
        </div>
        <span className="amr-readonly-note">
          Read-only. Finance approves and sends them in the finance portal.
        </span>
      </div>

      <div className="amr-tabs" role="tablist" aria-label="Request status">
        {TABS.map((item) => {
          const count = item.counted ? Number(counts[item.key]) || 0 : 0;
          return (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={tab === item.key}
              className={`amr-tab${tab === item.key ? " active" : ""}`}
              onClick={() => switchTab(item.key)}
            >
              {item.label}
              {item.counted && count > 0 ? (
                <span className={`amr-tab-count${item.key === "waiting" ? " hot" : ""}`}>{count}</span>
              ) : null}
            </button>
          );
        })}
      </div>

      {error ? <p className="amr-error">{errorText(error)}</p> : null}

      <div className={`amr-card${isFetching && !isLoading ? " amr-fetching" : ""}`}>
        <div className="amr-table-wrap">
          <table className="amr-table responsive-table">
            <thead>
              <tr>
                <th>Request</th>
                <th>Technician</th>
                <th>For</th>
                <th>Note</th>
                <th>Photo</th>
                <th className="amr-num">Amount</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <tr>
                  <td colSpan={7} className="amr-empty">
                    Loading…
                  </td>
                </tr>
              ) : requests.length === 0 ? (
                <tr>
                  <td colSpan={7} className="amr-empty">
                    {error ? "—" : EMPTY[tab]}
                  </td>
                </tr>
              ) : (
                requests.map((request) => (
                  <RequestRow key={request.id} request={request} now={now} onPhoto={setPhoto} />
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {pages > 1 ? (
        <div className="amr-pager">
          <button type="button" className="amr-page-btn" disabled={page <= 1} onClick={() => setPage(page - 1)}>
            ← Previous
          </button>
          <span>
            Page {page} of {pages} · {total} request{total === 1 ? "" : "s"}
          </span>
          <button type="button" className="amr-page-btn" disabled={page >= pages} onClick={() => setPage(page + 1)}>
            Next →
          </button>
        </div>
      ) : null}

      {photo ? <PhotoViewer request={photo} onClose={() => setPhoto(null)} /> : null}
    </div>
  );
}

export default MoneyRequests;
