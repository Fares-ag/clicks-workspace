import React, { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useSelector } from "react-redux";
import { message, Popconfirm } from "antd";
import {
  sosErrorMessage,
  useGetSOSRequestsQuery,
  useClaimSOSMutation,
  useClaimNextSOSMutation,
  useCloseSOSMutation,
  useReleaseSOSMutation,
  useScheduleSOSMutation,
  useTakeoverSOSMutation,
} from "../../store/sosApi";
import { useDebouncedValue } from "../../hooks/useDebouncedValue";
import { usePageVisible } from "../../hooks/usePageVisible";
import DataTable from "../../components/DataTable/DataTable.jsx";
import { formatCancelReason } from "../../utils/cancelReasonLabels.js";
import { getJobStatusLabel, JOB_STATUS_LABELS } from "../../utils/jobStatusLabels";
import { isFullAdmin, useAdminRole } from "../../utils/adminRoles";
import { curShort } from "../../utils/market";
import "../../components/ConfirmationModal.css";
import "./SOSInbox.css";

const STATUS_COLORS = {
  pending: { bg: "#FEF4E6", color: "#F79009", border: "#FECF85", label: "Pending" },
  in_call: { bg: "#E8F7FF", color: "#0D6EFD", border: "#B8E6FF", label: "In Call" },
  expired: { bg: "#FEF3F2", color: "#D92D20", border: "#FECDCA", label: "Expired" },
  accepted: { bg: "#ECFDF5", color: "#12B76A", border: "#A6F4C5", label: "Accepted" },
  cancelled: { bg: "#F2F4F7", color: "#475467", border: "#D0D5DD", label: "Cancelled" },
  completed: { bg: "#ECFDF5", color: "#027A48", border: "#A6F4C5", label: "Completed" },
  scheduled: { bg: "#EEF4FF", color: "#3538CD", border: "#C7D7FE", label: "Booked for later" },
  not_a_job: { bg: "#F2F4F7", color: "#475467", border: "#D0D5DD", label: "Not a job" },
  assigned: { bg: "#F4F3FF", color: "#5925DC", border: "#D9D6FE" },
  en_route: { bg: "#EFF8FF", color: "#175CD3", border: "#B2DDFF" },
  arrived: { bg: "#F0F9FF", color: "#026AA2", border: "#B9E6FE" },
  in_progress: { bg: "#FFF6ED", color: "#C4320A", border: "#FDDCAB" },
};

const FILTERS = ["", "pending", "in_call", "expired", "accepted", "scheduled", "not_a_job", "cancelled", "completed"];

const AGE_WARN_SECONDS = 2 * 60;
const AGE_URGENT_SECONDS = 5 * 60;
/** The queue is read again this often while the page is on screen. */
const POLL_MS = 20 * 1000;

function displayStatus(row) {
  return row.display_status || row.job_status || row.status;
}

function StatusBadge({ status }) {
  const s = STATUS_COLORS[status] || STATUS_COLORS.pending;
  const label = JOB_STATUS_LABELS[status]
    ? getJobStatusLabel(status)
    : s.label || getJobStatusLabel(status);
  return (
    <span
      className="sos-status-badge"
      style={{ background: s.bg, color: s.color, border: `1px solid ${s.border}` }}
    >
      {label}
    </span>
  );
}

function ageSecondsFor(row, nowMs) {
  if (row.createdAt) {
    return Math.max(0, Math.round((nowMs - new Date(row.createdAt).getTime()) / 1000));
  }
  return Number.isFinite(row.age_seconds) ? row.age_seconds : 0;
}

