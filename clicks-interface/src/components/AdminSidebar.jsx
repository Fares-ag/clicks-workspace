import React, { useEffect, useMemo, useState } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import { logout } from "../store/authSlice";
import { useLogoutMutation } from "../store/authApi";
import { filterNavSectionsForRole, useAdminRole } from "../utils/adminRoles";
import { useGetNavBadgesQuery } from "../store/dashboardApi";
import { usePageVisible } from "../hooks/usePageVisible";
import { jobApi } from "../store/jobApi";
import { leadApi } from "../store/leadApi";
import { sosApi } from "../store/sosApi";
import PrimaryButton from "./PrimaryButton.jsx";
import "./AdminSidebar.css";

const NAV_OPEN_KEY = "sanad-admin-nav-open";

const navSections = [
  {
    id: "home",
    items: [{ label: "Dashboard", icon: "/icons/dashboard.svg", to: "/dashboard" }],
  },
  {
    id: "dispatch",
    label: "Dispatch",
    items: [
      { label: "SOS Inbox", icon: "/icons/call.svg", to: "/sos", badge: "sos" },
      {
        label: "Service Requests",
        icon: "/icons/job.svg",
        to: "/service-requests",
        badge: "service",
      },
      { label: "Job Management", icon: "/icons/job.svg", to: "/jobs" },
      { label: "Leads", icon: "/icons/job.svg", to: "/leads", badge: "leads" },
      { label: "Live Map", icon: "/icons/map.svg", to: "/live-map" },
    ],
  },
  {
    id: "customers",
    label: "Customers",
    items: [
      // Look up a caller by phone, name or client ID (ops roles and admins).
      { label: "Clients", icon: "/icons/user.svg", to: "/clients" },
      { label: "Customer Onboarding", icon: "/icons/users.svg", to: "/onboarding" },
      {
        label: "Support Tickets",
        icon: "/icons/li-heart-handshake.svg",
        to: "/support-tickets",
      },
    ],
  },
  {
    id: "team",
    label: "Team",
    items: [
      {
        label: "Technician Management",
        icon: "/icons/technician.svg",
        to: "/technicians",
      },
      { label: "Vehicle Management", icon: "/icons/vehicle.svg", to: "/vehicles" },
      {
        label: "Technician Logs",
        icon: "/icons/performance.svg",
        to: "/technician-logs",
      },
    ],
  },
  {
    id: "partners",
    label: "Partners",
    items: [
      {
        label: "Business Management",
        icon: "/icons/li-heart-handshake.svg",
        to: "/businesses",
      },
      {
        label: "Partner Management",
        icon: "/icons/performance.svg",
        to: "/partners",
      },
    ],
  },
  {
    id: "finance",
    label: "Finance",
    items: [
      { label: "Finance", icon: "/icons/earnings-chart.svg", to: "/finance" },
      {
        label: "Money Requests",
        icon: "/icons/earnings-chart.svg",
        to: "/money-requests",
        badge: "money",
      },
      { label: "Refunds", icon: "/icons/earnings-chart.svg", to: "/refunds" },
      {
        label: "Payment Ledger",
        icon: "/icons/earnings-chart.svg",
        to: "/payment-ledger",
      },
      { label: "Finance Users", icon: "/icons/admin.svg", to: "/finance-users" },
      {
        label: "Membership Packages",
        icon: "/icons/li-heart-handshake.svg",
        to: "/membership-plans",
      },
      {
        label: "Customer Memberships",
        icon: "/icons/users.svg",
        to: "/customer-memberships",
      },
    ],
  },
  {
    id: "reports",
    label: "Reports",
    items: [
      { label: "Heat Map", icon: "/icons/earnings-chart.svg", to: "/heat-map" },
      { label: "Data Analysis", icon: "/icons/performance.svg", to: "/data-analysis" },
      { label: "Performance", icon: "/icons/performance.svg", to: "/performance" },
    ],
  },
  {
    id: "setup",
    label: "Setup",
    items: [
      { label: "Admin Management", icon: "/icons/admin.svg", to: "/admin-management" },
      { label: "App Settings", icon: "/icons/configurator.svg", to: "/app-settings" },
      {
        label: "Source Configurator",
        icon: "/icons/configurator.svg",
        to: "/sources",
      },
      { label: "Failed Events", icon: "/icons/configurator.svg", to: "/failed-events" },
    ],
  },
];

function pathMatches(pathname, to) {
  return pathname === to || pathname.startsWith(`${to}/`);
}

function sectionHasPath(section, pathname) {
  return section.items.some((item) => pathMatches(pathname, item.to));
}

