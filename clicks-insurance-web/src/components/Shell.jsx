import { useEffect, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import Icon from "./Icons.jsx";
import { count, initials, phone as phoneText } from "../format.js";
import { isDealer, roleName, t } from "../terms.js";
import { isArabic, setLang, switchLabel } from "../i18n.js";
import AlertBell from "./AlertBell.jsx";
// The demo (a private link): its banner, tour and side box (demo/DemoFrame.jsx).
import { DemoBar, DemoHelp, DemoTour } from "../demo/DemoFrame.jsx";
import { leaveDemo } from "../demo/demoMode.js";

const NAV = [
  { to: "/", icon: "live", text: "Live cases", end: true },
  { to: "/open", icon: "plus", text: "Open a case" },
  // Dealerships only: enrol a car at handover (Sales and Head office).
  { to: "/enrol", icon: "plus", text: "Enrol a car", dealer: true, right: "cars.enrol" },
  { to: "/cases", icon: "list", text: "All cases" },
  { to: "/cars", icon: "car", text: "Covered cars", word: "coveredCars" },
  // Dealerships only: cars on their way to a service centre, and the visits our technicians advise.
  { to: "/incoming", icon: "clock", text: "Incoming", dealer: true, right: "incoming.view" },
  { to: "/hire-cars", icon: "car", text: "Hire cars and returns", dealer: true, right: "incoming.view" },
  { to: "/visits-advised", icon: "check", text: "Visits advised", dealer: true, right: "visits.view" },
  { to: "/branches", icon: "live", text: "Branches and plans", dealer: true },
  // Insurers only: the garages a towed car may go to, the rules that pick one, and the plans.
  { to: "/garages", icon: "live", text: "Garages and tow rules", insurer: true },
  { to: "/reports", icon: "chart", text: "Reports" },
  { to: "/statement", icon: "doc", text: "Statement" },
];

// The account: its people, its history and your own sign-in (Team and Activity are the owner's).
const ACCOUNT_NAV = [
  { to: "/team", icon: "team", text: "Team", right: "team.manage" },
  { to: "/activity", icon: "list", text: "Activity", right: "activity.view" },
  { to: "/security", icon: "lock", text: "Sign-in and security" },
];

/** A nav entry this login may see: dealer-only entries for dealerships, and its role's rights when /me gives them. */
function shownTo(n, session) {
  if (n.dealer && !isDealer()) return false;
  if (n.insurer && isDealer()) return false;
  const rights = session.rights || session.user?.rights;
  return !n.right || !Array.isArray(rights) || rights.includes(n.right);
}

export default function Shell({ session, onSignOut, children }) {
  const [open, setOpen] = useState(false);
  const location = useLocation();
  useEffect(() => setOpen(false), [location.pathname]);
  const { insurer, user } = session;
  const phone = session.dispatch_phone;
  const demo = !!session.demo;

  return (
    <div className={`app${demo ? " demo-on" : ""}`}>
      {demo ? <DemoBar /> : null}
      <aside className={`side${open ? " open" : ""}`}>
        <div className="logo">
          <img src="/logo-white.png" alt="Sanad RSA" />
          <span className="tag">{t("tag")}</span>
        </div>
        <nav className="nav" aria-label="Main">
          {NAV.filter((n) => shownTo(n, session)).map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end}>
              <Icon name={n.icon} />
              {n.word ? t(n.word) : n.text}
            </NavLink>
          ))}
          {demo ? null : <div className="nav-section">Account</div>}
          {(demo ? [] : ACCOUNT_NAV).filter((n) => !n.right || (session.rights || []).includes(n.right)).map((n) => (
            <NavLink key={n.to} to={n.to}>
              <Icon name={n.icon} />
              {n.text}
            </NavLink>
          ))}
        </nav>
        {demo ? <DemoHelp /> : <div className="help">
          <b>Sanad dispatch, 24/7</b>
          Call the desk about any open case.
          {phone ? (
            <div>
              <a href={`tel:${phone}`}>{phoneText(phone)}</a>
            </div>
          ) : null}
        </div>}
        {demo ? (
          <button type="button" className="out" onClick={leaveDemo}>
            Leave the demo
          </button>
        ) : (
          <button type="button" className="out" onClick={onSignOut}>
            Sign out
          </button>
        )}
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
          <button type="button" className="lang-switch" onClick={() => setLang(isArabic ? "en" : "ar")} data-no-translate>
            {switchLabel}
          </button>
          <AlertBell />
          <div>
            <b>{user.name}</b>
            <span>{demo ? "Can see everything, changes nothing real" : roleName(user.role)}</span>
          </div>
          <i>{initials(user.name)}</i>
        </div>
      </header>

      <main className="main">{children}</main>
      {demo ? <DemoTour /> : null}
    </div>
  );
}
