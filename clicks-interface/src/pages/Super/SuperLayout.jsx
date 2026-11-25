import React, { useEffect } from "react";
import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import { logout } from "../../store/authSlice";
import { getEffectiveRole } from "../../utils/authRole";
import { opsUrl, SUPER_ADMIN_ROLE } from "../../utils/shell";
import "./Super.css";

/**
 * Head office. Not a second dispatch: there is no job inbox and no live map
 * here, only the countries side by side and the controls that belong to the
 * group (zones, pause, flags, who runs each country).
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

  useEffect(() => {
    if (token && !allowed) {
      window.location.replace(opsUrl("/dashboard?notice=head-office"));
    }
  }, [token, allowed]);

  if (!token || !allowed) {
    return <div className="super-redirect">Head office is for Super Admins. Taking you to your admin…</div>;
  }

  const name = [user?.firstName, user?.lastName].filter(Boolean).join(" ") || "Super Admin";

  return (
    <div className="super-shell">
      <header className="super-bar">
        <div className="super-brand">
          <img src="/logo/sanad-rsa.png" alt="Sanad" />
          <span>Head office</span>
        </div>
        <nav className="super-nav" aria-label="Head office">
          <NavLink to="/" end>
            Countries compared
          </NavLink>
          <NavLink to="/countries">Countries</NavLink>
          <NavLink to="/zones">Zones</NavLink>
          <NavLink to="/activity">Activity</NavLink>
        </nav>
        <div className="super-user">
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