function formatAge(seconds) {
  const s = Math.max(0, seconds || 0);
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, "0")}`;
}

function EscalationBadge({ level }) {
  const n = Number(level) || 0;
  if (n < 1) return null;
  return <span className={`sos-escalation-badge sos-escalation-badge--l${n}`}>L{n}</span>;
}

function isOpen(row) {
  return (row.status === "pending" || row.status === "in_call") && !row.job_id;
}

/** The local time `datetime-local` wants, a minute from now. */
function minScheduleValue() {
  const d = new Date(Date.now() + 60 * 1000);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Close as not a job, or book for later. */
function OutcomeDialog({ row, kind, onClose }) {
  const [reason, setReason] = useState("");
  const [serviceType, setServiceType] = useState(row.service_type || "");
  const [when, setWhen] = useState("");
  const [error, setError] = useState("");
  const [closeSOS, { isLoading: closing }] = useCloseSOSMutation();
  const [scheduleSOS, { isLoading: scheduling }] = useScheduleSOSMutation();
  const busy = closing || scheduling;
  const isClose = kind === "close";
  const ready = isClose ? reason.trim().length > 0 : Boolean(when);
  const sosId = row.sos_id || row._id;

  async function confirm() {
    setError("");
    try {
      if (isClose) {
        await closeSOS({ id: sosId, reason: reason.trim() }).unwrap();
        message.success("SOS closed. The customer has been told.");
      } else {
        await scheduleSOS({
          id: sosId,
          service_type: serviceType.trim() || "Roadside service",
          scheduled_for: new Date(when).toISOString(),
          customer_vehicle_id: row.customer_vehicle_id || undefined,
        }).unwrap();
        message.success("Booked for later. The customer has been told.");
      }
      onClose();
    } catch (err) {
      setError(sosErrorMessage(err));
    }
  }

  return (
    <div className="confirmation-modal-backdrop">
      <div className="confirmation-modal" role="dialog" aria-modal="true" aria-labelledby="sos-outcome-title">
        <button className="confirmation-modal-close" onClick={onClose} aria-label="Close">
          <span className="confirmation-modal-close-x">&#10005;</span>
        </button>
        <div className="confirmation-modal-content">
          <div className="confirmation-modal-title" id="sos-outcome-title">
            {isClose ? "Close this SOS: not a job?" : "Book this SOS for later?"}
          </div>
          <div className="confirmation-modal-message">
            {row.customer?.name || "The customer"}
            {isClose
              ? " is told the SOS was closed, with the reason below. Use it for a duplicate, a prank, or a problem solved on the phone."
              : " is told the time. The SOS is closed and a booking is made."}
          </div>
          {isClose ? (
            <label className="sos-outcome-field">
              <span>Reason the customer will see</span>
              <textarea
                rows={3}
                maxLength={300}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </label>
          ) : (
            <>
              <label className="sos-outcome-field">
                <span>Service</span>
                <input
                  value={serviceType}
                  placeholder="Roadside service"
                  onChange={(e) => setServiceType(e.target.value)}
                />
              </label>
              <label className="sos-outcome-field">
                <span>When</span>
                <input
                  type="datetime-local"
                  min={minScheduleValue()}
                  value={when}
                  onChange={(e) => setWhen(e.target.value)}
                />
              </label>
            </>
          )}
          {error && <p className="sos-outcome-error">{error}</p>}
          <div className="confirmation-modal-actions">
            <button className="confirmation-modal-cancel" onClick={onClose} disabled={busy}>
              Back
            </button>
            <button className="confirmation-modal-confirm" onClick={confirm} disabled={busy || !ready}>
              {busy ? "Saving…" : isClose ? "Close SOS" : "Book it"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function SOSInbox() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const urlStatus = searchParams.get("status");
  const myId = useSelector((s) => String(s.auth?.user?._id || s.auth?.user?.id || ""));
  const { role } = useAdminRole();
  const fullAdmin = isFullAdmin(role);
  const visible = usePageVisible();
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState("");
  const debouncedSearch = useDebouncedValue(searchInput, 400);
  const [statusFilter, setStatusFilter] = useState(() =>
    urlStatus != null && FILTERS.includes(urlStatus) ? urlStatus : "pending"
  );
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [outcome, setOutcome] = useState(null); // { row, kind }
  const [claimSOS, { isLoading: claiming }] = useClaimSOSMutation();
  const [claimNextSOS, { isLoading: claimingNext }] = useClaimNextSOSMutation();
  const [releaseSOS, { isLoading: releasing }] = useReleaseSOSMutation();
  const [takeoverSOS, { isLoading: takingOver }] = useTakeoverSOSMutation();
  const busy = claiming || claimingNext || releasing || takingOver;
  const openQueue = statusFilter === "pending" || statusFilter === "in_call";

  // A bell row opens the inbox on the filter that holds it.
  useEffect(() => {
    if (urlStatus != null && FILTERS.includes(urlStatus)) {
      setStatusFilter(urlStatus);
      setPage(1);
    }
  }, [urlStatus]);

  const { data, isLoading, isFetching, refetch } = useGetSOSRequestsQuery(
    {
      page,
      limit: 15,
      search: debouncedSearch,
      status: statusFilter || undefined,
      sort: openQueue ? "oldest" : undefined,
    },
    // Read again every 20 s while on screen: the live connection can miss an
    // event (a deploy, a Wi-Fi drop), and the list must not stay wrong.
    { pollingInterval: visible ? POLL_MS : 0 }
  );

  // Back on the tab: read at once instead of waiting for the next poll.
  // (Only the tab coming back triggers it, not the first render.)
  const wasVisibleRef = useRef(visible);
  useEffect(() => {
    if (visible && !wasVisibleRef.current) refetch();
    wasVisibleRef.current = visible;
  }, [visible, refetch]);

  const requests = data?.requests || [];
  const total = data?.pagination?.total || 0;
  const queue = data?.queue || { pending: 0, in_call: 0 };
  const oncallConfigured = data?.ops?.oncall_configured !== false;

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const toJobPayload = (row) => ({
    sos_id: row.sos_id || row._id,
    customer_id: row.customer_id,
    customer_vehicle_id: row.customer_vehicle_id,
    customer: row.customer,
    vehicle: row.vehicle,
    location: row.location,
    expires_at: row.expires_at,
    status: row.status,
    skip_vehicle: row.skip_vehicle ?? !row.customer_vehicle_id,
    service_type: row.service_type,
    outstanding_balance: row.outstanding_balance || 0,
  });

  const goToJob = (row) => {
    navigate("/jobs/new", { state: { sosData: toJobPayload(row) } });
  };

  const handleCreateJob = async (row) => {
    if (!isOpen(row)) {
      message.warning("This SOS can no longer be converted to a job.");
      return;
    }
    try {
      await claimSOS(row.sos_id || row._id).unwrap();
      goToJob(row);
    } catch (err) {
      message.error(sosErrorMessage(err, "Failed to claim SOS"));
      refetch();
    }
  };

  const handleTakeNext = async () => {
    try {
      const result = await claimNextSOS().unwrap();
      if (result?.request) {
        goToJob(result.request);
      }
    } catch (err) {
      message.error(sosErrorMessage(err, "Failed to claim SOS"));
      refetch();
    }
  };

  const handleRelease = async (row) => {
    try {
      await releaseSOS(row.sos_id || row._id).unwrap();
      message.success("Handed back. Every dispatcher has been alerted.");
    } catch (err) {
      message.error(sosErrorMessage(err, "Could not hand the SOS back"));
      refetch();
    }
  };

  const handleTakeover = async (row) => {
    try {
      await takeoverSOS(row.sos_id || row._id).unwrap();
      message.success("You hold this SOS now.");
    } catch (err) {
      message.error(sosErrorMessage(err, "Could not take the SOS over"));
      refetch();
    }
  };

  const setFilter = (value) => {
    setStatusFilter(value);
    setPage(1);
  };

  const columns = [
    {
      title: "SOS ID",
      key: "sosId",
      width: "10%",
      mobile: { featured: true, order: 1 },
      render: (row) => (
        <span className="sos-id-cell">
          #{(row.sos_id || row._id || "").slice(-8).toUpperCase()}
        </span>
      ),
    },
    {
      title: "Customer",
      key: "customer",
      width: "15%",
      mobile: { order: 2 },
      render: (row) => (
        <div className="sos-customer-cell">
          <span className="sos-customer-name">{row.customer?.name || "—"}</span>
          <span className="sos-customer-phone">{row.customer?.phone || "—"}</span>
          {Number(row.outstanding_balance) > 0 && (
            <span className="sos-balance-chip">
              Owes {curShort()} {Number(row.outstanding_balance).toLocaleString()}
            </span>
          )}
        </div>
      ),
    },
    {
      title: "Vehicle",
      key: "vehicle",
      width: "14%",
      render: (row) =>
        row.vehicle
          ? `${row.vehicle.year || ""} ${row.vehicle.color || ""} ${row.vehicle.make || ""} ${row.vehicle.model || ""}`.trim()
          : "—",
    },
    {
      title: "Status",
      key: "status",
      width: "14%",
      mobile: { featured: true, order: 0 },
      render: (row) => {
        const holder = row.claimed_by;
        const holderLabel =
          row.status === "in_call" && holder
            ? String(holder.id) === myId
              ? "With you"
              : `With ${holder.name || "another dispatcher"}`
            : "";
        return (
          <span className="sos-status-stack">
            <StatusBadge status={displayStatus(row)} />
            <EscalationBadge level={row.escalation_level} />
            {holderLabel && <span className="sos-holder">{holderLabel}</span>}
          </span>
        );
      },
    },
    {
      title: "Age",
      key: "age",
      width: "8%",
      mobile: { featured: true, order: 3 },
      render: (row) => {
        const age = ageSecondsFor(row, nowMs);
        const urgent = age >= AGE_URGENT_SECONDS;
        const warn = age >= AGE_WARN_SECONDS;
        return (
          <span
            className={`sos-age-badge${urgent ? " sos-age-badge--urgent" : warn ? " sos-age-badge--warn" : ""}`}
          >
            {formatAge(age)}
          </span>
        );
      },
    },
    {
      title: "Reason",
      key: "cancelReason",
      width: "11%",
      render: (row) => {
        if (row.status === "cancelled") {
          return (
            <span className="sos-cancel-reason" title={row.cancel_reason || ""}>
              {formatCancelReason(row.cancel_reason)}
            </span>
          );
        }
        if (row.status === "not_a_job" && row.outcome_reason) {
          return (
            <span className="sos-cancel-reason" title={row.outcome_reason}>
              {row.outcome_reason}
            </span>
          );
        }
        return "—";
      },
    },
    {
      title: "Updated",
      key: "time",
      width: "10%",
      render: (row) => {
        const t = row.updatedAt || row.expires_at;
        return t ? new Date(t).toLocaleString() : "—";
      },
    },
    {
      title: "Actions",
      key: "actions",
      width: "18%",
      render: (row) => {
        if (!isOpen(row)) {
          return (
            <button className="sos-action-btn" disabled>
              View only
            </button>
          );
        }
        const holderId = row.claimed_by?.id ? String(row.claimed_by.id) : "";
        const mine = holderId && holderId === myId;
        const someoneElse = holderId && !mine;
        if (someoneElse) {
          return fullAdmin ? (
            <Popconfirm
              title="Take this SOS over?"
              description={`${row.claimed_by?.name || "The dispatcher"} will lose it.`}
              okText="Take over"
              onConfirm={() => handleTakeover(row)}
            >
              <button className="sos-action-btn" disabled={busy}>
                Take over
              </button>
            </Popconfirm>
          ) : (
            <span className="sos-holder">Being handled</span>
          );
        }
        return (
          <div className="sos-row-actions">
            <button
              className="sos-action-btn"
              disabled={busy}
              onClick={() => handleCreateJob(row)}
            >
              Create job
            </button>
            <button
              type="button"
              className="sos-link-btn"
              disabled={busy}
              onClick={() => setOutcome({ row, kind: "close" })}
            >
              Not a job
            </button>
            <button
              type="button"
              className="sos-link-btn"
              disabled={busy}
              onClick={() => setOutcome({ row, kind: "schedule" })}
            >
              Schedule
            </button>
            {mine && (
              <Popconfirm
                title="Hand this SOS back to the queue?"
                description="Every dispatcher is alerted again."
                okText="Hand back"
                onConfirm={() => handleRelease(row)}
              >
                <button type="button" className="sos-link-btn" disabled={busy}>
                  Release
                </button>
              </Popconfirm>
            )}
          </div>
        );
      },
    },
  ];

  return (
    <div className="sos-inbox-container">
      <div className="sos-inbox-header-row">
        <div>
          <span className="sos-inbox-title">SOS Inbox</span>
          <p className="sos-inbox-subtitle">
            {openQueue
              ? "Live queue, oldest first. Take the next unclaimed request — do not cherry-pick."
              : "Full register of emergency requests, including cancelled and completed."}
          </p>
        </div>
        <div className="sos-inbox-filters">
          <div className="sos-queue-chips" role="group" aria-label="Open SOS counts">
            <button
              type="button"
              className={`sos-queue-chip${statusFilter === "pending" ? " is-active" : ""}`}
              onClick={() => setFilter("pending")}
            >
              Pending {queue.pending ?? 0}
            </button>
            <button
              type="button"
              className={`sos-queue-chip${statusFilter === "in_call" ? " is-active" : ""}`}
              onClick={() => setFilter("in_call")}
            >
              In call {queue.in_call ?? 0}
            </button>
          </div>
          <select
            className="sos-inbox-select"
            value={statusFilter}
            onChange={(e) => setFilter(e.target.value)}
          >
            <option value="">All requests</option>
            <option value="pending">Pending</option>
            <option value="in_call">In Call</option>
            <option value="expired">Expired</option>
            <option value="accepted">Accepted</option>
            <option value="scheduled">Booked for later</option>
            <option value="not_a_job">Not a job</option>
            <option value="cancelled">Cancelled</option>
            <option value="completed">Completed</option>
          </select>
          <input
            className="sos-inbox-search"
            placeholder="Search name, phone, plate…"
            value={searchInput}
            onChange={(e) => {
              setSearchInput(e.target.value);
              setPage(1);
            }}
          />
          <div className="sos-inbox-actions">
            <button
              className="sos-action-btn"
              type="button"
              disabled={busy || (queue.pending || 0) < 1}
              onClick={handleTakeNext}
            >
              {claimingNext ? "Claiming…" : "Take next oldest"}
            </button>
            <button className="sos-refresh-btn sos-action-btn--ghost" type="button" onClick={() => refetch()}>
              Refresh
            </button>
          </div>
        </div>
      </div>

      {data?.ops && !oncallConfigured ? (
        <div className="sos-oncall-banner" role="status">
          Level-2 SMS has nowhere to go. Set on-call phones in Ops Settings (or ONCALL_PHONE)
          so a surge pages a real number, not only logged-in admins.
        </div>
      ) : null}

      <DataTable
        columns={columns}
        data={requests}
        loading={isLoading && !data}
        fetching={isFetching && !!data}
        hideSearch={true}
        hideFilterIcon={true}
        pagination={{
          current: page,
          total,
          pageSize: 15,
          onChange: (newPage) => setPage(newPage),
        }}
        title="SOS Requests"
        hideTitle
        getRowClassName={(row) => {
          if (row.status !== "pending" && row.status !== "in_call") return "";
          const age = ageSecondsFor(row, nowMs);
          if (age >= AGE_URGENT_SECONDS) return "sos-row sos-row--urgent";
          if (age >= AGE_WARN_SECONDS) return "sos-row sos-row--warn";
          return "sos-row";
        }}
      />

      {outcome && (
        <OutcomeDialog
          row={outcome.row}
          kind={outcome.kind}
          onClose={() => {
            setOutcome(null);
            refetch();
          }}
        />
      )}
    </div>
  );
}

export default SOSInbox;
