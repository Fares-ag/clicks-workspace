import React, { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  useGetAdminMoneyRequestsQuery,
  useLazyGetAdminMoneyRequestPhotoQuery,
} from "../../store/financeApi";
import { usePageVisible } from "../../hooks/usePageVisible";
import { useDebouncedValue } from "../../hooks/useDebouncedValue";
import { currentMarket } from "../../utils/market";
import {
  ApproveDialog,
  RefuseDialog,
  STALE_MESSAGE,
  SentDialog,
  TRANSFER_METHODS,
  money,
  requestLabel,
  transferMethodLabel,
} from "./MoneyRequestDialogs.jsx";
import "./MoneyRequests.css";

/**
 * Technicians' money requests, as the finance portal lists them. Full admins
 * can approve, refuse and mark them sent here too (owner, 3 Dec 2026: "admin
 * should also have a functionality for money requests"); until then only
 * finance could (owner, 1 Dec 2026).
 */

// `noun` names the tab's requests in the count line; `sum` names the money
// it adds up: what was asked, what is approved to send, what was sent.
const TABS = [
  { key: "waiting", label: "Waiting", counted: true, noun: "waiting", sum: "asked" },
  { key: "approved", label: "Approved, to send", counted: true, noun: "approved", sum: "to send" },
  { key: "sent", label: "Sent", noun: "sent", sum: "sent" },
  { key: "refused", label: "Refused", noun: "refused or cancelled", sum: "asked" },
];
const TAB_KEYS = TABS.map((tab) => tab.key);
const PAGE_SIZE = 20;

const EMPTY = {
  waiting: "No requests waiting.",
  approved: "Nothing approved and waiting to be sent.",
  sent: "No requests sent yet.",
  refused: "No refused or cancelled requests.",
};

const PURPOSE_LABELS = { job_part: "Parts", battery_stock: "Battery refill" };
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
/**
 * Filters on every tab, as on the finance portal (owner, 20 Dec 2026: "the
 * filters that are there should also be in admin"; they were on the Sent tab
 * only). Kept in the address so a filtered list can be shared. from/to are the
 * day the request was asked, on every tab: they were the day sent until
 * 9 Dec 2026, when the owner asked for the request date instead. method is the
 * Sent tab's.
 */
const FILTER_KEYS = ["q", "purpose", "method", "from", "to"];
/** Kept when changing tab: they mean the same on every tab. */
const SHARED_FILTER_KEYS = ["q", "purpose", "from", "to"];
const METHOD_KEYS = TRANSFER_METHODS.map((item) => item.value);

function purposeLabel(request) {
  return request?.purpose_label || PURPOSE_LABELS[request?.purpose] || "Purchase";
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

/** What the request is for: purpose and the job (linked). The vendor has its own column. */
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
    </td>
  );
}

/**
 * Where the money is spent: the vendor the technician picked, with the phone
 * and transfer details finance keeps for it (owner, 9 Dec 2026). A request
 * from an older app has only the shop's name as the technician typed it.
 */
