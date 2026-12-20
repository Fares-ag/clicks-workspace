import React from "react";
import { useSelector } from "react-redux";
import { Navigate, useLocation } from "react-router-dom";
import { canAccessPath, homePathForRole } from "../utils/adminRoles";
import { getEffectiveRole } from "../utils/authRole";

function ProtectedRoute({ children }) {
  const token = useSelector((state) => state.auth.token);
  const user = useSelector((state) => state.auth.user);
  const endedBy = useSelector((state) => state.auth.endedBy);
  // The role in the country this tab works in (several countries, several roles).
  const market = useSelector((state) => state.market?.code || null);
  const role = getEffectiveRole(user, token, market);
  const location = useLocation();

  if (!token) {
    // A country chosen at head office (?enter=EG) survives the sign-in page.
    const enter = new URLSearchParams(location.search).get("enter");
    const to = enter ? `/login?enter=${encodeURIComponent(enter)}` : "/login";
    // The sign-in page comes back here afterwards (a lapsed session, or a
    // link opened while signed out), but not after someone pressed Logout:
    // the next person on the PC starts on their own home page.
    const from =
      endedBy === "signed_out"
        ? undefined
        : { pathname: location.pathname, search: location.search, hash: location.hash };
    return <Navigate to={to} replace state={from ? { from } : undefined} />;
  }

  if (!canAccessPath(role, location.pathname)) {
    const home = homePathForRole(role);
    // A role with no pages at all must not bounce between two refusals.
    if (!canAccessPath(role, home)) return <Navigate to="/login" replace />;
    return <Navigate to={home} replace state={{ from: location }} />;
  }

  return children;
}

export default ProtectedRoute;
