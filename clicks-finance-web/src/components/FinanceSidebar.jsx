import React from "react";
import { NavLink, useNavigate } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import { logout } from "../store/authSlice";
import { useMoneyRequestAlerts } from "./useMoneyRequestAlerts";
import { useGetRepzoStatusQuery } from "../store/repzoApi";
import { useGetPackageSaleCountsQuery } from "../store/packageSalesApi";
import { useMeQuery } from "../store/portalApi";
import { useGetPapersCountsQuery, useGetPapersSettingsQuery } from "../store/papersApi";
import "./AdminSidebar.css";

const navItems = [
  { label: "Dashboard", icon: "/icons/nav/layout-dashboard.svg", to: "/dashboard" },
  { label: "Jobs", icon: "/icons/nav/briefcase.svg", to: "/jobs" },
  // Shown where technicians send the papers of their jobs, and to the admin
  // who can start it.
  { label: "Job submissions", icon: "/icons/nav/file-check.svg", to: "/job-submissions", badge: "papers", papers: true },
  { label: "Vendors", icon: "/icons/nav/store.svg", to: "/vendors" },
  { label: "Purchases", icon: "/icons/nav/shopping-cart.svg", to: "/purchases" },
  { label: "Money requests", icon: "/icons/nav/hand-coins.svg", to: "/money-requests", badge: "waiting" },
  // Packages technicians sold; the count is Fawran transfers to confirm.
  { label: "Package sales", icon: "/icons/nav/package.svg", to: "/package-sales", badge: "fawran" },
  { label: "Settlements", icon: "/icons/nav/clipboard-check.svg", to: "/settlements" },
  { label: "Cash box", icon: "/icons/nav/vault.svg", to: "/cash-box" },
  { label: "Refunds", icon: "/icons/nav/banknote-arrow-down.svg", to: "/refunds" },
  // The monthly pay HR sends for approval. Salaries are for finance admins
  // only; the server refuses everyone else.
  { label: "Payroll", icon: "/icons/nav/circle-dollar-sign.svg", to: "/payroll", adminOnly: true },
  { label: "Monthly report", icon: "/icons/nav/file-chart-column.svg", to: "/reports" },
];
// Shown only where the market's books are kept in Repzo.
const repzoItem = { label: "Repzo", icon: "/icons/li-check-check.svg", to: "/repzo", badge: "repzo" };

function FinanceSidebar({ isOpen = true, onNavigate }) {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  // Polls while signed in, so the count and the chime work on every page.
  const requestCounts = useMoneyRequestAlerts();
  const token = useSelector((state) => state.auth.token);
  const { data: repzo } = useGetRepzoStatusQuery(undefined, { skip: !token, pollingInterval: 120000 });
  const { data: saleCounts } = useGetPackageSaleCountsQuery(undefined, { skip: !token, pollingInterval: 60000 });
  // The role as the server has it now; the one from sign-in until it answers.
  const signedInRole = useSelector((state) => state.auth.user?.role);
  const { data: me } = useMeQuery(undefined, { skip: !token });
  const isAdmin = (me?.user?.role || signedInRole) === "admin";
  const { data: papersSettings } = useGetPapersSettingsQuery(undefined, { skip: !token });
  const papersOn = Boolean(papersSettings?.settings?.enabled || papersSettings?.settings?.salary_advance);
  const showPapers = papersOn || (isAdmin && Boolean(papersSettings?.settings?.allowed));
  const { data: papersCounts } = useGetPapersCountsQuery(undefined, { skip: !token || !papersOn, pollingInterval: 60000 });
  const items = (repzo?.available ? [...navItems, repzoItem] : navItems).filter(
    (item) => (!item.adminOnly || isAdmin) && (!item.papers || showPapers)
  );
  // What needs finance: items that failed, and jobs changed after they were sent.
  const badges = {
    ...requestCounts,
    repzo: (repzo?.counts?.failed || 0) + (repzo?.counts?.changed || 0),
    fawran: Number(saleCounts?.fawran_waiting) || 0,
    papers:
      (papersCounts?.jobs || 0) +
      (papersCounts?.van_receipts || 0) +
      (papersCounts?.skipped || 0) +
      (papersCounts?.salary_advances || 0),
  };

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
        {items.map((item) => (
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
            {item.badge && badges[item.badge] > 0 ? (
              <span
                className="sidebar-badge"
                aria-label={`${badges[item.badge]} ${item.badge === "repzo" ? "to look at" : "waiting"}`}
              >
                {badges[item.badge] > 99 ? "99+" : badges[item.badge]}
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
