import React from "react";
import { useSelector } from "react-redux";
import { getEffectiveRole } from "../utils/authRole";
import { isOpsRole } from "../utils/adminRoles";
import AdminNotificationBell from "./AdminNotificationBell.jsx";
import MarketChip from "./MarketChip.jsx";
import OfficeCheckIn from "./OfficeCheckIn.jsx";
import "./AdminTopBar.css";

const AdminTopBar = ({ onToggleSidebar }) => {
  const user = useSelector((state) => state.auth.user);
  const token = useSelector((state) => state.auth.token);
  // The role in the country this tab works in.
  const market = useSelector((state) => state.market?.code || null);
  const role = getEffectiveRole(user, token, market);

  // Compose name from firstName/lastName if available, else fallback
  let adminName = "Admin";
  if (user) {
    if (user.firstName || user.lastName) {
      adminName = [user.firstName, user.lastName].filter(Boolean).join(" ");
    } else if (user.name) {
      adminName = user.name;
    } else if (user.fullName) {
      adminName = user.fullName;
    }
  }

  return (
    <div className="admin-topbar">
      <div className="topbar-left">
        <button
          className="sidebar-toggle-btn"
          aria-label="Toggle sidebar"
          onClick={onToggleSidebar}
        >
          <img src="/icons/menu-fries-left.svg" alt="Open/Close Sidebar" />
        </button>
      </div>
      <div className="topbar-right">
        {/* Draws nothing unless HR has switched office check-in on. */}
        <OfficeCheckIn />
        <MarketChip />
        {isOpsRole(role) && <AdminNotificationBell />}
        <img
          className={`admin-avatar${user?.profilePicture || user?.profileImage ? "" : " admin-avatar--placeholder"}`}
          src={user?.profilePicture || user?.profileImage || "/icons/user.svg"}
          alt="Profile"
        />
        <span className="admin-name">{adminName}</span>
        {role && <span className="admin-role">{role}</span>}
        <img className="arrow-down-icon" src="/icons/arrow-down.svg" alt="Menu" />
      </div>
    </div>
  );
};

export default AdminTopBar;