function VendorCell({ request }) {
  const vendor = request.vendor;
  if (!vendor) {
    return (
      <td data-label="Vendor" className="amr-vendor">
        {request.shop ? (
          <>
            <div className="amr-strong">{request.shop}</div>
            <div className="amr-sub">Typed by the technician</div>
          </>
        ) : (
          <span className="amr-none">—</span>
        )}
      </td>
    );
  }
  return (
    <td data-label="Vendor" className="amr-vendor">
      <div className="amr-strong">{vendor.name || "—"}</div>
      {vendor.name_ar ? (
        <div className="amr-sub amr-vendor-ar" dir="rtl" lang="ar">
          {vendor.name_ar}
        </div>
      ) : null}
      <dl className="amr-vendor-facts">
        <div>
          <dt>Phone</dt>
          <dd className={vendor.phone ? "amr-nowrap" : "amr-vendor-missing"}>{vendor.phone || "Not set"}</dd>
        </div>
        <div>
          <dt>Transfer</dt>
          <dd className={vendor.transfer_details ? "" : "amr-vendor-missing"}>
            {vendor.transfer_details || "Not set"}
          </dd>
        </div>
      </dl>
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

/** Where the request stands, and who moved it (finance, or an admin). */
function StatusCell({ request, now }) {
  if (request.status === "waiting") {
    return (
      <td className="amr-status" data-label="Status">
        <span className="amr-pill amr-pill--amber">Waiting</span>
        <div className="amr-sub">for {timeAgo(request.created_at, now).replace(" ago", "") || "a moment"}</div>
      </td>
    );
  }
  if (request.status === "approved") {
    return (
      <td className="amr-status" data-label="Status">
        <span className="amr-pill amr-pill--blue">Approved</span>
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
      <td className="amr-status" data-label="Status">
        <span className="amr-pill amr-pill--green">
          Sent{request.sent_date ? ` ${formatDay(request.sent_date)}` : ""}
        </span>
        {request.sent_by_name ? <div className="amr-sub">by {request.sent_by_name}</div> : null}
        <div className="amr-sub">
          {request.settlement?.number ? `In settlement ${request.settlement.number}` : "Goes into the next settlement"}
        </div>
        {request.job && request.purpose === "job_part" ? (
          <div className={`amr-sub${request.job_cost_added ? " amr-ok" : " amr-warn"}`}>
            {request.job_cost_added ? "Added to the job's costs" : request.job_cost_note || "Not added to the job's costs"}
          </div>
        ) : null}
      </td>
    );
  }
  if (request.status === "cancelled") {
    return (
      <td className="amr-status" data-label="Status">
        <span className="amr-pill amr-pill--grey">Cancelled by the technician</span>
        {request.cancelled_at ? <div className="amr-sub">{timeAgo(request.cancelled_at, now)}</div> : null}
      </td>
    );
  }
  return (
    <td className="amr-status" data-label="Status">
      <span className="amr-pill amr-pill--red">Refused</span>
      {request.refused_reason ? <div className="amr-reason">{request.refused_reason}</div> : null}
      {request.refused_by_name ? <div className="amr-sub">by {request.refused_by_name}</div> : null}
    </td>
  );
}

/** Buttons for an open request: refuse, and approve or mark as sent. */
function ActionCell({ request, onAction }) {
  if (request.status !== "waiting" && request.status !== "approved") return <td className="amr-action-cell" />;
  return (
    <td className="amr-action-cell" data-label="Action">
      <div className="amr-actions">
        <button type="button" className="amr-act-btn amr-act-btn--ghost" onClick={() => onAction("refuse", request)}>
          Refuse
        </button>
        {request.status === "waiting" ? (
          <button type="button" className="amr-act-btn" onClick={() => onAction("approve", request)}>
            Approve
          </button>
        ) : (
          <button type="button" className="amr-act-btn" onClick={() => onAction("sent", request)}>
            Mark as sent
          </button>
        )}
      </div>
    </td>
  );
}

/** How the money went (owner, 5 Dec 2026), and the transfer's reference. */
function MethodCell({ request }) {
  return (
    <td data-label="Method">
      <span className={`amr-method-pill amr-method-pill--${request.transfer_method || "fawran"}`}>
        {transferMethodLabel(request)}
      </span>
      {request.fawran_reference ? <div className="amr-sub amr-nowrap">Ref {request.fawran_reference}</div> : null}
    </td>
  );
}

/** The payment batch typed when approving (owner, 9 Dec 2026). */
function BatchCell({ request }) {
  return (
    <td data-label="Batch number">
      {request.batch_number ? (
        <span className="amr-strong amr-nowrap">{request.batch_number}</span>
      ) : (
        <span className="amr-none">—</span>
      )}
    </td>
  );
}

function RequestRow({ request, onPhoto, onAction, withActions, showMethod, showBatch, now }) {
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
      <VendorCell request={request} />
      <td className="amr-note" data-label="Note">
        <div>{request.note || "—"}</div>
        {request.finance_note ? <div className="amr-sub">Note to technician: {request.finance_note}</div> : null}
        {/* The photo opens from here: its own column cost the table a
            laptop screen's width once the vendor was added (9 Dec 2026). */}
        {request.has_photo ? (
          <button
            type="button"
            className="amr-photo-link"
            aria-label={`Open the photo of ${requestLabel(request)}`}
            onClick={() => onPhoto(request)}
          >
            <PhotoIcon />
            Photo
          </button>
        ) : null}
      </td>
      <AmountCell request={request} />
      {showBatch ? <BatchCell request={request} /> : null}
      {showMethod ? <MethodCell request={request} /> : null}
      <StatusCell request={request} now={now} />
      {withActions ? <ActionCell request={request} onAction={onAction} /> : null}
    </tr>
  );
}

/**
 * The list's filters, on every tab (owner, 3 Dec 2026 on the Sent tab; 20 Dec
 * on all of them, as the finance portal has). The days are the day asked; the
 * transfer method only means something once sent.
 */
function ListFilters({
  tab,
  searchText,
  onSearchText,
  purpose,
  method,
  from,
  to,
  today,
  onChange,
  onClear,
  active,
}) {
  return (
    <div
      className="amr-filters"
      role="search"
      aria-label={`Filter ${TABS.find((item) => item.key === tab)?.noun || ""} requests`}
    >
      <div className="amr-filter amr-filter--search">
        <label htmlFor="amr-filter-search">Search</label>
        <input
          id="amr-filter-search"
          type="search"
          placeholder={
            // Nothing waiting has a batch yet: it is typed when approving.
            tab === "waiting"
              ? "MR number, job, vendor, technician name or phone"
              : "MR number, job, batch, vendor, technician name or phone"
          }
          value={searchText}
          maxLength={64}
          onChange={(event) => onSearchText(event.target.value)}
        />
      </div>
      <div className="amr-filter">
        <label htmlFor="amr-filter-purpose">For</label>
        <select id="amr-filter-purpose" value={purpose} onChange={(event) => onChange({ purpose: event.target.value })}>
          <option value="">Everything</option>
          {Object.entries(PURPOSE_LABELS).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </div>
      {tab === "sent" ? (
        <div className="amr-filter">
          <label htmlFor="amr-filter-method">Method</label>
          <select id="amr-filter-method" value={method} onChange={(event) => onChange({ method: event.target.value })}>
            <option value="">Any method</option>
            {TRANSFER_METHODS.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      <div className="amr-filter">
        <label htmlFor="amr-filter-from">Asked from</label>
        <input
          id="amr-filter-from"
          type="date"
          value={from}
          max={to || today}
          onChange={(event) => onChange({ from: event.target.value })}
        />
      </div>
      <div className="amr-filter">
        <label htmlFor="amr-filter-to">Asked to</label>
        <input
          id="amr-filter-to"
          type="date"
          value={to}
          min={from || undefined}
          max={today}
          onChange={(event) => onChange({ to: event.target.value })}
        />
      </div>
      <button type="button" className="amr-act-btn amr-act-btn--ghost amr-filter-clear" disabled={!active} onClick={onClear}>
        Clear
      </button>
    </div>
  );
}

/** "2026-12" → "December". */
function monthName(month) {
  const at = new Date(`${month || ""}-01T00:00:00Z`);
  if (Number.isNaN(at.getTime())) return "this month";
  return at.toLocaleDateString("en-GB", { month: "long", timeZone: "UTC" });
}

/**
 * The cards above the tabs (owner, 5 Dec 2026: "there should also be summary
 * cards"): every request, whatever the filters. A card opens its tab.
 */
function SummaryCards({ summary, tab, onOpen, now }) {
  if (!summary) return null;
  const { waiting, approved, sent, refused } = summary;
  const waitedFor = waiting.oldest_at ? timeAgo(waiting.oldest_at, now).replace(" ago", "") : "";
  const plural = (n) => `${n} request${n === 1 ? "" : "s"}`;
  const cards = [
    {
      key: "waiting",
      label: "Waiting for approval",
      value: money(waiting.amount),
      lines: [plural(waiting.count), waiting.count && waitedFor ? `Oldest waiting ${waitedFor}` : ""],
      tone: waiting.count ? "amber" : "",
    },
    {
      key: "approved",
      label: "Approved, to send",
      value: money(approved.amount),
      lines: [plural(approved.count)],
      tone: approved.count ? "blue" : "",
    },
    {
      key: "sent",
      label: `Sent in ${monthName(sent.month)}`,
      value: money(sent.month_amount),
      lines: [plural(sent.month_count), `${money(sent.amount)} sent in all`],
      tone: "green",
    },
    {
      key: "refused",
      label: "Refused or cancelled",
      value: String(refused.count),
      lines: [refused.cancelled ? `${refused.cancelled} cancelled by the technician` : "None cancelled"],
      tone: "",
    },
  ];
  return (
    <div className="amr-summary-cards" aria-label="Summary">
      {cards.map((card) => (
        <button
          key={card.key}
          type="button"
          className={`amr-summary-card${card.tone ? ` amr-summary-card--${card.tone}` : ""}${tab === card.key ? " active" : ""}`}
          aria-pressed={tab === card.key}
          onClick={() => onOpen(card.key)}
        >
          <span className="amr-summary-label">{card.label}</span>
          <strong className="amr-summary-value">{card.value}</strong>
          {card.lines.filter(Boolean).map((line) => (
            <span key={line} className="amr-summary-line">
              {line}
            </span>
          ))}
        </button>
      ))}
    </div>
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
  const tabInfo = TABS.find((item) => item.key === tab);
  const onSent = tab === "sent";
  // Filters: search is typed (sent after a pause), the rest go at once.
  const q = params.get("q") || "";
  const purpose = PURPOSE_LABELS[params.get("purpose")] ? params.get("purpose") : "";
  const method = onSent && METHOD_KEYS.includes(params.get("method")) ? params.get("method") : "";
  const from = DAY_RE.test(params.get("from") || "") ? params.get("from") : "";
  const to = DAY_RE.test(params.get("to") || "") ? params.get("to") : "";
  const [searchText, setSearchText] = useState(q);
  const typedSearch = useDebouncedValue(searchText.trim(), 400);
  const filtering = Boolean(q || purpose || method || from || to);
  const [page, setPage] = useState(1);
  const [photo, setPhoto] = useState(null);
  const [dialog, setDialog] = useState(null);
  const [notice, setNotice] = useState(null);
  const [now, setNow] = useState(() => Date.now());
  const pageVisible = usePageVisible();

  // The Refused tab lists refused and cancelled together (one server list).
  const { data, isLoading, isFetching, error, refetch } = useGetAdminMoneyRequestsQuery(
    {
      status: tab === "refused" ? "refused,cancelled" : tab,
      page,
      limit: PAGE_SIZE,
      // The days are the day asked (the server's asked_from / asked_to).
      search: q,
      purpose,
      askedFrom: from,
      askedTo: to,
      ...(onSent ? { method } : {}),
    },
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
  // Open requests can be acted on: those two tabs get the Action column.
  const withActions = tab === "waiting" || tab === "approved";
  // Nothing waiting has a batch yet: it is typed when approving.
  const showBatch = tab !== "waiting";
  const columns = 7 + (withActions || onSent ? 1 : 0) + (showBatch ? 1 : 0);

  // The search, "For" and the days asked stay when the tab changes (they mean
  // the same on every tab); the method does not: it is the Sent tab's.
  const switchTab = (key) => {
    setPage(1);
    setNotice(null);
    const next = new URLSearchParams();
    if (key !== "waiting") next.set("status", key);
    for (const name of SHARED_FILTER_KEYS) {
      const value = params.get(name);
      if (value) next.set(name, value);
    }
    setParams(next, { replace: true });
  };

  const changeFilters = (changes) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    setPage(1);
    setParams(next, { replace: true });
  };

  const clearFilters = () => {
    setSearchText("");
    const next = new URLSearchParams(params);
    FILTER_KEYS.forEach((key) => next.delete(key));
    setPage(1);
    setParams(next, { replace: true });
  };

  // The search box goes into the address once typing pauses.
  useEffect(() => {
    if (typedSearch === q) return;
    changeFilters({ q: typedSearch });
  }, [typedSearch]);

  // Back and forward in the browser bring their own search with them.
  useEffect(() => {
    if (q !== typedSearch) setSearchText(q);
  }, [q]);

  const closeDialog = (result) => {
    setDialog(null);
    if (!result) return;
    if (result.stale) {
      setNotice({ kind: "error", text: STALE_MESSAGE });
      refetch();
      return;
    }
    if (result.message) setNotice({ kind: "ok", text: result.message });
  };

  return (
    <div className="amr-page">
      <div className="amr-header">
        <div>
          <h1 className="amr-title">Money requests</h1>
          <p className="amr-subtitle">
            What technicians asked for in their app: parts and battery refills, sent by Fawran, bank transfer or cash.
          </p>
        </div>
        <span className="amr-readonly-note">
          Finance sees the same list in the finance portal. Whoever acts first, the other sees it.
        </span>
      </div>

      <SummaryCards
        summary={data?.summary}
        tab={tab}
        now={now}
        onOpen={(key) => {
          if (key !== tab) switchTab(key);
        }}
      />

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
      {notice ? (
        <p className={notice.kind === "ok" ? "amr-notice" : "amr-error"} role="status">
          {notice.text}
          <button type="button" className="amr-notice-close" aria-label="Dismiss" onClick={() => setNotice(null)}>
            ×
          </button>
        </p>
      ) : null}

      <ListFilters
        tab={tab}
        searchText={searchText}
        onSearchText={setSearchText}
        purpose={purpose}
        method={method}
        from={from}
        to={to}
        today={dayKey(new Date())}
        onChange={changeFilters}
        onClear={clearFilters}
        active={filtering || Boolean(searchText.trim())}
      />
      {data && !error ? (
        <p className="amr-sent-summary" aria-live="polite">
          <strong>
            {total} request{total === 1 ? "" : "s"}
          </strong>
          {filtering ? (total === 1 ? " matches" : " match") : ` ${tabInfo.noun}`}
          {typeof data.amount_total === "number" ? (
            <>
              {" · "}
              <strong className="amr-num">{money(data.amount_total, currentMarket().currency)}</strong> {tabInfo.sum}
            </>
          ) : null}
        </p>
      ) : null}

      <div className={`amr-card${isFetching && !isLoading ? " amr-fetching" : ""}`}>
        <div className="amr-table-wrap">
          <table className="amr-table responsive-table">
            <thead>
              <tr>
                <th>Request</th>
                <th>Technician</th>
                <th>For</th>
                <th>Vendor</th>
                <th>Note</th>
                <th className="amr-num">Amount</th>
                {showBatch ? <th>Batch #</th> : null}
                {onSent ? <th>Method</th> : null}
                <th>Status</th>
                {withActions ? <th className="amr-action-head">Action</th> : null}
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <tr>
                  <td colSpan={columns} className="amr-empty">
                    Loading…
                  </td>
                </tr>
              ) : requests.length === 0 ? (
                <tr>
                  <td colSpan={columns} className="amr-empty">
                    {error ? (
                      "—"
                    ) : filtering ? (
                      <>
                        No {tabInfo.noun} requests match these filters.{" "}
                        <button type="button" className="amr-link-btn" onClick={clearFilters}>
                          Clear the filters
                        </button>
                      </>
                    ) : (
                      EMPTY[tab]
                    )}
                  </td>
                </tr>
              ) : (
                requests.map((request) => (
                  <RequestRow
                    key={request.id}
                    request={request}
                    now={now}
                    onPhoto={setPhoto}
                    withActions={withActions}
                    showMethod={onSent}
                    showBatch={showBatch}
                    onAction={(kind, row) => {
                      setNotice(null);
                      setDialog({ kind, request: row });
                    }}
                  />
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
      {dialog?.kind === "approve" ? <ApproveDialog request={dialog.request} onClose={closeDialog} /> : null}
      {dialog?.kind === "refuse" ? <RefuseDialog request={dialog.request} onClose={closeDialog} /> : null}
      {dialog?.kind === "sent" ? <SentDialog request={dialog.request} onClose={closeDialog} /> : null}
    </div>
  );
}

export default MoneyRequests;
