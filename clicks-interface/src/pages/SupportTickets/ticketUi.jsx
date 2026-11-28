import React from "react";

/** Shared by the ticket list and the ticket page. Values are the server's. */
export const TICKET_STATUSES = [
  { value: "pending", label: "Pending", bg: "#FEF4E6", color: "#B54708", border: "#FECF85" },
  { value: "in_progress", label: "In Progress", bg: "#E8F7FF", color: "#175CD3", border: "#B8E6FF" },
  { value: "resolved", label: "Resolved", bg: "#ECFDF5", color: "#067647", border: "#A6F4C5" },
  { value: "closed", label: "Closed", bg: "#F2F4F7", color: "#475467", border: "#D0D5DD" }
];

/** Where a ticket came from: the customer app saves "app", the website forms "website". */
export const TICKET_SOURCES = [
  { value: "app", label: "Customer App" },
  { value: "website", label: "Website" }
];

export function sourceLabel(source) {
  if (!source || source === "app") return "Customer App";
  return TICKET_SOURCES.find((s) => s.value === source)?.label || "Website";
}

export function StatusBadge({ status }) {
  const s = TICKET_STATUSES.find((x) => x.value === status);
  const look = s || { label: status || "Unknown", bg: "#F2F4F7", color: "#475467", border: "#D0D5DD" };
  return (
    <span
      className="ticket-status-badge"
      style={{ background: look.bg, color: look.color, border: `1px solid ${look.border}` }}
    >
      {look.label}
    </span>
  );
}

/** Short form for the narrow list column: "App" or "Website". */
export function SourceBadge({ source }) {
  const label = sourceLabel(source);
  return (
    <span className="ticket-source-badge" title={label}>
      {label === "Customer App" ? "App" : label}
    </span>
  );
}

/** "CU-000042", or the end of the id for rows from before ticket numbers. */
export function ticketRef(ticket) {
  if (!ticket) return "";
  return ticket.ticket_number || `#${String(ticket._id || ticket.id || "").slice(-8).toUpperCase()}`;
}

/** The person behind a ticket: an app customer, or a website visitor. */
export function submitterOf(ticket) {
  const c = ticket?.customer || null;
  return {
    customerId: c?.id || null,
    name: c?.name || ticket?.guest_name || "",
    phone: c?.phone_number || ticket?.guest_phone || "",
    email: c?.email || ticket?.guest_email || "",
    clientId: c?.client_id || null,
    hasAppAccount: Boolean(ticket?.has_app_account)
  };
}

/** The server's own words for a refused request, or a plain fallback. */
export function errorMessage(err, fallback) {
  if (!err) return fallback;
  if (err.status === "FETCH_ERROR" || err.status === "TIMEOUT_ERROR") {
    return "No connection to the server. Check the internet and try again.";
  }
  return err.data?.message || err.data?.error || fallback;
}

export function formatDateTime(value) {
  if (!value) return "—";
  return new Date(value).toLocaleString("en-US", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  });
}

export function formatDate(value) {
  if (!value) return "—";
  return new Date(value).toLocaleDateString("en-US", {
    day: "numeric",
    month: "short",
    year: "numeric"
  });
}
