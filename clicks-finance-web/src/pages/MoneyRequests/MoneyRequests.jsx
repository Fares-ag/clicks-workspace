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
  STALE_MESSAGE,
  askedAt,
  formatDay,
  jobJoiner,
  money,
  purposeLabel,
  requestLabel,
  timeAgo,
} from "./moneyRequestUi";
import "../Settlements/Settlements.css";
import "../Money/Money.css";
import "./MoneyRequests.css";

const TABS = [
  { key: "waiting", label: "Waiting", counted: true },
  { key: "approved", label: "Approved, to send", counted: true },
  { key: "sent", label: "Sent" },
  { key: "refused", label: "Refused" },
];
const TAB_KEYS = TABS.map((tab) => tab.key);
const PAGE_SIZE = 20;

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

/** What the request is for: purpose, the job (linked) and the shop. */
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
      {request.shop ? <div className="mr-sub">{request.shop}</div> : null}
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
        {request.fawran_reference ? <div className="mr-sub">Fawran {request.fawran_reference}</div> : null}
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
        {request.job ? (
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

function RequestRow({ request, onAction, onPhoto, now }) {
  return (
    <tr>
      <td data-label="Asked">
        <div className="mr-strong mr-nowrap">{askedAt(request.created_at)}</div>
        <div className="mr-sub">{timeAgo(request.created_at, now)}</div>
      </td>
      <td data-label="Technician">
        <div className="mr-strong">{request.technician?.name || "—"}</div>
        {request.technician?.phone ? <div className="mr-sub mr-nowrap">{request.technician.phone}</div> : null}
      </td>
      <ForCell request={request} />
      <td className="mr-note" data-label="Note">
        <div>{request.note || "—"}</div>
        {request.finance_note ? <div className="mr-sub">Your note: {request.finance_note}</div> : null}
      </td>
      <td data-label="Photo">
        {request.has_photo ? (
          <button
            type="button"
            className="mr-photo-btn"
            aria-label={`Open the photo of ${requestLabel(request)}`}
            onClick={() => onPhoto(request)}
          >
            <PhotoIcon />
          </button>
        ) : (
          <span className="mr-none">None</span>
        )}
      </td>
      <AmountCell request={request} />
      <OutcomeCell request={request} onAction={onAction} />
    </tr>
  );
}

function MoneyRequests() {
  const [params, setParams] = useSearchParams();
  const asked = params.get("status");
  const tab = TAB_KEYS.includes(asked) ? asked : "waiting";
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

  const switchTab = (key) => {
    setPage(1);
    setNotice(null);
    setParams(key === "waiting" ? {} : { status: key }, { replace: true });
  };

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

  return (
    <div className="money-page mr-page">
      <div className="money-header">
        <div>
          <h1 className="money-title">Money requests</h1>
          <p className="money-subtitle">
            Technicians ask from their app. Approve, then mark as sent after the Fawran transfer.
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

      <div className={`money-card mr-card${isFetching && !isLoading ? " mr-fetching" : ""}`}>
        <div className="money-table-wrap">
          <table className="money-table mr-table">
            <thead>
              <tr>
                <th>Asked</th>
                <th>Technician</th>
                <th>For</th>
                <th>Note</th>
                <th>Photo</th>
                <th className="num">Amount</th>
                <th>{lastHeader || <span className="mr-visually-hidden">Actions</span>}</th>
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <tr>
                  <td colSpan={7} className="money-empty">
                    Loading…
                  </td>
                </tr>
              ) : requests.length === 0 ? (
                <tr>
                  <td colSpan={7} className="money-empty">
                    {EMPTY[tab]}
                  </td>
                </tr>
              ) : (
                requests.map((request) => (
                  <RequestRow
                    key={request.id}
                    request={request}
                    now={now}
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

      {dialog?.kind === "approve" && <ApproveDialog request={dialog.request} onClose={closeDialog} />}
      {dialog?.kind === "refuse" && <RefuseDialog request={dialog.request} onClose={closeDialog} />}
      {dialog?.kind === "sent" && <SentDialog request={dialog.request} onClose={closeDialog} />}
      {photo && <PhotoDialog request={photo} onClose={() => setPhoto(null)} />}
    </div>
  );
}

export default MoneyRequests;
