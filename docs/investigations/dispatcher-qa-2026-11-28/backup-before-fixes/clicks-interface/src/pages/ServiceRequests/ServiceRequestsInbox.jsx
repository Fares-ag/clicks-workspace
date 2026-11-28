import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  useDeclineServiceRequestMutation,
  useGetServiceRequestsQuery,
  useLazyGetServiceRequestByIdQuery,
  useOpenOfferLeadMutation,
} from "../../store/serviceRequestApi";
import DataTable from "../../components/DataTable/DataTable.jsx";
import { canAccessPath, useAdminRole } from "../../utils/adminRoles";
import "../SOSInbox/SOSInbox.css";
import "../../components/ConfirmationModal.css";
import "./ServiceRequests.css";

const STATUS_COLORS = {
  pending: { bg: "#FEF4E6", color: "#F79009", border: "#FECF85", label: "Pending" },
  assigned: { bg: "#ECFDF5", color: "#12B76A", border: "#A6F4C5", label: "Assigned" },
  cancelled: { bg: "#F2F4F7", color: "#475467", border: "#D0D5DD", label: "Cancelled" },
  completed: { bg: "#ECFDF5", color: "#027A48", border: "#A6F4C5", label: "Completed" },
  // Free inspections offered in Customer Onboarding, not booked yet.
  awaiting_customer: { bg: "#EEF4FF", color: "#3538CD", border: "#C7D7FE", label: "Waiting for customer" },
  time_requested: { bg: "#F4F3FF", color: "#5925DC", border: "#D9D6FE", label: "Customer asked for another time" },
};

/** A free inspection offered to a customer who has not confirmed it yet. */
const isOffer = (row) => row.kind === "free_inspection_offer";

function StatusBadge({ status }) {
  const s = STATUS_COLORS[status] || STATUS_COLORS.pending;
  return (
    <span
      className="sos-status-badge"
      style={{ background: s.bg, color: s.color, border: `1px solid ${s.border}` }}
    >
      {s.label}
    </span>
  );
}

