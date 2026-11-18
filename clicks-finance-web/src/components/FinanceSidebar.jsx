import React from "react";
import { NavLink, useNavigate } from "react-router-dom";
import { useDispatch } from "react-redux";
import { logout } from "../store/authSlice";
import "./AdminSidebar.css";

const navItems = [
  { label: "Dashboard", icon: "/icons/dashboard.svg", to: "/dashboard" },
  { label: "Jobs", icon: "/icons/job.svg", to: "/jobs" },
  { label: "Vendors", icon: "/icons/user.svg", to: "/vendors" },
  { label: "Purchases", icon: "/icons/job.svg", to: "/purchases" },
  { label: "Settlements", icon: "/icons/li-check-check.svg", to: "/settlements" },
  { label: "Cash box", icon: "/icons/li-indent-increase.svg", to: "/cash-box" },
  { label: "Refunds", icon: "/icons/job.svg", to: "/refunds" },
  { label: "Monthly report", icon: "/icons/li-newspaper.svg", to: "/reports" },
];

function FinanceSidebar({ isOpen = true, onNavigate }) {
  const dispatch = useDispatch();
  const navigate = useNavigate();

  const handleLogout = () => {
    dispatch(logout());
    navigate("/login");
  };

  return (
    <aside className={`admin-sidebar${isOpen ? "" : " sidebar-collapsed"}`}>
      <div className="sidebar-logo">
        <NavLink to="/dashboard" onClick={onNavigate}>
          <img src="/logo/SanadLogo.png" alt="Sanad RSA by Clicks" className="logo-img" />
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
