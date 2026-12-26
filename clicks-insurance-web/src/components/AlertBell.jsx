// The bell in the top bar: unread alerts, the newest first. It asks the
// server every 20 seconds; a new alert beeps and, when the browser allows
// it, shows a desktop notification.
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../api.js";
import { ago } from "../format.js";
import { BELL, EventIcon, Svg, askDesktop, beep, desktopAsked, desktopState, primeSound, showDesktop } from "./alertKit.jsx";
import { demoOn } from "../demo/demoMode.js";

const POLL_MS = 20000;
const SHOWN = 8;

export default function AlertBell() {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [list, setList] = useState([]);
  const [unread, setUnread] = useState(0);
  const [desktop, setDesktop] = useState(() => desktopState());
  const [asked, setAsked] = useState(() => desktopAsked());
  const seen = useRef(null); // ids already shown; null until the first answer
  const box = useRef(null);

  const openAlert = useCallback(
    (a) => {
      setOpen(false);
      if (!a.read) {
        api.readAlerts({ ids: [a.id] }).then((r) => setUnread(r.unread)).catch(() => {});
        setList((l) => l.map((x) => (x.id === a.id ? { ...x, read: true } : x)));
      }
      navigate(a.link || "/alerts");
    },
    [navigate]
  );

  const load = useCallback(async () => {
    try {
      const data = await api.alerts({ limit: SHOWN });
      const fresh = data.alerts.filter((a) => !a.read && seen.current && !seen.current.has(a.id));
      if (!seen.current) seen.current = new Set();
      data.alerts.forEach((a) => seen.current.add(a.id));
      setList(data.alerts);
      setUnread(data.unread);
      // The demo shows sample alerts only: no sound, no desktop notification.
      if (fresh.length && !demoOn()) {
        beep();
        fresh.slice(0, 3).forEach((a) => showDesktop(a, openAlert));
      }
    } catch {
      /* the next poll tries again; a sign-out is handled by api.js */
    }
  }, [openAlert]);

  useEffect(() => {
    load();
    const timer = setInterval(load, POLL_MS);
    // Sound can start only after a click on the page.
    const prime = () => primeSound();
    window.addEventListener("pointerdown", prime, { once: true });
    window.addEventListener("keydown", prime, { once: true });
    return () => {
      clearInterval(timer);
      window.removeEventListener("pointerdown", prime);
      window.removeEventListener("keydown", prime);
    };
  }, [load]);

  useEffect(() => {
    if (!open) return undefined;
    const outside = (e) => box.current && !box.current.contains(e.target) && setOpen(false);
    const esc = (e) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", outside);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", outside);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  const toggle = () => {
    primeSound();
    setOpen((v) => !v);
    if (!open) load();
  };

  const readAll = async () => {
    try {
      const r = await api.readAlerts({ all: true });
      setUnread(r.unread);
      setList((l) => l.map((x) => ({ ...x, read: true })));
    } catch {
      /* try again later */
    }
  };

  const turnOn = async () => {
    const answer = await askDesktop();
    setAsked(true);
    setDesktop(answer);
  };

  return (
    <span className="bell" ref={box}>
      <button
        type="button"
        className={`bell-btn${unread ? " has" : ""}`}
        onClick={toggle}
        aria-label={unread ? `Alerts, ${unread} unread` : "Alerts"}
        aria-expanded={open}
      >
        <Svg size={20}>{BELL}</Svg>
        {unread ? <b className="bell-n">{unread > 99 ? "99+" : unread}</b> : null}
      </button>
      {open ? (
        <div className="bell-drop" role="dialog" aria-label="Alerts">
          <div className="bell-hd">
            <b>Alerts</b>
            {unread ? (
              <button type="button" className="link" onClick={readAll}>
                Mark all as read
              </button>
            ) : null}
          </div>
          {desktop === "default" && !asked && !demoOn() ? (
            <div className="bell-ask">
              <span>Get a desktop alert when something happens on a case, even in another tab.</span>
              <button type="button" className="btn sm" onClick={turnOn}>
                Turn on desktop alerts
              </button>
            </div>
          ) : null}
          <div className="bell-list">
            {list.length ? (
              list.map((a) => (
                <button type="button" key={a.id} className={`bell-row${a.read ? "" : " new"}`} onClick={() => openAlert(a)}>
                  <EventIcon event={a.event} />
                  <span className="bell-tx">
                    <b>{a.title}</b>
                    <span>{a.body}</span>
                    <small>{ago(a.createdAt)}</small>
                  </span>
                </button>
              ))
            ) : (
              <div className="bell-none">No alerts yet. They appear here as your cases move.</div>
            )}
          </div>
          <div className="bell-ft">
            <Link to="/alerts" onClick={() => setOpen(false)}>
              See all alerts
            </Link>
            <Link to="/alerts/settings" onClick={() => setOpen(false)}>
              Alert settings
            </Link>
          </div>
        </div>
      ) : null}
    </span>
  );
}
