import React, { useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import {
  useGetLeadByIdQuery,
  useUpdateLeadMutation,
  useMarkLeadLostMutation,
} from "../../store/leadApi";
import { currentMarket, marketPlace } from "../../utils/market";
import { CarMoveTag, InsurerTag } from "../../components/InsurerCover.jsx";
import { CustomerCalls } from "../../components/PhoneCalls.jsx";
import "../SOSInbox/SOSInbox.css";
import "../JobManagement/AddNewJob.css";

/** A time on the market's clock (Qatar), whatever the browser's clock is. */
function formatMarketWhen(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("en-GB", {
    timeZone: currentMarket().timezone || "Asia/Qatar",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

const STATUS_OPTIONS = [
  { value: "new", label: "New" },
  { value: "contacted", label: "Contacted" },
  { value: "qualified", label: "Qualified" },
];

function LeadDetails() {
  const { id } = useParams();
  const navigate = useNavigate();
  // Set by Add New Lead when the caller already has an open lead.
  const possibleDuplicate = useLocation().state?.possibleDuplicate || null;
  const { data, isLoading, refetch } = useGetLeadByIdQuery(id);
  const [updateLead, { isLoading: updating }] = useUpdateLeadMutation();
  const [markLost, { isLoading: markingLost }] = useMarkLeadLostMutation();
  const [lostReason, setLostReason] = useState("");
  const [showLostForm, setShowLostForm] = useState(false);

  const lead = data?.lead;
  const isOpen = lead && ["new", "contacted", "qualified"].includes(lead.status);
  // Lost leads can still be converted (customer came back) — kept separate from
  // isOpen so the pipeline select and Mark Lost stay hidden.
  const isLost = lead && lead.status === "lost";

  const handleStatusChange = async (status) => {
    try {
      await updateLead({ id, status }).unwrap();
      refetch();
    } catch (err) {
      alert(err?.data?.message || "Failed to update status");
    }
  };

  const handleMarkLost = async () => {
    if (!lostReason.trim()) {
      alert("Please enter a reason");
      return;
    }
    try {
      await markLost({ id, lost_reason: lostReason.trim() }).unwrap();
      setShowLostForm(false);
      refetch();
    } catch (err) {
      alert(err?.data?.message || "Failed to mark lead lost");
    }
  };

  if (isLoading) {
    return <div className="sos-inbox-container">Loading lead…</div>;
  }
  if (!lead) {
    return <div className="sos-inbox-container">Lead not found</div>;
  }

  const sourceName =
    typeof lead.source === "object"
      ? lead.source.mainSourceName
      : lead.source;

  return (
    <div className="add-new-job-container">
      <div className="add-new-job-header">
        <button
          type="button"
          className="add-new-job-back"
          onClick={() => navigate("/leads")}
        >
          <img src="/icons/long-arrow-left.svg" alt="Back" />
        </button>
        <h1 className="add-new-job-title">Lead #{String(lead.lead_id || id).slice(-8).toUpperCase()}</h1>
      </div>

      {possibleDuplicate && possibleDuplicate.lead_id !== id && (
        <div
          className="add-new-job-card"
          role="status"
          style={{ marginBottom: 16, borderLeft: "4px solid #F79009", background: "#FFFAEB" }}
        >
          <p style={{ margin: 0 }}>
            <strong>This caller may already be logged.</strong> An open lead for{" "}
            {possibleDuplicate.clientMobileNumber} exists: {possibleDuplicate.clientName}
            {possibleDuplicate.inquiry ? `, “${possibleDuplicate.inquiry}”` : ""}
            {possibleDuplicate.createdAt ? `, received ${formatMarketWhen(possibleDuplicate.createdAt)}` : ""}.{" "}
            <button
              type="button"
              className="sos-action-btn"
              onClick={() => navigate(`/leads/${possibleDuplicate.lead_id}`)}
            >
              Open that lead
            </button>
          </p>
        </div>
      )}

      <div className="add-new-job-card" style={{ marginBottom: 24 }}>
        <div className="add-new-job-section">
          <h2 className="add-new-job-section-title">Summary</h2>
          <p><strong>Status:</strong> {lead.status}</p>
          <p><strong>Customer:</strong> {lead.clientName} — {lead.clientMobileNumber}</p>
          {lead.clientEmail && <p><strong>Email:</strong> {lead.clientEmail}</p>}
          <p><strong>Inquiry:</strong> {lead.inquiry}</p>
          {lead.internalNotes && (
            <p><strong>Internal notes:</strong> {lead.internalNotes}</p>
          )}
          <p><strong>Source:</strong> {sourceName}{lead.subSource ? ` / ${lead.subSource}` : ""}</p>
          {lead.dealerMove && (
            <p>
              <strong>Car move:</strong> <CarMoveTag move={lead.dealerMove} /> not a breakdown, the owner is not charged
            </p>
          )}
          {lead.insurer?.insurer_id && (
            <p>
              <strong>Insurer:</strong> <InsurerTag insurer={lead.insurer} />{" "}
              {[
                lead.insurer.policyNumber ? `Policy ${lead.insurer.policyNumber}` : null,
                lead.insurer.claimNumber ? `Claim ${lead.insurer.claimNumber}` : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          )}
          {lead.location && <p><strong>Location:</strong> {lead.location}</p>}
          {lead.location_label && (
            <p><strong>Address for the technician:</strong> {lead.location_label}</p>
          )}
          {lead.customer_note && (
            <p><strong>Note for the technician:</strong> {lead.customer_note}</p>
          )}
          {lead.preferredDateTime && (
            <p>
              <strong>Preferred time:</strong> {formatMarketWhen(lead.preferredDateTime)} ({marketPlace()} time)
            </p>
          )}
          {(lead.vehicleMake || lead.vehicleModel || lead.licensePlate) && (
            <p>
              <strong>Vehicle:</strong>{" "}
              {[lead.vehicleYear, lead.vehicleMake, lead.vehicleModel, lead.licensePlate]
                .filter(Boolean)
                .join(" ")}
            </p>
          )}
          {lead.serviceType && (
            <p>
              <strong>Service type:</strong> {lead.serviceType}
              {lead.suggestedJobType && lead.suggestedJobType !== lead.serviceType
                ? ` (becomes a ${lead.suggestedJobType} job)`
                : ""}
            </p>
          )}
          {lead.status === "converted" && lead.job_id && (
            <p>
              <strong>Job:</strong>{" "}
              <button
                type="button"
                className="sos-action-btn"
                onClick={() => navigate(`/jobs/${lead.job_id}`)}
              >
                View job
              </button>
            </p>
          )}
          {lead.status === "lost" && lead.lost_reason && (
            <p><strong>Lost reason:</strong> {lead.lost_reason}</p>
          )}
        </div>
      </div>

      <CustomerCalls kind="lead" id={id} />

      {isOpen && (
        <div className="add-new-job-actions" style={{ marginBottom: 24, gap: 12 }}>
          <label>Pipeline status</label>
          <select
            className="sos-inbox-select"
            value={lead.status}
            onChange={(e) => handleStatusChange(e.target.value)}
            disabled={updating}
          >
            {STATUS_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="add-new-job-cancel"
            onClick={() => navigate(`/leads/${id}/edit`)}
          >
            Edit lead
          </button>
          <button
            type="button"
            className="add-new-job-submit"
            onClick={() => navigate(`/leads/${id}/convert`)}
          >
            Convert to Job
          </button>
          <button
            type="button"
            className="add-new-job-cancel"
            onClick={() => setShowLostForm((v) => !v)}
          >
            Mark Lost
          </button>
        </div>
      )}

      {isLost && (
        <div className="add-new-job-actions" style={{ marginBottom: 24, gap: 12 }}>
          <span style={{ color: "#667085", fontSize: 13 }}>
            Lost lead — converting creates a job and reopens it.
          </span>
          <button
            type="button"
            className="add-new-job-cancel"
            onClick={() => navigate(`/leads/${id}/edit`)}
          >
            Edit lead
          </button>
          <button
            type="button"
            className="add-new-job-submit"
            onClick={() => navigate(`/leads/${id}/convert`)}
          >
            Convert to Job
          </button>
        </div>
      )}

      {showLostForm && isOpen && (
        <div className="add-new-job-card" style={{ marginBottom: 24 }}>
          <div className="add-new-job-field">
            <label>Lost reason*</label>
            <input
              type="text"
              value={lostReason}
              onChange={(e) => setLostReason(e.target.value)}
              placeholder="e.g. price, no answer, competitor"
            />
          </div>
          <button
            type="button"
            className="add-new-job-submit"
            disabled={markingLost}
            onClick={handleMarkLost}
          >
            Confirm Lost
          </button>
        </div>
      )}
    </div>
  );
}

export default LeadDetails;
