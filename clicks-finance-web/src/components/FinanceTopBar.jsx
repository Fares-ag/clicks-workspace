import React, { useState } from "react";
import { useSelector, useStore } from "react-redux";
import OfficeCheckIn from "./OfficeCheckIn.jsx";
import { FINANCE_ROLE_NAMES, marketName, switchToCountry } from "../utils/countrySwitch";
import "./AdminTopBar.css";

function FinanceTopBar({ onToggleSidebar }) {
  const store = useStore();
  const user = useSelector((state) => state.auth.user);
  // Each country has its own finance team. Outside Qatar the bar says whose
  // books these are; Qatar's bar is as it always was.
  const market = useSelector((state) => state.auth.market);
  // Someone who keeps the books of several countries switches here.
  const markets = useSelector((state) => state.auth.markets) || [];
  const chosen = useSelector((state) => state.auth.marketCode);
  const [switching, setSwitching] = useState(false);
  const several = markets.length > 1;
  const country = market?.code && market.code !== "QA" ? market.name?.en || market.code : "";
  const adminName = user?.name || "Finance";
  const initials = adminName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0].toUpperCase())
    .join("");

  const switchTo = async (code) => {
    if (!code || code === chosen || switching) return;
    setSwitching(true);
    await switchToCountry(store, code);
  };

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
        {/* The role in the country being worked on. */}
        {user?.role && <span className="admin-role">{FINANCE_ROLE_NAMES[user.role] || user.role}</span>}
        {several ? (
          <label className="finance-country-switch" title="Switch country: the page loads again for that country">
            <span className="finance-country-switch-label">Switch country</span>
            <select
              aria-label="Switch country"
              value={chosen || market?.code || ""}
              disabled={switching}
              onChange={(e) => switchTo(e.target.value)}
            >
              {markets.map((m) => (
                <option key={m.code} value={m.code}>
                  {marketName(m)}
                  {m.role ? ` · ${FINANCE_ROLE_NAMES[m.role] || m.role}` : ""}
                </option>
              ))}
            </select>
          </label>
        ) : (
          country && (
            <span className="admin-role" title="The country whose books you keep">
              {country} · {market.currency}
            </span>
          )
        )}
        <img className="arrow-down-icon" src="/icons/arrow-down.svg" alt="" />
      </div>
    </div>
  );
}

export default FinanceTopBar;
