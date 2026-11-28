import React from "react";
import "./SOSNotification.css";
import NotificationQueueNote from "./NotificationQueueNote.jsx";

function ServiceRequestNotification({
  requestData,
  onCreateJob,
  onDismiss,
  queueCount = 0,
}) {
  const customer = requestData.customer || {};
  const vehicle = requestData.vehicle || {};
  const location = requestData.location || {};
  const when =
    requestData.timing === "scheduled" && requestData.scheduled_for
      ? `Scheduled · ${new Date(requestData.scheduled_for).toLocaleString()}`
      : "Needed now";
  // The same alert is raised again when nobody has answered the booking in
  // time, or when the customer moved it to another time.
  const waitedMinutes =
    requestData.waiting_minutes ??
    (requestData.createdAt
      ? Math.max(0, Math.floor((Date.now() - new Date(requestData.createdAt).getTime()) / 60000))
      : null);
  const title = requestData.unanswered
    ? "Booking still waiting"
    : requestData.rescheduled
      ? "Booking moved to a new time"
      : "New Service Request";
  const subline = requestData.unanswered
    ? `${customer.name || "The customer"} has waited ${waitedMinutes ?? "a while"} min for a reply.`
    : requestData.rescheduled
      ? `${customer.name || "The customer"} changed the time of this booking.`
      : "";

  return (
    <div className="sos-notification-overlay">
      <div className="sos-notification-modal">
        <div className="sos-header">
          <div className="biz-job-header-titles">
            <h2 className="sos-header-title">{title}</h2>
            {subline && <span className="biz-job-header-tag">{subline}</span>}
          </div>
          <button className="sos-close-btn" type="button" onClick={onDismiss}>
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
              <path
                d="M11 1L1 11M1 1L11 11"
                stroke="#98A2B3"
                strokeWidth="1.67"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        </div>

        <div className="sos-content">
          <NotificationQueueNote queueCount={queueCount} />

          <div className="sos-section">
            <h3 className="sos-section-title">Service</h3>
            <div className="sos-info-row">
              <div className="sos-info-group">
                <span className="sos-info-label">Type</span>
                <span className="sos-info-value">
                  {requestData.service_type || "—"}
                </span>
              </div>
              <div className="sos-info-group">
                <span className="sos-info-label">When</span>
                <span className="sos-info-value">{when}</span>
              </div>
            </div>
          </div>

          <div className="sos-section">
            <h3 className="sos-section-title">Customer Information</h3>
            <div className="sos-info-row">
              <div className="sos-info-group">
                <span className="sos-info-label">Name</span>
                <span className="sos-info-value">{customer.name || "Unknown"}</span>
              </div>
              <div className="sos-info-group">
                <span className="sos-info-label">Contact Number</span>
                <span className="sos-info-value">{customer.phone || "Unknown"}</span>
              </div>
            </div>
          </div>

          <div className="sos-section">
            <h3 className="sos-section-title">Vehicle Details</h3>
            <div className="sos-info-row">
              <div className="sos-info-group">
                <span className="sos-info-label">Vehicle</span>
                <span className="sos-info-value">
                  {vehicle.make
                    ? `${vehicle.year || ""} ${vehicle.make} ${vehicle.model || ""}`.trim()
                    : "Not provided"}
                </span>
              </div>
              <div className="sos-info-group">
                <span className="sos-info-label">Plate</span>
                <span className="sos-info-value">{vehicle.plate || "—"}</span>
              </div>
            </div>
          </div>

          <div className="sos-section">
            <h3 className="sos-section-title">Location</h3>
            <span className="sos-info-value">
              {(typeof location.address === "string" && location.address) ||
                location.coordinates ||
                "Unknown"}
            </span>
          </div>

          {typeof requestData.note === "string" && requestData.note.trim() && (
            <div className="sos-section">
              <h3 className="sos-section-title">Customer note</h3>
              <span className="sos-info-value">“{requestData.note.trim()}”</span>
            </div>
          )}
        </div>

        <div className="sos-footer">
          <button
            className="sos-dismiss-btn"
            type="button"
            onClick={onDismiss}
          >
            Dismiss
          </button>
          <button
            className="sos-create-job-btn"
            type="button"
            onClick={() => onCreateJob(requestData)}
          >
            Open lead
          </button>
        </div>
      </div>
    </div>
  );
}

export default ServiceRequestNotification;
