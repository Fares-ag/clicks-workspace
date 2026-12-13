import React from "react";
import { NavLink, useNavigate } from "react-router-dom";
import { useAuth } from "../auth.jsx";
import "./AdminSidebar.css";

function HrSidebar({ isOpen = true, onNavigate, counts = {} }) {
  const navigate = useNavigate();
  const auth = useAuth();
  const navItems = [
    { label: "Home", icon: "/icons/nav/layout-dashboard.svg", to: "/home" },
    { label: "Staff", icon: "/icons/nav/users.svg", to: "/staff" },
    { label: "Documents", icon: "/icons/nav/id-card.svg", to: "/documents", badge: counts.documents },
    { label: "Needs a look", icon: "/icons/nav/scan-search.svg", to: "/checks", badge: counts.checks },
    { label: "Hiring", icon: "/icons/nav/user-plus.svg", to: "/hiring", badge: counts.applicants },
    { label: "Leave", icon: "/icons/nav/calendar-days.svg", to: "/leave", badge: counts.leave },
    { label: "Attendance", icon: "/icons/nav/history.svg", to: "/attendance" },
    // Pay is for HR managers and head office.
    auth.canSeePay ? { label: "Payroll", icon: "/icons/nav/circle-dollar-sign.svg", to: "/payroll" } : null,
    { label: "Leaving", icon: "/icons/nav/list-checks.svg", to: "/leaving", badge: counts.leaving },
    { label: "Settings", icon: "/icons/nav/settings.svg", to: "/settings" },
  ].filter(Boolean);

  return (
    <aside className={`admin-sidebar${isOpen ? "" : " sidebar-collapsed"}`}>
      <div className="sidebar-logo hr-sidebar-logo">
        <NavLink to="/home" onClick={onNavigate} className="hr-brand">
          <img src="/logo/SanadLogo.png" alt="Sanad RSA" className="logo-img" />
          <span className="hr-brand-tag">HR</span>
        </NavLink>
      </div>
      <nav className="sidebar-nav">
        {navItems.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            onClick={onNavigate}
            className={({ isActive }) => "sidebar-nav-item" + (isActive ? " active" : "")}
          >
            <img src={item.icon} alt="" className="sidebar-icon" />
            <span className="sidebar-label">{item.label}</span>
            {item.badge ? (
              <span className="sidebar-badge" aria-label={`${item.badge} waiting`}>
                {item.badge}
              </span>
            ) : null}
          </NavLink>
        ))}
      </nav>
      <div className="sidebar-bottom-container">
        <button
          type="button"
          className="sidebar-logout"
          onClick={() => {
            auth.signOut();
            navigate("/login");
          }}
        >
          Log out
        </button>
      </div>
    </aside>
  );
}

export default HrSidebar;
