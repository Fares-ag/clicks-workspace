import React, { useEffect } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import { logout } from "../../store/authSlice";
import { getEffectiveRole } from "../../utils/authRole";
import { opsUrl, SUPER_ADMIN_ROLE } from "../../utils/shell";
import { useGetSuperAlertsQuery } from "../../store/superInsightsApi";
import "./Super.css";

/**
 * Head office. Not a second dispatch: there is no job inbox here. It is the
 * countries side by side (numbers, maps, money in each currency and in US
 * dollars) and the controls that belong to the group (zones, pause, flags,
 * who runs each country). Work on a job happens in the country's own admin.
 *
 * Only a Super Admin stays. Anyone else is sent to their own country's admin
 * with a line saying why; the server refuses them anyway.
 */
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

  useEffect(() => {
    if (token && !allowed) {
      window.location.replace(opsUrl("/dashboard?notice=head-office"));
    }
  }, [token, allowed]);

  if (!token || !allowed) {
    return <div className="super-redirect">Head office is for Super Admins. Taking you to your admin…</div>;
  }

  const name = [user?.firstName, user?.lastName].filter(Boolean).join(" ") || "Super Admin";

  // The wall screen has no menu: it is read from across a room.
  if (location.pathname === "/wall") {
    return (
      <div className="super-shell">
        <Outlet />
      </div>
    );
  }

  return (
    <div className="super-shell">
      <header className="super-bar">
        <div className="super-brand">
          <img src="/logo/sanad-rsa.png" alt="Sanad" />
          <span>Head office</span>
        </div>
        <nav className="super-nav" aria-label="Head office">
          <NavLink to="/" end>
            Overview
          </NavLink>
          <NavLink to="/map">Map</NavLink>
          <NavLink to="/operations">Operations</NavLink>
          <NavLink to="/customers">Customers</NavLink>
          <NavLink to="/financials">Financials</NavLink>
          <NavLink to="/alerts">
            Alerts
            {pressing > 0 && (
              <span className="super-badge" aria-label={`${pressing} need attention`}>
                {pressing}
              </span>
            )}
          </NavLink>
          <NavLink to="/today">Today</NavLink>
          <NavLink to="/countries">Countries</NavLink>
          <NavLink to="/zones">Zones</NavLink>
          <NavLink to="/activity">Activity</NavLink>
        </nav>
        <div className="super-user">
          <NavLink className="super-link" to="/wall">
            Wall screen
          </NavLink>
          <span>{name}</span>
          <button
            type="button"
            className="super-link"
            onClick={() => {
              dispatch(logout());
              navigate("/login");
            }}
          >
            Sign out
          </button>
        </div>
      </header>
      <main className="super-main">
        <Outlet />
      </main>
    </div>
  );
}

export default SuperLayout;
