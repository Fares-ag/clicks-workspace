import React, { useCallback, useEffect, useRef, useState } from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import HrSidebar from "./HrSidebar.jsx";
import HrTopBar from "./HrTopBar.jsx";
import { useAuth } from "../auth.jsx";
import { get } from "../api.js";
import "./AdminLayout.css";

// The finance portal's frame: the admin's side menu and top bar.
function HrLayout() {
  const auth = useAuth();
  const location = useLocation();
  const [sidebarOpen, setSidebarOpen] = useState(() => window.innerWidth > 900);
  const [isMobile, setIsMobile] = useState(() => window.innerWidth <= 900);
  const [counts, setCounts] = useState({});
  const countsAt = useRef(0);

  useEffect(() => {
    let wasMobile = window.innerWidth <= 900;
    const onResize = () => {
      const mobile = window.innerWidth <= 900;
      setIsMobile(mobile);
      if (mobile !== wasMobile) {
        setSidebarOpen(!mobile);
        wasMobile = mobile;
      }
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // The little numbers in the side menu, refreshed as the person moves about.
  const loadCounts = useCallback(async () => {
    // Not on every click: at most once every 20 seconds.
    if (Date.now() - countsAt.current < 20000) return;
    countsAt.current = Date.now();
    try {
      const home = await get("/home");
      setCounts({
        documents: home.counts.documents_expired + home.counts.documents_due,
        applicants: home.counts.applicants,
        leave: home.counts.leave_waiting,
        leaving: home.counts.leaving,
        checks: home.counts.needs_look,
      });
    } catch {
      /* the page itself shows what went wrong */
    }
  }, []);
  useEffect(() => {
    if (auth.user) loadCounts();
  }, [auth.user, location.pathname, loadCounts]);

  if (auth.loading) return <div className="hr-loading">Loading…</div>;
  if (!auth.user) return <Navigate to="/login" replace />;

  const close = () => {
    if (isMobile) setSidebarOpen(false);
  };

  return (
    <div className="admin-layout">
      <HrSidebar isOpen={sidebarOpen} onNavigate={close} counts={counts} />
      {isMobile && sidebarOpen && (
        <button type="button" className="admin-sidebar-backdrop" aria-label="Close menu" onClick={close} />
      )}
      <div className={`admin-layout-content${sidebarOpen ? "" : " content-sidebar-collapsed"}`}>
        <HrTopBar onToggleSidebar={() => setSidebarOpen((open) => !open)} />
        <main className="admin-layout-main">
          <Outlet />
        </main>
      </div>
    </div>
  );
}

export default HrLayout;