function readOpenMap() {
  try {
    const raw = localStorage.getItem(NAV_OPEN_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

function writeOpenMap(map) {
  try {
    localStorage.setItem(NAV_OPEN_KEY, JSON.stringify(map));
  } catch {
    /* private mode */
  }
}

function badgeCount(item, counts) {
  if (item.badge === "sos") return counts.sos;
  if (item.badge === "service") return counts.service;
  if (item.badge === "leads") return counts.leads;
  if (item.badge === "money") return counts.money;
  return 0;
}

function formatBadge(count) {
  return count > 99 ? "99+" : String(count);
}

function NavBadge({ count, label }) {
  if (!count) return null;
  return (
    <span className="sidebar-badge" aria-label={label}>
      {formatBadge(count)}
    </span>
  );
}

function NavItem({ item, counts, prefetchNav, onNavigate }) {
  const count = badgeCount(item, counts);
  return (
    <NavLink
      to={item.to}
      onMouseEnter={() => prefetchNav(item.to)}
      onFocus={() => prefetchNav(item.to)}
      onClick={onNavigate}
      className={({ isActive }) => "sidebar-nav-item" + (isActive ? " active" : "")}
    >
      <img src={item.icon} alt="" className="sidebar-icon" />
      <span className="sidebar-label">{item.label}</span>
      {item.badge === "sos" && <NavBadge count={count} label={`${count} open SOS`} />}
      {item.badge === "service" && (
        <NavBadge count={count} label={`${count} pending service requests`} />
      )}
      {item.badge === "leads" && <NavBadge count={count} label={`${count} open leads`} />}
      {item.badge === "money" && (
        <NavBadge count={count} label={`${count} money requests waiting for finance`} />
      )}
    </NavLink>
  );
}

function AdminSidebar({ isOpen = true, onNavigate }) {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const location = useLocation();
  const refreshToken = useSelector((state) => state.auth.refreshToken);
  const [logoutMutation] = useLogoutMutation();
  const { role, isOps, homePath } = useAdminRole();
  const visibleSections = useMemo(() => {
    if (!role) return [];
    return filterNavSectionsForRole(navSections, role);
  }, [role]);

  const [openMap, setOpenMap] = useState(() => {
    const stored = readOpenMap();
    return stored || { dispatch: true };
  });

  const currentSectionId = useMemo(() => {
    const current = visibleSections.find((section) =>
      sectionHasPath(section, location.pathname)
    );
    return current?.label ? current.id : null;
  }, [location.pathname, visibleSections]);

  useEffect(() => {
    if (!currentSectionId) return;
    setOpenMap((prev) => {
      if (prev[currentSectionId]) return prev;
      const next = { ...prev, [currentSectionId]: true };
      writeOpenMap(next);
      return next;
    });
  }, [currentSectionId]);

  const pageVisible = usePageVisible();
  const { data: navBadges } = useGetNavBadgesQuery(undefined, {
    pollingInterval: pageVisible && isOps ? 45000 : 0,
    skip: !isOps,
  });
  const counts = {
    sos: navBadges?.sos ?? 0,
    service: navBadges?.serviceRequests ?? 0,
    leads: navBadges?.openLeads ?? 0,
    money: navBadges?.moneyRequestsWaiting ?? 0,
  };

  const prefetchNav = (to) => {
    if (to === "/jobs") {
      dispatch(
        jobApi.util.prefetch("getJobs", { page: 1, limit: 40, search: "" }, { force: false })
      );
    } else if (to === "/leads") {
      dispatch(
        leadApi.util.prefetch("getLeads", { page: 1, limit: 15, search: "" }, { force: false })
      );
    } else if (to === "/sos") {
      dispatch(
        sosApi.util.prefetch("getSOSRequests", { page: 1, limit: 15, search: "" }, { force: false })
      );
    }
  };

  const toggleSection = (id) => {
    setOpenMap((prev) => {
      const next = { ...prev, [id]: !prev[id] };
      writeOpenMap(next);
      return next;
    });
  };

  const handleLogout = async () => {
    try {
      if (refreshToken) {
        await Promise.race([
          logoutMutation({ refreshToken }).unwrap(),
          new Promise((resolve) => setTimeout(resolve, 2000)),
        ]);
      }
    } catch {
      // Server unreachable — still clear local session.
    }
    dispatch(logout());
    navigate("/login");
  };

  return (
    <aside className={`admin-sidebar${isOpen ? "" : " sidebar-collapsed"}`}>
      <div className="sidebar-logo">
        <NavLink to={homePath} onClick={onNavigate}>
          <img
            src="/logo/sanad-rsa.png"
            alt="Sanad RSA by Clicks"
            className="logo-img"
          />
        </NavLink>
      </div>
      <nav className="sidebar-nav" aria-label="Admin">
        {visibleSections.map((section) => {
          const grouped = Boolean(section.label) && section.items.length > 1;
          if (!grouped) {
            return (
              <div key={section.id} className="sidebar-section">
                {section.items.map((item) => (
                  <NavItem
                    key={item.to}
                    item={item}
                    counts={counts}
                    prefetchNav={prefetchNav}
                    onNavigate={onNavigate}
                  />
                ))}
              </div>
            );
          }

          const open = Boolean(openMap[section.id]);
          const panelId = `sidebar-section-${section.id}`;
          const groupCount = section.items.reduce(
            (sum, item) => sum + badgeCount(item, counts),
            0
          );
          const current = sectionHasPath(section, location.pathname);

          return (
            <div
              key={section.id}
              className={
                "sidebar-section" + (current ? " sidebar-section-current" : "")
              }
            >
              <button
                type="button"
                className="sidebar-group-toggle"
                aria-expanded={open}
                aria-controls={panelId}
                onClick={() => toggleSection(section.id)}
              >
                <span className="sidebar-group-label">{section.label}</span>
                {!open && (
                  <NavBadge
                    count={groupCount}
                    label={`${groupCount} waiting in ${section.label}`}
                  />
                )}
                <img
                  src="/icons/arrow-down.svg"
                  alt=""
                  className={
                    "sidebar-group-chevron" + (open ? " is-open" : "")
                  }
                />
              </button>
              <div id={panelId} hidden={!open} role="group" aria-label={section.label}>
                {section.items.map((item) => (
                  <NavItem
                    key={item.to}
                    item={item}
                    counts={counts}
                    prefetchNav={prefetchNav}
                    onNavigate={onNavigate}
                  />
                ))}
              </div>
            </div>
          );
        })}
      </nav>
      <div className="sidebar-bottom-container">
        <PrimaryButton width="100%" height="44px" onClick={handleLogout}>
          Logout
        </PrimaryButton>
      </div>
    </aside>
  );
}

export default AdminSidebar;
