import React from "react";
import { useSelector } from "react-redux";
import { Navigate } from "react-router-dom";
import CountryPicker from "./CountryPicker";

function ProtectedRoute({ children }) {
  const token = useSelector((state) => state.auth.token);
  const markets = useSelector((state) => state.auth.markets) || [];
  const chosen = useSelector((state) => state.auth.marketCode);
  if (!token) {
    return <Navigate to="/login" replace />;
  }
  // Someone who keeps the books of several countries says which first.
  // Nothing loads until they have (and a choice no longer on their list is
  // asked again).
  if (markets.length > 1 && !markets.some((m) => String(m.code).toUpperCase() === chosen)) {
    return <CountryPicker />;
  }
  return children;
}

export default ProtectedRoute;