/** "12 min", "1 h 5 min": how long a booking has waited for staff. */
function waitingLabel(minutes) {
  if (minutes == null) return "";
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

/** Staff cannot take the booking: an optional reason, sent to the customer. */
function DeclineDialog({ row, onClose }) {
  const [reason, setReason] = useState("");
  const [decline, { isLoading }] = useDeclineServiceRequestMutation();
  const [error, setError] = useState("");

  async function confirm() {
    setError("");
    try {
      await decline({ id: row.service_request_id || row._id, reason: reason.trim() }).unwrap();
      onClose();
    } catch (err) {
      setError(err?.data?.error || "Could not decline this request");
    }
  }

  return (
    <div className="confirmation-modal-backdrop">
      <div className="confirmation-modal" role="dialog" aria-modal="true" aria-labelledby="sr-decline-title">
        <button className="confirmation-modal-close" onClick={onClose} aria-label="Close">
          <span className="confirmation-modal-close-x">&#10005;</span>
        </button>
        <div className="confirmation-modal-content">
          <div className="confirmation-modal-title" id="sr-decline-title">
            Decline this booking?
          </div>
          <div className="confirmation-modal-message">
            {row.customer?.name || "The customer"} booked {row.service_type}. The booking is closed
            and they get a notification saying it could not be taken.
          </div>
          <label className="sr-reason">
            <span>Reason shown to the customer (optional)</span>
            <textarea
              rows={3}
              maxLength={300}
              placeholder="For example: no technician in your area on that day"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
          {error && <p className="sr-error">{error}</p>}
          <div className="confirmation-modal-actions">
            <button className="confirmation-modal-cancel" onClick={onClose} disabled={isLoading}>
              Keep booking
            </button>
            <button className="confirmation-modal-confirm" onClick={confirm} disabled={isLoading}>
              {isLoading ? "Declining…" : "Decline booking"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** The photos a customer attached. They are fetched only when asked for. */
function PhotosDialog({ photos, loading, onClose }) {
  return (
    <div className="confirmation-modal-backdrop" onClick={onClose}>
      <div
        className="confirmation-modal sr-photos"
        role="dialog"
        aria-modal="true"
        aria-label="Photos from the customer"
        onClick={(e) => e.stopPropagation()}
      >
        <button className="confirmation-modal-close" onClick={onClose} aria-label="Close">
          <span className="confirmation-modal-close-x">&#10005;</span>
        </button>
        <div className="confirmation-modal-content">
          <div className="confirmation-modal-title">Photos from the customer</div>
          {loading && <p className="sos-customer-phone">Loading…</p>}
          {!loading && photos.length === 0 && (
            <p className="sos-customer-phone">No photos on this booking.</p>
          )}
          <div className="sr-photo-grid">
            {photos.map((src, i) => (
              <a key={src.slice(-40) + i} href={src} target="_blank" rel="noreferrer">
                <img src={src} alt={`Photo ${i + 1} from the customer`} />
              </a>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function ServiceRequestsInbox() {
  const navigate = useNavigate();
  const { role } = useAdminRole();
  const canOpenLeads = canAccessPath(role, "/leads");
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [timingFilter, setTimingFilter] = useState("");
  const [declining, setDeclining] = useState(null);
  const [photos, setPhotos] = useState(null); // null = closed
  const [loadRequest, { isFetching: loadingPhotos }] = useLazyGetServiceRequestByIdQuery();
  const [openOfferLead, { isLoading: openingOfferLead }] = useOpenOfferLeadMutation();
  const [openingOfferId, setOpeningOfferId] = useState(null);

  const { data, isLoading, refetch } = useGetServiceRequestsQuery({
    page,
    limit: 15,
    search,
    status: statusFilter || undefined,
    timing: timingFilter || undefined,
  });

  const requests = data?.requests || [];
  const total = data?.pagination?.total || 0;

  const toJobPayload = (row) => ({
    service_request_id: row.service_request_id || row._id,
    customer_id: row.customer_id,
    customer_vehicle_id: row.customer_vehicle_id,
    customer: row.customer,
    vehicle: row.vehicle,
    location: row.location,
    service_type: row.service_type,
    timing: row.timing,
    scheduled_for: row.scheduled_for,
    status: row.status,
  });

  const handleOpenLead = (row) => {
    if (row.lead_id) {
      navigate(`/leads/${row.lead_id}`);
      return;
    }
    if (row.status === "pending") {
      navigate("/leads/new", { state: { serviceRequestData: toJobPayload(row) } });
      return;
    }
    navigate("/service-requests");
  };

  const handleOpenOfferLead = async (row) => {
    if (row.lead_id) {
      navigate(`/leads/${row.lead_id}`);
      return;
    }
    const offerId = row.free_inspection_id;
    if (!offerId) return;
    setOpeningOfferId(offerId);
    try {
      const res = await openOfferLead(offerId).unwrap();
      const leadId = res?.lead?.lead_id || res?.lead?._id;
      if (leadId) {
        navigate(`/leads/${leadId}`);
        return;
      }
    } catch (err) {
      alert(err?.data?.error || err?.data?.message || "Could not open a lead for this offer");
    } finally {
      setOpeningOfferId(null);
    }
  };

  async function showPhotos(row) {
    setPhotos([]);
    try {
      const res = await loadRequest(row.service_request_id || row._id).unwrap();
      setPhotos(res?.request?.photos || []);
    } catch {
      setPhotos([]);
    }
  }

  const columns = [
    {
      title: "Request ID",
      key: "id",
      width: "9%",
      mobile: { featured: true, order: 1 },
      render: (row) =>
        isOffer(row) ? (
          <span className="sos-customer-phone">Not booked yet</span>
        ) : (
          <span className="sos-id-cell">
            #{(row.service_request_id || row._id || "").slice(-8).toUpperCase()}
          </span>
        ),
    },
    {
      title: "Service",
      key: "service",
      width: "11%",
      render: (row) => row.service_type || "—",
    },
    {
      title: "When",
      key: "timing",
      width: "14%",
      render: (row) =>
        isOffer(row) ? (
          <div className="sos-customer-cell">
            <span className="sos-customer-name">Offered time</span>
            {row.scheduled_for && (
              <span className="sos-customer-phone">{new Date(row.scheduled_for).toLocaleString()}</span>
            )}
            {row.time_passed && <span className="sr-waiting sr-waiting--late">This time has passed</span>}
            {row.status === "time_requested" && row.requested_for && (
              <span className="sr-waiting">
                Customer asks for {new Date(row.requested_for).toLocaleString()}
              </span>
            )}
          </div>
        ) : (
        <div className="sos-customer-cell">
          <span className="sos-customer-name">
            {row.timing === "scheduled" && row.scheduled_for ? "Scheduled" : "Now"}
          </span>
          {row.timing === "scheduled" && row.scheduled_for && (
            <span className="sos-customer-phone">
              {new Date(row.scheduled_for).toLocaleString()}
              {row.rescheduled_at ? " (moved by the customer)" : ""}
            </span>
          )}
          {row.waiting_minutes != null && (
            <span className={row.unanswered ? "sr-waiting sr-waiting--late" : "sr-waiting"}>
              Waiting {waitingLabel(row.waiting_minutes)}
            </span>
          )}
        </div>
        ),
    },
    {
      title: "Customer",
      key: "customer",
      width: "14%",
      mobile: { order: 2 },
      render: (row) => (
        <div className="sos-customer-cell">
          <span className="sos-customer-name">{row.customer?.name || "—"}</span>
          <span className="sos-customer-phone">{row.customer?.phone || "—"}</span>
        </div>
      ),
    },
    {
      title: "Vehicle",
      key: "vehicle",
      width: "10%",
      render: (row) =>
        row.vehicle
          ? `${row.vehicle.year || ""} ${row.vehicle.color || ""} ${row.vehicle.make || ""} ${row.vehicle.model || ""}`.trim()
          : "—",
    },
    {
      title: "Where and notes",
      key: "where",
      width: "20%",
      render: (row) =>
        isOffer(row) ? (
          <div className="sos-customer-cell sr-where">
            <span className="sos-customer-phone">The customer chooses the place when they confirm.</span>
            {row.requested_note && <span className="sr-note">Customer: “{row.requested_note}”</span>}
            {row.note && <span className="sr-note">Note to the customer: “{row.note}”</span>}
          </div>
        ) : (
        <div className="sos-customer-cell sr-where">
          <span className="sos-customer-name">
            {row.location?.address ||
              (row.location?.source === "pin" ? "Pin on the map" : "The phone's location")}
          </span>
          {row.location?.map_url && (
            <a className="sr-link" href={row.location.map_url} target="_blank" rel="noreferrer">
              Open in Maps
            </a>
          )}
          {row.note && <span className="sr-note">“{row.note}”</span>}
          {row.photo_count > 0 && (
            <button type="button" className="sr-link" onClick={() => showPhotos(row)}>
              {row.photo_count} {row.photo_count === 1 ? "photo" : "photos"}
            </button>
          )}
        </div>
        ),
    },
    {
      title: "Status",
      key: "status",
      width: "10%",
      mobile: { featured: true, order: 0 },
      render: (row) => (
        <div className="sos-customer-cell">
          <StatusBadge status={row.status} />
          {row.status === "cancelled" && row.cancel_reason && (
            <span className="sos-customer-phone">{row.cancel_reason}</span>
          )}
          {isOffer(row) && row.offered_by && (
            <span className="sos-customer-phone">Offered by {row.offered_by}</span>
          )}
        </div>
      ),
    },
    {
      title: "Actions",
      key: "actions",
      width: "12%",
      render: (row) => {
        if (isOffer(row)) {
          const busy = openingOfferLead && openingOfferId === row.free_inspection_id;
          return canOpenLeads ? (
            <div className="sr-actions">
              <button
                className="sos-action-btn"
                disabled={busy || (!row.lead_id && !row.free_inspection_id)}
                onClick={() => handleOpenOfferLead(row)}
              >
                {busy ? "Opening…" : "Open lead"}
              </button>
            </div>
          ) : (
            <span className="sos-customer-phone">Waiting for customer</span>
          );
        }
        const canOpen = row.status === "pending" || row.lead_id;
        return (
          <div className="sr-actions">
            <button
              className="sos-action-btn"
              disabled={!canOpen && row.status !== "assigned"}
              onClick={() => handleOpenLead(row)}
            >
              {row.status === "pending" || row.lead_id ? "Open lead" : "View only"}
            </button>
            {row.status === "pending" && !row.job_id && (
              <button type="button" className="sr-link sr-link--danger" onClick={() => setDeclining(row)}>
                Decline
              </button>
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
          <span className="sos-inbox-title">Service Requests</span>
          <p className="sos-inbox-subtitle">
            Non-emergency service bookings. Open the linked lead and convert to a job whether the customer
            has confirmed or not. Free inspections offered in Customer Onboarding show as “Waiting for
            customer” until they confirm; you can still open a lead from the offer.
          </p>
        </div>
        <div className="sos-inbox-filters">
          <select
            className="sos-inbox-select"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
          >
            <option value="">Pending, assigned and waiting</option>
            <option value="awaiting_customer">Waiting for customer</option>
            <option value="pending">Pending</option>
            <option value="assigned">Assigned</option>
            <option value="cancelled">Cancelled</option>
            <option value="completed">Completed</option>
          </select>
          <select
            className="sos-inbox-select"
            value={timingFilter}
            onChange={(e) => {
              setTimingFilter(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All timing</option>
            <option value="immediate">Now</option>
            <option value="scheduled">Scheduled</option>
          </select>
          <input
            className="sos-inbox-search"
            placeholder="Search name, phone, service…"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
          <button className="sos-refresh-btn" type="button" onClick={() => refetch()}>
            Refresh
          </button>
        </div>
      </div>

      <DataTable
        columns={columns}
        data={requests}
        loading={isLoading}
        hideSearch={true}
        hideFilterIcon={true}
        pagination={{
          current: page,
          total,
          pageSize: 15,
          onChange: (newPage) => setPage(newPage),
        }}
        title="Service Requests"
        hideTitle
      />

      {declining && <DeclineDialog row={declining} onClose={() => setDeclining(null)} />}
      {photos && (
        <PhotosDialog photos={photos} loading={loadingPhotos} onClose={() => setPhotos(null)} />
      )}
    </div>
  );
}

export default ServiceRequestsInbox;
