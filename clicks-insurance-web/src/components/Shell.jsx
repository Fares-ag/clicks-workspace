import { useEffect, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import Icon from "./Icons.jsx";
import { count, initials, phone as phoneText } from "../format.js";

const NAV = [
  { to: "/", icon: "live", text: "Live cases", end: true },
  { to: "/open", icon: "plus", text: "Open a case" },
  { to: "/cases", icon: "list", text: "All cases" },
  { to: "/cars", icon: "car", text: "Covered cars" },
  { to: "/reports", icon: "chart", text: "Reports" },
  { to: "/statement", icon: "doc", text: "Statement" },
];

export default function Shell({ session, onSignOut, children }) {
  const [open, setOpen] = useState(false);
  const location = useLocation();
  useEffect(() => setOpen(false), [location.pathname]);
  const { insurer, user } = session;
  const phone = session.dispatch_phone;

  return (
    <div className="app">
      <aside className={`side${open ? " open" : ""}`}>
        <div className="logo">
          <img src="/logo-white.png" alt="Sanad RSA" />
          <span className="tag">Insurance</span>
        </div>
        <nav className="nav" aria-label="Main">
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end}>
              <Icon name={n.icon} />
              {n.text}
            </NavLink>
          ))}
        </nav>
        <div className="help">
          <b>Sanad dispatch, 24/7</b>
          Call the desk about any open case.
          {phone ? (
            <div>
              <a href={`tel:${phone}`}>{phoneText(phone)}</a>
            </div>
          ) : null}
        </div>
        <button type="button" className="out" onClick={onSignOut}>
          Sign out
        </button>
      </aside>

      <header className="top">
        <div className="co">
          <button type="button" className="burger" onClick={() => setOpen((v) => !v)} aria-label="Menu">
            <Icon name="menu" size={20} />
          </button>
          <i>{initials(insurer.name)}</i>
          <div>
            <b>{insurer.name}</b>
            <span>
              {count(insurer.cars_on_cover)} {insurer.cars_on_cover === 1 ? "car" : "cars"} on cover
            </span>
          </div>
        </div>
        <div className="who">
          <div>
            <b>{user.name}</b>
            <span>{user.role === "owner" ? "Account owner" : "Claims team"}</span>
          </div>
          <i>{initials(user.name)}</i>
        </div>
      </header>

      <main className="main">{children}</main>
    </div>
  );
}
