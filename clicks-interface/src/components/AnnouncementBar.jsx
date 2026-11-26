import React, { useState } from "react";
import { useGetAnnouncementsQuery } from "../store/superInsightsApi";
import "./AnnouncementBar.css";

/**
 * What head office has told this country's staff: a strip at the top of the
 * country admin. Each person can put one away; it stays away on that browser.
 */
const STORE = "sanad.announcements.dismissed";

function readDismissed() {
  try {
    return JSON.parse(window.localStorage.getItem(STORE) || "[]");
  } catch {
    return [];
  }
}

function AnnouncementBar() {
  const { data } = useGetAnnouncementsQuery(undefined, { pollingInterval: 5 * 60 * 1000 });
  const [dismissed, setDismissed] = useState(readDismissed);
  const showing = (data?.announcements || []).filter((a) => !dismissed.includes(a.id));
  if (!showing.length) return null;

  const dismiss = (id) => {
    const next = [...dismissed, id].slice(-50);
    setDismissed(next);
    try {
      window.localStorage.setItem(STORE, JSON.stringify(next));
    } catch {
      /* a private window: it stays away until the page is reloaded */
    }
  };

  return (
    <div className="announcement-bar" role="region" aria-label="From head office">
      {showing.map((a) => (
        <div key={a.id} className={`announcement${a.tone === "important" ? " announcement--important" : ""}`}>
          <span className="announcement-from">From head office</span>
          <span className="announcement-text">
            <strong>{a.title}</strong>
            {a.body ? ` ${a.body}` : ""}
          </span>
          <button type="button" className="announcement-close" onClick={() => dismiss(a.id)} aria-label={`Put away: ${a.title}`}>
            Got it
          </button>
        </div>
      ))}
    </div>
  );
}

export default AnnouncementBar;
