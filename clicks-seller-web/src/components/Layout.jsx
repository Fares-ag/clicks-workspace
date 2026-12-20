import React, { useCallback, useEffect, useRef, useState } from "react";
import { NavLink, Navigate, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../auth.jsx";
import { get } from "../api.js";
import { t, otherLang, otherLangLabel, setLang } from "../i18n.js";
import { Avatar, Icon } from "./visuals.jsx";
import { Loading } from "./ui.jsx";

export function Brand({ light = false }) {
  return (
    <span className={`sc-brand${light ? " sc-brand--light" : ""}`}>
      <img src="/logo/sanad-word.png" alt="Sanad" className="sc-brand-word" />
      <span className="sc-brand-parts">Parts</span>
    </span>
  );
}

/** The frame of every signed-in page: the side menu (or the bar at the bottom on a phone) and the top bar. */
export default function Layout() {
  const auth = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [counts, setCounts] = useState({});
  const countsAt = useRef(0);

  // The numbers beside "Orders" and "Parts", refreshed as the seller moves about (at most every 20 s)
  // and every minute while the page stays open, so a new order shows without a click.
  const loadCounts = useCallback(async (force = false) => {
    if (!force && Date.now() - countsAt.current < 20000) return;
    countsAt.current = Date.now();
    try {
      const home = await get("/home");
      setCounts({ orders: home.toDo, late: home.late, refused: home.products.rejected });
    } catch {
      /* the page shows what went wrong */
    }
  }, []);
  useEffect(() => {
    if (auth.me) loadCounts();
  }, [auth.me, location.pathname, loadCounts]);
  useEffect(() => {
    if (!auth.me) return undefined;
    const id = window.setInterval(() => loadCounts(true), 60000);
    return () => window.clearInterval(id);
  }, [auth.me, loadCounts]);

  if (auth.loading) return <Loading />;
  if (!auth.me) return <Navigate to="/login" replace />;

  const items = [
    { to: "/today", label: "Today", icon: "home" },
    { to: "/orders", label: "Orders", icon: "cart", badge: counts.orders, alarm: counts.late > 0 },
    { to: "/parts", label: "Parts and stock", short: "Parts", icon: "layers", badge: counts.refused },
    auth.isOwner ? { to: "/parts/new", label: "Add a part", icon: "plus", desktopOnly: true } : null,
    auth.isOwner ? { to: "/statement", label: "Statement", icon: "wallet" } : null,
    { to: "/account", label: "Account", icon: "user" },
  ].filter(Boolean);

  const signOut = () => {
    auth.signOut();
    navigate("/login", { replace: true });
  };

  return (
    <div className="sc-shell">
      <aside className="sc-side">
        <div className="sc-side-brand">
          <Brand />
          <span className="sc-side-tag">{t("Seller centre")}</span>
        </div>
        <nav className="sc-nav" aria-label={t("Menu")}>
          {items.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === "/parts"}
              className={({ isActive }) => `sc-nav-item${isActive ? " is-active" : ""}${item.desktopOnly ? " is-desktop-only" : ""}`}
            >
              <Icon name={item.icon} size={19} />
              <span className="sc-nav-label">{t(item.label)}</span>
              <span className="sc-nav-short">{t(item.short || item.label)}</span>
              {item.badge ? (
                <span className={`sc-nav-badge${item.alarm ? " is-alarm" : ""}`} aria-label={t("{n} waiting", { n: item.badge })}>
                  {item.badge}
                </span>
              ) : null}
            </NavLink>
          ))}
        </nav>
        <div className="sc-side-foot">
          <button type="button" className="sc-nav-item" onClick={() => setLang(otherLang)}>
            <Icon name="globe" size={19} />
            <span className="sc-nav-label">{otherLangLabel}</span>
          </button>
          <button type="button" className="sc-nav-item" onClick={signOut}>
            <Icon name="logout" size={19} />
            <span className="sc-nav-label">{t("Sign out")}</span>
          </button>
        </div>
      </aside>

      <div className="sc-main">
        <header className="sc-top">
          <div className="sc-top-brand">
            <Brand />
          </div>
          <div className="sc-top-shop">
            <Avatar name={auth.seller.name} logo={auth.seller.logo} size={34} />
            <div className="sc-top-who">
              <strong dir="auto">{auth.seller.name}</strong>
              <span>
                {auth.user.name} · {t(auth.isOwner ? "Owner" : "Staff")}
              </span>
            </div>
          </div>
          <button type="button" className="sc-lang-btn" onClick={() => setLang(otherLang)}>
            {otherLangLabel}
          </button>
        </header>
        {auth.seller.status === "paused" ? (
          <div className="sc-banner">
            <Icon name="alert" size={18} />
            {t("Your shop is paused: customers cannot see your parts. Finish the orders you have, and talk to Sanad.")}
          </div>
        ) : null}
        <main className="sc-content">
          <Outlet context={{ refreshCounts: () => loadCounts(true) }} />
        </main>
      </div>
    </div>
  );
}
