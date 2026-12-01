import React from "react";
import { NavLink, useNavigate } from "react-router-dom";
import { useDispatch } from "react-redux";
import { logout } from "../store/authSlice";
import { useMoneyRequestAlerts } from "./useMoneyRequestAlerts";
import "./AdminSidebar.css";

const navItems = [
  { label: "Dashboard", icon: "/icons/dashboard.svg", to: "/dashboard" },
  { label: "Jobs", icon: "/icons/job.svg", to: "/jobs" },
  { label: "Vendors", icon: "/icons/user.svg", to: "/vendors" },
  { label: "Purchases", icon: "/icons/job.svg", to: "/purchases" },
  { label: "Money requests", icon: "/icons/wallet.svg", to: "/money-requests", badge: "waiting" },
  { label: "Settlements", icon: "/icons/li-check-check.svg", to: "/settlements" },
  { label: "Cash box", icon: "/icons/li-indent-increase.svg", to: "/cash-box" },
  { label: "Refunds", icon: "/icons/job.svg", to: "/refunds" },
  { label: "Monthly report", icon: "/icons/li-newspaper.svg", to: "/reports" },
];

function FinanceSidebar({ isOpen = true, onNavigate }) {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  // Polls while signed in, so the count and the chime work on every page.
  const requestCounts = useMoneyRequestAlerts();

  const handleLogout = () => {
    dispatch(logout());
    navigate("/login");
  };

  return (
    <aside className={`admin-sidebar${isOpen ? "" : " sidebar-collapsed"}`}>
      <div className="sidebar-logo">
        <NavLink to="/dashboard" onClick={onNavigate}>
          <img src="/logo/SanadLogo.png" alt="Sanad RSA" className="logo-img" />
        </NavLink>
      </div>
      <nav className="sidebar-nav">
        {navItems.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            onClick={onNavigate}
            className={({ isActive }) =>
              "sidebar-nav-item" + (isActive ? " active" : "")
            }
          >
            <img
              src={item.icon}
              alt={item.label + " icon"}
              className="sidebar-icon"
            />
            <span className="sidebar-label">{item.label}</span>
            {item.badge && requestCounts[item.badge] > 0 ? (
              <span
                className="sidebar-badge"
                aria-label={`${requestCounts[item.badge]} waiting`}
              >
                {requestCounts[item.badge] > 99 ? "99+" : requestCounts[item.badge]}
              </span>
            ) : null}
          </NavLink>
        ))}
      </nav>
      <div className="sidebar-bottom-container">
        {/* Quiet on purpose: leaving is not the main thing to do here. */}
        <button type="button" className="sidebar-logout" onClick={handleLogout}>
          Log out
        </button>
      </div>
    </aside>
  );
}

export default FinanceSidebar;
