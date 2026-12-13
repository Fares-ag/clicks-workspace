import React from "react";
import { useSelector } from "react-redux";
import OfficeCheckIn from "./OfficeCheckIn.jsx";
import "./AdminTopBar.css";

function FinanceTopBar({ onToggleSidebar }) {
  const user = useSelector((state) => state.auth.user);
  // Each country has its own finance team. Outside Qatar the bar says whose
  // books these are; Qatar's bar is as it always was.
  const market = useSelector((state) => state.auth.market);
  const country = market?.code && market.code !== "QA" ? market.name?.en || market.code : "";
  const adminName = user?.name || "Finance";
  const initials = adminName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0].toUpperCase())
    .join("");

  return (
    <div className="admin-topbar">
      <div className="topbar-left">
        <button
          className="sidebar-toggle-btn"
          aria-label="Toggle sidebar"
          onClick={onToggleSidebar}
          type="button"
        >
          <img src="/icons/menu-fries-left.svg" alt="Open/Close Sidebar" />
        </button>
      </div>
      <div className="topbar-right">
        {/* Draws nothing unless HR has switched office check-in on. */}
        <OfficeCheckIn />
        <span className="admin-avatar" aria-hidden="true">
          {initials}
        </span>
        <span className="admin-name">{adminName}</span>
        {user?.role && <span className="admin-role">{user.role}</span>}
        {country && (
          <span className="admin-role" title="The country whose books you keep">
            {country} · {market.currency}
          </span>
        )}
        <img className="arrow-down-icon" src="/icons/arrow-down.svg" alt="" />
      </div>
    </div>
  );
}

export default FinanceTopBar;
