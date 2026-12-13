import React from "react";
import { ROLE_NAMES, useAuth } from "../auth.jsx";
import "./AdminTopBar.css";

function HrTopBar({ onToggleSidebar }) {
  const auth = useAuth();
  const name = auth.user?.name || "";
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0].toUpperCase())
    .join("");
  return (
    <div className="admin-topbar">
      <div className="topbar-left">
        <button className="sidebar-toggle-btn" aria-label="Toggle menu" onClick={onToggleSidebar} type="button">
          <img src="/icons/menu-fries-left.svg" alt="" />
        </button>
      </div>
      <div className="topbar-right">
        <span className="admin-avatar" aria-hidden="true">
          {initials}
        </span>
        <span className="admin-name">{name}</span>
        <span className="admin-role">{ROLE_NAMES[auth.role] || ""}</span>
        {/* Each country has its own HR; the bar says whose staff these are. */}
        {auth.countries.length > 1 ? (
          <select
            className="hr-country-pick"
            aria-label="Country"
            value={auth.viewing?.code || ""}
            onChange={(e) => auth.setCountry(e.target.value).then(() => window.location.reload())}
          >
            {auth.countries.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name}
              </option>
            ))}
          </select>
        ) : (
          <span className="admin-role" title="The country whose staff you look after">
            {auth.viewing?.name || ""}
          </span>
        )}
      </div>
    </div>
  );
}

export default HrTopBar;
