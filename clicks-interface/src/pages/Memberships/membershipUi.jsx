import React from "react";

export const MEMBERSHIP_STATUS = {
  active: { label: "Active", tone: "success" },
  pending_payment: { label: "Pending payment", tone: "pending" },
  expired: { label: "Expired", tone: "muted" },
  cancelled: { label: "Cancelled", tone: "danger" },
  paid_duplicate: { label: "Paid duplicate", tone: "warning" },
};

export const MEMBERSHIP_FILTERS = [
  { value: "active", label: "Active" },
  { value: "pending_payment", label: "Pending payment" },
  { value: "expired", label: "Expired" },
  { value: "cancelled", label: "Cancelled" },
  { value: "paid_duplicate", label: "Paid duplicate" },
  { value: "", label: "All" },
];

/** How a membership came about (7 Dec 2026: technicians sell packages too). */
export const SOURCE_FILTERS = [
  { value: "", label: "Every way" },
  { value: "app", label: "Customer app" },
  { value: "technician", label: "Sold by technician" },
  { value: "admin", label: "Given by admin" },
];

const FAWRAN_STATUS = {
  waiting: "Waiting for finance",
  confirmed: "Received",
  rejected: "Not received",
};

/** "Customer app", "Given by admin", or the technician who sold it. */
export function soldThrough(row) {
  if (row?.source === "technician") return row.sale?.sold_by_name || "Technician";
  if (row?.source === "admin") return "Given by admin";
  return "Customer app";
}

/** For a technician's sale: how it was paid ("Cash", "Fawran · waiting for finance"). */
export function saleMethodLine(sale) {
  if (!sale) return "";
  const method = sale.method_label || sale.method || "";
  if (sale.method === "fawran" && FAWRAN_STATUS[sale.finance_status]) {
    return `${method} · ${FAWRAN_STATUS[sale.finance_status].toLowerCase()}`;
  }
  return method;
}

/** The Qatar (market) month a membership was made in, "2026-12". */
export function monthOf(raw, timeZone = "Asia/Qatar") {
  const d = raw ? new Date(raw) : null;
  if (!d || Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-CA", { timeZone, year: "numeric", month: "2-digit" }).slice(0, 7);
}

export function MembershipStatusBadge({ status }) {
  const s = MEMBERSHIP_STATUS[status] || { label: status || "—", tone: "muted" };
  return <span className={`pay-badge pay-badge--${s.tone}`}>{s.label}</span>;
}

export function customerLabel(row) {
  const c = row?.customer;
  if (!c) return "—";
  return c.name || c.phone || "—";
}

export function plateLabel(row) {
  return row?.vehicle?.plate || "—";
}

export function vehicleLabel(v) {
  if (!v) return "—";
  const parts = [v.plate, [v.make, v.model, v.year].filter(Boolean).join(" ")].filter(Boolean);
  return parts.join(" · ") || "Vehicle";
}

export function formatDate(raw) {
  if (!raw) return "—";
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function usageBuckets(sub) {
  return (sub?.included || [])
    .map((inc) => String(inc.bucket || inc.serviceTypes?.[0] || "").trim())
    .filter(Boolean);
}

export function usedFor(sub, bucket) {
  const row = (sub?.usage || []).find((u) => u.bucket === bucket || u.serviceType === bucket);
  return Number(row?.used || 0);
}

export function apiError(err, fallback) {
  return err?.data?.message || err?.message || fallback;
}
