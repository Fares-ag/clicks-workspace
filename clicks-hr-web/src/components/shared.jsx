import React from "react";
import { Pill, fmtDay } from "./ui.jsx";

// Small pieces more than one page shows the same way.

/** How long a document has left, from a document row of the server. */
export function DocPill({ doc }) {
  const days = doc.days_left;
  if (doc.state === "none") return <Pill tone="grey">No expiry date</Pill>;
  if (doc.state === "override") return <Pill tone="blue">Allowed until {fmtDay(doc.override_until)}</Pill>;
  if (doc.state === "expired") {
    return <Pill tone="red">{days === 0 ? "Expired today" : `Expired ${-days} ${days === -1 ? "day" : "days"} ago`}</Pill>;
  }
  if (days === 0) return <Pill tone="red">Expires today</Pill>;
  const text = `In ${days} ${days === 1 ? "day" : "days"}`;
  if (days <= 7) return <Pill tone="red">{text}</Pill>;
  if (doc.state === "due") return <Pill tone="amber">{text}</Pill>;
  return <Pill tone="green">Valid</Pill>;
}

export const LEAVE_NAMES = { annual: "Annual", sick: "Sick", emergency: "Emergency", unpaid: "Unpaid" };
export const LEAVE_TONES = { annual: "blue", sick: "amber", emergency: "grey", unpaid: "grey" };

export function LeavePill({ type }) {
  return <Pill tone={LEAVE_TONES[type] || "grey"}>{LEAVE_NAMES[type] || type}</Pill>;
}

const STATUS_TONES = { working: "green", leave: "blue", probation: "amber", leaving: "amber", left: "grey" };

/** A person's status from a staff row: working, on leave, probation, leaving or left. */
export function StatusPill({ row }) {
  // The server writes days as 2026-12-25; people read 25 Dec 2026.
  const text = String(row.status_text || "").replace(/\d{4}-\d{2}-\d{2}/g, (day) => fmtDay(day));
  return <Pill tone={STATUS_TONES[row.status] || "grey"}>{text}</Pill>;
}

export const days = (n) => `${n} ${Number(n) === 1 ? "day" : "days"}`;
