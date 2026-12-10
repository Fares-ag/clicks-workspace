import React, { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import PrimaryButton from "../../components/PrimaryButton.jsx";
import {
  useGetMoneyRequestCountsQuery,
  useListMoneyRequestsQuery,
} from "../../store/moneyRequestsApi";
import { playChime, useSoundOn } from "../../utils/requestChime";
import { ApproveDialog, PhotoDialog, RefuseDialog, SentDialog } from "./MoneyRequestDialogs.jsx";
import {
  JOB_COST_PURPOSES,
  PURPOSE_LABELS,
  STALE_MESSAGE,
  TRANSFER_METHODS,
  askedAt,
  formatDay,
  jobJoiner,
  money,
  purposeLabel,
  requestLabel,
  timeAgo,
  todayKey,
  transferMethodLabel,
} from "./moneyRequestUi";
import "../Settlements/Settlements.css";
import "../Money/Money.css";
import "./MoneyRequests.css";

// `sum` names the money each tab adds up: what was asked, what is approved
// to send, what was sent.
const TABS = [
  { key: "waiting", label: "Waiting", counted: true, noun: "waiting", sum: "asked" },
  { key: "approved", label: "Approved, to send", counted: true, noun: "approved", sum: "to send" },
  { key: "sent", label: "Sent", noun: "sent", sum: "sent" },
  { key: "refused", label: "Refused", noun: "refused or cancelled", sum: "asked" },
];
const TAB_KEYS = TABS.map((tab) => tab.key);
const PAGE_SIZE = 20;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
/**
 * Filters on every tab (owner, 5 Dec 2026), kept in the address so a filtered
 * list can be shared. from/to are the day the request was asked, on every tab:
 * the Sent tab filtered by the day sent until 9 Dec 2026, when the owner
 * asked for the request date there too. method is the Sent tab's.
 */
const FILTER_KEYS = ["q", "purpose", "from", "to", "method"];
/** Kept when changing tab: they mean the same on every tab. */
const SHARED_FILTER_KEYS = ["q", "purpose", "from", "to"];
const METHOD_KEYS = TRANSFER_METHODS.map((method) => method.value);

const EMPTY = {
  waiting: "No requests waiting. New ones appear here with a sound.",
  approved: "Nothing approved and waiting to be sent.",
  sent: "No requests sent yet.",
  refused: "No refused or cancelled requests.",
};

function SoundIcon({ on }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M11 5L6 9H2v6h4l5 4V5z" />
      {on ? <path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14" /> : <path d="M22 9l-6 6M16 9l6 6" />}
    </svg>
  );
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

/** What the request is for: purpose and the job (linked). The vendor has its own column. */
function ForCell({ request }) {
  return (
    <td data-label="For" className="mr-for">
      <div className="mr-strong">
        {purposeLabel(request)}
        {request.job?.id ? (
          <>
            {jobJoiner(request)}
            <Link to={`/jobs/${request.job.id}`} className="money-link mr-nowrap">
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
      <td data-label="Vendor" className="mr-vendor">
        {request.shop ? (
          <>
            <div className="mr-strong">{request.shop}</div>
            <div className="mr-sub">Typed by the technician</div>
          </>
        ) : (
          <span className="mr-none">—</span>
        )}
      </td>
    );
  }
  return (
    <td data-label="Vendor" className="mr-vendor">
      <div className="mr-strong">{vendor.name || "—"}</div>
      {vendor.name_ar ? (
        <div className="mr-sub mr-vendor-ar" dir="rtl" lang="ar">
          {vendor.name_ar}
        </div>
      ) : null}
      <dl className="mr-vendor-facts">
        <div>
          <dt>Phone</dt>
          <dd className={vendor.phone ? "mr-nowrap" : "mr-vendor-missing"}>{vendor.phone || "Not set"}</dd>
        </div>
        <div>
          <dt>Transfer</dt>
          <dd className={vendor.transfer_details ? "" : "mr-vendor-missing"}>
            {vendor.transfer_details || "Not set"}
          </dd>
        </div>
      </dl>
    </td>
  );
}

function AmountCell({ request }) {
  const { currency, status } = request;
  if (status === "sent") {
    return (
      <td className="mr-amount" data-label="Amount">
        <strong>{money(request.amount_sent ?? request.amount_approved, currency)}</strong>
        {request.amount_sent !== request.amount_requested ? (
          <div className="mr-sub">asked {money(request.amount_requested, currency)}</div>
        ) : null}
      </td>
    );
  }
  if (status === "approved") {
    return (
      <td className="mr-amount" data-label="Amount">
        <strong>{money(request.amount_approved, currency)}</strong>
        {request.amount_approved !== request.amount_requested ? (
          <div className="mr-sub">asked {money(request.amount_requested, currency)}</div>
        ) : null}
      </td>
    );
  }
  return (
    <td className="mr-amount" data-label="Amount">
      <strong>{money(request.amount_requested, currency)}</strong>
    </td>
  );
}

/** The last column: buttons for open requests, the outcome for closed ones. */
function OutcomeCell({ request, onAction }) {
  if (request.status === "waiting" || request.status === "approved") {
    return (
      <td className="mr-action-cell">
        <div className="mr-actions">
          <button type="button" className="vendor-action-btn" onClick={() => onAction("refuse", request)}>
            Refuse
          </button>
          {request.status === "waiting" ? (
            <PrimaryButton height="32px" style={{ minWidth: 0, padding: "0 14px" }} onClick={() => onAction("approve", request)}>
              Approve
            </PrimaryButton>
          ) : (
            <PrimaryButton height="32px" style={{ minWidth: 0, padding: "0 14px" }} onClick={() => onAction("sent", request)}>
              Mark as sent
            </PrimaryButton>
          )}
        </div>
        {request.status === "approved" && request.approved_by_name ? (
          <div className="mr-sub mr-right">
            Approved by {request.approved_by_name}
            {request.approved_at ? `, ${timeAgo(request.approved_at)}` : ""}
          </div>
        ) : null}
      </td>
    );
  }

  if (request.status === "sent") {
    return (
      <td className="mr-outcome" data-label="Sent">
        <div className="mr-strong">{request.sent_date ? formatDay(request.sent_date) : "Sent"}</div>
        {request.sent_by_name ? <div className="mr-sub">Sent by {request.sent_by_name}</div> : null}
        <div className="mr-sub">
          {request.settlement?.id ? (
            <Link to={`/settlements/${request.settlement.id}`} className="money-link">
              Settlement {request.settlement.number}
            </Link>
          ) : (
            "Goes into the next settlement"
          )}
        </div>
        {request.job && JOB_COST_PURPOSES.includes(request.purpose) ? (
          <div className={`mr-sub${request.job_cost_added ? " mr-ok" : " mr-warn"}`}>
            {request.job_cost_added ? "Added to job costs" : request.job_cost_note || "Not added to job costs"}
          </div>
        ) : null}
      </td>
    );
  }

  if (request.status === "cancelled") {
    return (
      <td className="mr-outcome" data-label="Outcome">
        <span className="mr-pill mr-pill--grey">Cancelled by technician</span>
        {request.cancelled_at ? <div className="mr-sub">{timeAgo(request.cancelled_at)}</div> : null}
      </td>
    );
  }

  return (
    <td className="mr-outcome" data-label="Outcome">
      <span className="mr-pill mr-pill--red">Refused</span>
      {request.refused_reason ? <div className="mr-reason">{request.refused_reason}</div> : null}
      {request.refused_by_name ? <div className="mr-sub">by {request.refused_by_name}</div> : null}
    </td>
  );
}

/** How the money went (owner, 5 Dec 2026), and the transfer's reference. */
function MethodCell({ request }) {
  return (
    <td className="mr-method" data-label="Method">
      <span className={`mr-method-pill mr-method-pill--${request.transfer_method || "fawran"}`}>
        {transferMethodLabel(request)}
      </span>
      {request.fawran_reference ? (
        <div className="mr-sub mr-nowrap">Ref {request.fawran_reference}</div>
      ) : null}
    </td>
  );
}

/** The payment batch typed when approving (owner, 9 Dec 2026). */
function BatchCell({ request }) {
  return (
    <td className="mr-batch" data-label="Batch number">
      {request.batch_number ? (
        <span className="mr-strong mr-nowrap">{request.batch_number}</span>
      ) : (
        <span className="mr-none">—</span>
      )}
    </td>
  );
}

function RequestRow({ request, onAction, onPhoto, now, showMethod, showBatch }) {
  const asked = askedAt(request.created_at);
  return (
    <tr>
      <td data-label="Asked on">
        <div className="mr-strong mr-nowrap">{asked.date}</div>
        <div className="mr-sub mr-nowrap">
          {asked.time}
          {asked.time ? " · " : ""}
          {timeAgo(request.created_at, now)}
        </div>
        {request.number ? <div className="mr-sub mr-nowrap">{requestLabel(request)}</div> : null}
      </td>
      <td data-label="Technician">
        <div className="mr-strong">{request.technician?.name || "—"}</div>
        {request.technician?.phone ? <div className="mr-sub mr-nowrap">{request.technician.phone}</div> : null}
      </td>
      <ForCell request={request} />
      <VendorCell request={request} />
      <td className="mr-note" data-label="Note">
        <div>{request.note || "—"}</div>
        {request.finance_note ? <div className="mr-sub">Your note: {request.finance_note}</div> : null}
        {/* The photo opens from here: its own column cost the table a
            laptop screen's width once the vendor was added (9 Dec 2026). */}
        {request.has_photo ? (
          <button
            type="button"
            className="mr-photo-link"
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
      <OutcomeCell request={request} onAction={onAction} />
    </tr>
  );
}

/**
 * The list's filters, on every tab (owner, 3 Dec 2026 on the Sent tab; 5 Dec
 * on all of them). The days are the day the request was asked, on every tab
 * (owner, 9 Dec 2026); the transfer method only means something once sent.
 */
function ListFilters({
  tab,
  searchText,
  onSearchText,
  purpose,
  from,
  to,
  method,
  onChange,
  onClear,
  active,
}) {
  const today = todayKey();
  const onSent = tab === "sent";
  return (
    <div className="mr-filters" role="search" aria-label={`Filter ${TABS.find((t) => t.key === tab)?.noun || ""} requests`}>
      <div className="mr-filter mr-filter--search">
        <label className="mr-filter-label" htmlFor="mr-filter-search">
          Search
        </label>
        <input
          id="mr-filter-search"
          type="search"
          className="mr-filter-input"
          placeholder={
            tab === "waiting"
              ? "Technician, vendor, job or MR number"
              : onSent
                ? "Technician, vendor, job, batch or reference"
                : "Technician, vendor, job, batch or MR number"
          }
          value={searchText}
          maxLength={64}
          onChange={(event) => onSearchText(event.target.value)}
        />
      </div>
      <div className="mr-filter">
        <label className="mr-filter-label" htmlFor="mr-filter-purpose">
          For
        </label>
        <select
          id="mr-filter-purpose"
          className="mr-filter-input"
          value={purpose}
          onChange={(event) => onChange({ purpose: event.target.value })}
        >
          <option value="">Everything</option>
          {Object.entries(PURPOSE_LABELS).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </div>
      {onSent ? (
        <div className="mr-filter">
          <label className="mr-filter-label" htmlFor="mr-filter-method">
            Method
          </label>
          <select
            id="mr-filter-method"
            className="mr-filter-input"
            value={method}
            onChange={(event) => onChange({ method: event.target.value })}
          >
            <option value="">Every method</option>
            {TRANSFER_METHODS.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      <div className="mr-filter">
        <label className="mr-filter-label" htmlFor="mr-filter-from">
          Asked from
        </label>
        <input
          id="mr-filter-from"
          type="date"
          className="mr-filter-input"
          value={from}
          max={to || today}
          onChange={(event) => onChange({ from: event.target.value })}
        />
      </div>
      <div className="mr-filter">
        <label className="mr-filter-label" htmlFor="mr-filter-to">
          Asked to
        </label>
        <input
          id="mr-filter-to"
          type="date"
          className="mr-filter-input"
          value={to}
          min={from || undefined}
          max={today}
          onChange={(event) => onChange({ to: event.target.value })}
        />
      </div>
      <button type="button" className="mr-filter-clear" disabled={!active} onClick={onClear}>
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
  const cards = [
    {
      key: "waiting",
      label: "Waiting for approval",
      value: money(waiting.amount),
      lines: [
        `${waiting.count} request${waiting.count === 1 ? "" : "s"}`,
        waiting.count && waitedFor ? `Oldest waiting ${waitedFor}` : "",
      ],
      tone: waiting.count ? "amber" : "",
    },
    {
      key: "approved",
      label: "Approved, to send",
      value: money(approved.amount),
      lines: [`${approved.count} request${approved.count === 1 ? "" : "s"}`],
      tone: approved.count ? "blue" : "",
    },
    {
      key: "sent",
      label: `Sent in ${monthName(sent.month)}`,
      value: money(sent.month_amount),
      lines: [
        `${sent.month_count} request${sent.month_count === 1 ? "" : "s"}`,
        `${money(sent.amount)} sent in all`,
      ],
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
    <div className="mr-summary-cards" aria-label="Summary">
      {cards.map((card) => (
        <button
          key={card.key}
          type="button"
          className={`mr-summary-card${card.tone ? ` mr-summary-card--${card.tone}` : ""}${tab === card.key ? " active" : ""}`}
          aria-pressed={tab === card.key}
          onClick={() => onOpen(card.key)}
        >
          <span className="mr-summary-label">{card.label}</span>
          <strong className="mr-summary-value">{card.value}</strong>
          {card.lines.filter(Boolean).map((line) => (
            <span key={line} className="mr-summary-line">
              {line}
            </span>
          ))}
        </button>
      ))}
    </div>
  );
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
  const from = DAY_RE.test(params.get("from") || "") ? params.get("from") : "";
  const to = DAY_RE.test(params.get("to") || "") ? params.get("to") : "";
  const method = onSent && METHOD_KEYS.includes(params.get("method")) ? params.get("method") : "";
  const [searchText, setSearchText] = useState(q);
  const [typedSearch, setTypedSearch] = useState(q.trim());
  const filtering = Boolean(q || purpose || from || to || method);
  const [page, setPage] = useState(1);
  const [dialog, setDialog] = useState(null);
  const [photo, setPhoto] = useState(null);
  const [notice, setNotice] = useState(null);
  const [soundOn, setSoundOn] = useSoundOn();
  const [now, setNow] = useState(() => Date.now());

  // The Refused tab lists refused and cancelled together (one server list).
  const main = useListMoneyRequestsQuery({
    status: tab === "refused" ? "refused,cancelled" : tab,
    page,
    limit: PAGE_SIZE,
    search: q,
    purpose,
    askedFrom: from,
    askedTo: to,
    method,
  });

  // The menu polls the counts; a change there means the list is out of date.
  const { data: liveCounts } = useGetMoneyRequestCountsQuery();
  const seenCounts = useRef(null);
  useEffect(() => {
    if (!liveCounts) return;
    const key = `${liveCounts.waiting}|${liveCounts.approved}|${liveCounts.latest_waiting_at || ""}`;
    if (seenCounts.current !== null && seenCounts.current !== key) main.refetch();
    seenCounts.current = key;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveCounts]);

  // "12 min ago" moves on without a reload.
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60000);
    return () => window.clearInterval(timer);
  }, []);

  const requests = main.data?.requests || [];
  const total = main.data?.total || 0;
  const counts = main.data?.counts;
  const { isLoading, isFetching, error } = main;

  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const tabCounts = counts || liveCounts || {};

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

  // The search box waits for a pause in typing.
  useEffect(() => {
    const timer = window.setTimeout(() => setTypedSearch(searchText.trim()), 400);
    return () => window.clearTimeout(timer);
  }, [searchText]);

  // Then it goes into the address (and so to the server).
  useEffect(() => {
    if (typedSearch === q) return;
    changeFilters({ q: typedSearch });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [typedSearch]);

  // Back and forward in the browser bring their own search with them.
  useEffect(() => {
    if (q !== typedSearch) setSearchText(q);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const refreshList = () => main.refetch();

  const closeDialog = (result) => {
    setDialog(null);
    if (!result) return;
    if (result.stale) {
      setNotice({ kind: "error", text: STALE_MESSAGE });
      refreshList();
      return;
    }
    if (result.message) setNotice({ kind: "ok", text: result.message });
  };

  const toggleSound = () => {
    const next = !soundOn;
    setSoundOn(next);
    // Turning it on plays the sound once: the person hears what to listen for,
    // and the click lets the browser play it later.
    if (next) playChime();
  };

  const lastHeader = tab === "sent" ? "Sent" : tab === "refused" ? "Outcome" : "";
  // Nothing waiting has a batch yet: it is typed when approving.
  const showBatch = tab !== "waiting";
  const columnCount = 7 + (showBatch ? 1 : 0) + (onSent ? 1 : 0);

  return (
    <div className="money-page mr-page">
      <div className="money-header">
        <div>
          <h1 className="money-title">Money requests</h1>
          <p className="money-subtitle">
            Technicians ask from their app. Approve, then mark as sent once the money is transferred.
          </p>
        </div>
        <button
          type="button"
          className="settlement-secondary-btn mr-sound-btn"
          aria-pressed={soundOn}
          onClick={toggleSound}
          title={soundOn ? "A sound plays when a new request arrives" : "No sound for new requests"}
        >
          <SoundIcon on={soundOn} />
          {soundOn ? "Sound on" : "Sound off"}
        </button>
      </div>

      <SummaryCards
        summary={main.data?.summary}
        tab={tab}
        now={now}
        onOpen={(key) => {
          if (key !== tab) switchTab(key);
        }}
      />

      <div className="mr-tabs" role="tablist" aria-label="Request status">
        {TABS.map((item) => {
          const count = item.counted ? Number(tabCounts[item.key]) || 0 : 0;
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
              {item.counted && count > 0 ? (
                <span className={`mr-tab-count${item.key === "waiting" ? " hot" : ""}`}>{count}</span>
              ) : null}
            </button>
          );
        })}
      </div>

      {notice ? (
        <div className={`mr-notice ${notice.kind}`} role="status">
          <span>{notice.text}</span>
          <button type="button" className="mr-notice-close" aria-label="Dismiss" onClick={() => setNotice(null)}>
            ×
          </button>
        </div>
      ) : null}
      {error ? (
        <p className="money-error">{error?.data?.message || "Could not load the requests. Try again."}</p>
      ) : null}

      <ListFilters
        tab={tab}
        searchText={searchText}
        onSearchText={setSearchText}
        purpose={purpose}
        from={from}
        to={to}
        method={method}
        onChange={changeFilters}
        onClear={clearFilters}
        active={filtering || Boolean(searchText.trim())}
      />
      {main.data && !error ? (
        <p className="mr-sent-summary" aria-live="polite">
          <strong>
            {total} request{total === 1 ? "" : "s"}
          </strong>
          {filtering ? (total === 1 ? " matches" : " match") : ` ${tabInfo.noun}`}
          {typeof main.data.amount_total === "number" ? (
            <>
              {" · "}
              <strong className="mr-num">{money(main.data.amount_total)}</strong> {tabInfo.sum}
            </>
          ) : null}
        </p>
      ) : null}

      <div className={`money-card mr-card${isFetching && !isLoading ? " mr-fetching" : ""}`}>
        <div className="money-table-wrap">
          <table className="money-table mr-table">
            <thead>
              <tr>
                <th>Asked on</th>
                <th>Technician</th>
                <th>For</th>
                <th>Vendor</th>
                <th>Note</th>
                <th className="num">Amount</th>
                {showBatch ? <th>Batch #</th> : null}
                {onSent ? <th>Method</th> : null}
                <th className={lastHeader ? undefined : "mr-action-head"}>
                  {lastHeader || <span className="mr-visually-hidden">Actions</span>}
                </th>
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <tr>
                  <td colSpan={columnCount} className="money-empty">
                    Loading…
                  </td>
                </tr>
              ) : requests.length === 0 ? (
                <tr>
                  <td colSpan={columnCount} className="money-empty">
                    {filtering ? (
                      <>
                        No {tabInfo.noun} requests match these filters.{" "}
                        <button type="button" className="mr-link-btn" onClick={clearFilters}>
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
                    showMethod={onSent}
                    showBatch={showBatch}
                    onAction={(kind, row) => {
                      setNotice(null);
                      setDialog({ kind, request: row });
                    }}
                    onPhoto={setPhoto}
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
            Page {page} of {pages} · {total} request{total === 1 ? "" : "s"}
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

      {dialog?.kind === "approve" && <ApproveDialog request={dialog.request} onClose={closeDialog} />}
      {dialog?.kind === "refuse" && <RefuseDialog request={dialog.request} onClose={closeDialog} />}
      {dialog?.kind === "sent" && <SentDialog request={dialog.request} onClose={closeDialog} />}
      {photo && <PhotoDialog request={photo} onClose={() => setPhoto(null)} />}
    </div>
  );
}

export default MoneyRequests;
