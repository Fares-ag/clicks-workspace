import React, { useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import { logout } from "../../store/authSlice";
import { getEffectiveRole } from "../../utils/authRole";
import { opsUrl, SUPER_ADMIN_ROLE } from "../../utils/shell";
import { useGetSuperAlertsQuery } from "../../store/superInsightsApi";
import PrimaryButton from "../../components/PrimaryButton.jsx";
import "../../components/AdminLayout.css";
import "../../components/AdminSidebar.css";
import "../../components/AdminTopBar.css";
import "../../components/AdminNotificationBell.css";
import "./Super.css";

/**
 * Head office. Not a second dispatch: there is no job inbox here. It is the
 * countries side by side (numbers, maps, money in each currency and in US
 * dollars) and the controls that belong to the group (zones, pause, flags,
 * who runs each country). Work on a job happens in the country's own admin.
 *
 * It wears the country admin's own frame (the same side menu and top bar,
 * from the same style sheets) so the two read as one product.
 *
 * Only a Super Admin stays. Anyone else is sent to their own country's admin
 * with a line saying why; the server refuses them anyway.
 */
const SECTIONS = [
  { id: "overview", items: [{ label: "Overview", icon: "/icons/dashboard.svg", to: "/", end: true }] },
  {
    id: "compare",
    label: "Compare",
    items: [
      { label: "Map", icon: "/icons/map.svg", to: "/map" },
      { label: "Operations", icon: "/icons/performance.svg", to: "/operations" },
      { label: "Customers", icon: "/icons/users.svg", to: "/customers" },
      { label: "Financials", icon: "/icons/earnings-chart.svg", to: "/financials" },
    ],
  },
  {
    id: "today",
    label: "Today",
    items: [
      { label: "Alerts", icon: "/icons/warning.svg", to: "/alerts", badge: true },
      { label: "Today", icon: "/icons/calendar.svg", to: "/today" },
      { label: "Announcements", icon: "/icons/li-newspaper.svg", to: "/announcements" },
      { label: "Wall screen", icon: "/icons/eye.svg", to: "/wall" },
    ],
  },
  {
    id: "setup",
    label: "Setup",
    items: [
      { label: "Countries", icon: "/icons/configurator.svg", to: "/countries" },
      { label: "Zones", icon: "/icons/map.svg", to: "/zones" },
      { label: "People", icon: "/icons/admin.svg", to: "/people" },
      { label: "Activity", icon: "/icons/li-newspaper.svg", to: "/activity" },
    ],
  },
];

function BellIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9Zm4.3 13a1.94 1.94 0 0 0 3.4 0"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

const isNarrow = () => typeof window !== "undefined" && window.innerWidth <= 900;

function SuperLayout() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const user = useSelector((state) => state.auth.user);
  const token = useSelector((state) => state.auth.token);
  const role = getEffectiveRole(user, token);
  const allowed = role === SUPER_ADMIN_ROLE;
  const location = useLocation();
  const { data: alerts } = useGetSuperAlertsQuery(undefined, { skip: !token || !allowed, pollingInterval: 60000 });
  const pressing = (alerts?.counts?.urgent || 0) + (alerts?.counts?.warning || 0);
  const [find, setFind] = useState("");
  const [menuOpen, setMenuOpen] = useState(() => !isNarrow());
  const [narrow, setNarrow] = useState(isNarrow);

  useEffect(() => {
    if (token && !allowed) {
      window.location.replace(opsUrl("/dashboard?notice=head-office"));
    }
  }, [token, allowed]);

  // Same behaviour as the country admin: a fixed menu on a wide screen, a
  // drawer over the page on a narrow one.
  useEffect(() => {
    let wasNarrow = isNarrow();
    const onResize = () => {
      const now = isNarrow();
      setNarrow(now);
      if (now !== wasNarrow) {
        setMenuOpen(!now);
        wasNarrow = now;
      }
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  if (!token || !allowed) {
    return <div className="super-redirect">Head office is for Super Admins. Taking you to your admin…</div>;
  }

  const name = [user?.firstName, user?.lastName].filter(Boolean).join(" ") || "Super Admin";
  const closeOnNarrow = () => {
    if (narrow) setMenuOpen(false);
  };

  // The wall screen has no menu: it is read from across a room.
  if (location.pathname === "/wall") {
    return (
      <div className="super-shell">
        <Outlet />
      </div>
    );
  }

  return (
    <div className="admin-layout super-shell">
      <aside className={`admin-sidebar${menuOpen ? "" : " sidebar-collapsed"}`}>
        <div className="sidebar-logo super-side-logo">
          <Link to="/" onClick={closeOnNarrow}>
            <img src="/logo/sanad-rsa.png" alt="Sanad RSA" className="logo-img" />
          </Link>
          <span className="super-side-tag">Head office</span>
        </div>
        <nav className="sidebar-nav" aria-label="Head office">
          {SECTIONS.map((section) => (
            <div key={section.id} className="sidebar-section">
              {section.label && <div className="super-side-label">{section.label}</div>}
              {section.items.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  onClick={closeOnNarrow}
                  className={({ isActive }) => "sidebar-nav-item" + (isActive ? " active" : "")}
                >
                  <img src={item.icon} alt="" className="sidebar-icon" />
                  <span className="sidebar-label">{item.label}</span>
                  {item.badge && pressing > 0 && (
                    <span className="sidebar-badge" aria-label={`${pressing} need attention`}>
                      {pressing > 99 ? "99+" : pressing}
                    </span>
                  )}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
        <div className="sidebar-bottom-container">
          <PrimaryButton
            width="100%"
            height="44px"
            onClick={() => {
              dispatch(logout());
              navigate("/login");
            }}
          >
            Logout
          </PrimaryButton>
        </div>
      </aside>
      {narrow && menuOpen && (
        <button type="button" className="admin-sidebar-backdrop" aria-label="Close menu" onClick={() => setMenuOpen(false)} />
      )}
      <div className={`admin-layout-content${menuOpen ? "" : " content-sidebar-collapsed"}`}>
        <div className="admin-topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="sidebar-toggle-btn"
              aria-label={menuOpen ? "Hide the menu" : "Show the menu"}
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((open) => !open)}
            >
              <img src="/icons/menu-fries-left.svg" alt="" />
            </button>
            <form
              className="super-find"
              role="search"
              onSubmit={(e) => {
                e.preventDefault();
                const q = find.trim();
                if (q) navigate(`/search?q=${encodeURIComponent(q)}`);
              }}
            >
              <img src="/icons/Search.svg" alt="" />
              <input
                type="search"
                value={find}
                onChange={(e) => setFind(e.target.value)}
                placeholder="Find a customer, technician or job in any country"
                aria-label="Search every country"
              />
            </form>
          </div>
          <div className="topbar-right">
            <div className="admin-notification-bell">
              <Link
                to="/alerts"
                className="admin-notification-bell-btn"
                aria-label={pressing ? `Alerts, ${pressing} need attention` : "Alerts"}
              >
                <BellIcon />
                {pressing > 0 && (
                  <span className="admin-notification-badge" aria-hidden="true">
                    {pressing > 99 ? "99+" : pressing}
                  </span>
                )}
              </Link>
            </div>
            <img
              className={`admin-avatar${user?.profilePicture || user?.profileImage ? "" : " admin-avatar--placeholder"}`}
              src={user?.profilePicture || user?.profileImage || "/icons/user.svg"}
              alt=""
            />
            <span className="admin-name">{name}</span>
            <span className="admin-role">Super Admin</span>
          </div>
        </div>
        <main className="admin-layout-main super-main">
          <Outlet />
        </main>
      </div>
    </div>
  );
}

export default SuperLayout;
