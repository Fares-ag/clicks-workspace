// The driver's tracking page: /t/<token>, opened from a text message.
// Public: no sign-in, no saved session, no cookies. It shows the van coming,
// the arrival time and the steps, and after the job a rating form for 7 days.
// Never shown here (the server does not send them): the technician's name,
// phone or photo, or any price.
//
// Arabic: the page starts in Arabic when the link has ?lang=ar (i18n.js), and
// every English text below has its Arabic in locales/ar.js. Each sentence is
// one text node, so the dictionary can find it.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import MapView from "../components/MapView.jsx";
import { isArabic, locale, switchLabel } from "../i18n.js";
import { ago, service as serviceName } from "../format.js";
import "../track.css";

const BASE = (import.meta.env.VITE_API_BASE_URL || "/api").replace(/\/$/, "") + "/track";
const POLL_MS = 20000;
const TAGS = [
  ["quick", "Came quickly"],
  ["polite", "Polite"],
  ["clear", "Explained clearly"],
  ["careful", "Took care of the car"],
];
const STEP_TEXT = {
  received: "Request received",
  assigned: "A Sanad technician took the job",
  on_the_way: "On the way to you",
  arrived: "Arrived",
  done: "Job done",
};
const STATE_STEP = { received: 0, on_the_way: 2, arrived: 3, done: 4 };

/** "22:12" on the phone's own clock. */
const hhmm = (d) =>
  d ? new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(d)) : "";

const telOf = (number) => `tel:${String(number || "").replace(/[^\d+]/g, "")}`;

async function fetchJson(url, options = {}) {
  const res = await fetch(url, {
    ...options,
    credentials: "omit",
    cache: "no-store",
    headers: options.body ? { "Content-Type": "application/json" } : undefined,
  });
  let body = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  return { status: res.status, ok: res.ok, body: body || {} };
}

/** The language switch: the link's own ?lang decides on this page. */
function switchLanguage() {
  const url = new URL(window.location.href);
  url.searchParams.set("lang", isArabic ? "en" : "ar");
  window.location.replace(url.toString());
}

function TopBar({ insurer }) {
  return (
    <header className="trk-top">
      {insurer?.logo ? (
        <img className="trk-logo" src={insurer.logo} alt={insurer.name || ""} />
      ) : (
        <span className="trk-name" data-no-translate>
          {insurer?.name || ""}
        </span>
      )}
      <button type="button" className="lang-switch" onClick={switchLanguage} data-no-translate>
        {switchLabel}
      </button>
    </header>
  );
}

function Steps({ steps, state }) {
  let current = STATE_STEP[state] ?? 0;
  if (state === "received" && steps.find((s) => s.key === "assigned")?.at) current = 1;
  const shown = steps.filter((s) => s.key !== "done" || state === "done");
  return (
    <ol className="trk-steps">
      {shown.map((s, i) => {
        const done = !!s.at || i < current;
        const now = i === current && state !== "done";
        return (
          <li key={s.key} className={now ? "now" : done ? "done" : "todo"}>
            <span className="dot" aria-hidden="true" />
            <span className="what">{STEP_TEXT[s.key]}</span>
            <span className="at">{s.at ? hhmm(s.at) : ""}</span>
          </li>
        );
      })}
    </ol>
  );
}

function Footer({ insurer }) {
  const name = insurer?.name || "";
  return (
    <>
      {insurer?.hotline ? (
        <a className="trk-call" href={telOf(insurer.hotline)}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2" />
          </svg>
          <span>{`Call ${name} assistance`}</span>
        </a>
      ) : null}
      <div className="trk-by">{name ? `Roadside help by Sanad RSA for ${name}` : "Roadside help by Sanad RSA"}</div>
    </>
  );
}

function Rating({ token, insurer, onEnded }) {
  const [score, setScore] = useState(null);
  const [tags, setTags] = useState([]);
  const [comment, setComment] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [thanks, setThanks] = useState(false);

  const toggle = (key) => setTags((list) => (list.includes(key) ? list.filter((k) => k !== key) : [...list, key]));

  const send = async () => {
    if (score == null || sending) return;
    setSending(true);
    setError("");
    try {
      const res = await fetchJson(`${BASE}/${encodeURIComponent(token)}/rating`, {
        method: "POST",
        body: JSON.stringify({ score, tags, comment: comment.trim() }),
      });
      if (res.ok || res.body.code === "ALREADY_RATED") setThanks(true);
      else if (res.status === 404) onEnded();
      else setError(res.status === 429 ? "Too many tries. Wait a minute and try again." : "Something went wrong. Try again.");
    } catch {
      setError("No connection. Check your internet and try again.");
    } finally {
      setSending(false);
    }
  };

  if (thanks) return <ThankYou insurer={insurer} />;
  return (
    <section className="trk-rate">
      <div className="trk-rate-title">How did we do?</div>
      <div className="trk-muted">0 is poor, 10 is excellent</div>
      <div className="trk-score" role="radiogroup" aria-label="Score out of 10" data-no-translate>
        {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
          <button key={n} type="button" role="radio" aria-checked={score === n} className={score === n ? "on" : ""} onClick={() => setScore(n)}>
            {new Intl.NumberFormat(locale).format(n)}
          </button>
        ))}
      </div>
      <div className="trk-tags">
        {TAGS.map(([key, label]) => (
          <button key={key} type="button" aria-pressed={tags.includes(key)} className={tags.includes(key) ? "on" : ""} onClick={() => toggle(key)}>
            {label}
          </button>
        ))}
      </div>
      <label className="trk-comment">
        <span>Anything to add? (optional)</span>
        <textarea rows={3} maxLength={500} value={comment} onChange={(e) => setComment(e.target.value)} />
      </label>
      {error ? <div className="trk-error">{error}</div> : null}
      <button type="button" className="trk-send" disabled={score == null || sending} onClick={send}>
        {sending ? "Sending…" : "Send"}
      </button>
    </section>
  );
}

function ThankYou() {
  return (
    <section className="trk-thanks">
      <div className="trk-rate-title">Thank you</div>
      <div className="trk-muted">Your rating has been sent.</div>
    </section>
  );
}

function Ended() {
  return (
    <div className="trk">
      <header className="trk-top">
        <span className="trk-name">Sanad RSA</span>
        <button type="button" className="lang-switch" onClick={switchLanguage} data-no-translate>
          {switchLabel}
        </button>
      </header>
      <main className="trk-body trk-center">
        <h1 className="trk-h1">This link has ended.</h1>
        <div className="trk-by">Roadside help by Sanad RSA</div>
      </main>
    </div>
  );
}

const SAFETY = "Stay with your car if it is safe. If you are on a main road, stand behind the barrier.";

/** A dealership's tow: where the car is going, and, until the technician arrives, the other centres to pick. */
function BranchChoice({ token, branch, onChanged, onEnded }) {
  const [picked, setPicked] = useState(branch.current.id);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => setPicked(branch.current.id), [branch.current.id]);

  const save = async () => {
    if (!picked || picked === branch.current.id || saving) return;
    setSaving(true);
    setError("");
    try {
      const res = await fetchJson(`${BASE}/${encodeURIComponent(token)}/branch`, { method: "POST", body: JSON.stringify({ branch_id: picked }) });
      if (res.ok) {
        setSaved(true);
        onChanged();
      } else if (res.status === 404) onEnded();
      else if (res.body.code === "TOO_LATE") setError("The technician is already with the car. Call us to change where it goes.");
      else setError(res.status === 429 ? "Too many tries. Wait a minute and try again." : "Something went wrong. Try again.");
    } catch {
      setError("No connection. Check your internet and try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="trk-branch">
      <div className="trk-rate-title">Where your car is going</div>
      {branch.can_choose ? (
        <>
          <div className="trk-muted">Choose the service centre. You can change it until the technician arrives.</div>
          <div className="trk-places" role="radiogroup" aria-label="Service centre">
            {branch.places.map((p) => (
              <label key={p.id} className={picked === p.id ? "on" : ""}>
                <input type="radio" name="branch" value={p.id} checked={picked === p.id} onChange={() => setPicked(p.id)} />
                <span className="name" data-no-translate>
                  {p.name}
                </span>
                <span className="meta" data-no-translate>
                  {[p.address, p.hours, p.distance_km != null ? `${p.distance_km} km` : ""].filter(Boolean).join(" · ")}
                </span>
              </label>
            ))}
          </div>
          {error ? <div className="trk-error">{error}</div> : null}
          <button type="button" className="trk-send" disabled={saving || picked === branch.current.id} onClick={save}>
            {saving ? "Saving…" : saved && picked === branch.current.id ? "Saved" : "Save"}
          </button>
        </>
      ) : (
        <div className="trk-muted">
          <span>Your car will be taken to</span>{" "}
          <b data-no-translate>{branch.current.name}</b>
          {branch.current.address ? <span data-no-translate>{` · ${branch.current.address}`}</span> : null}
        </div>
      )}
    </section>
  );
}

export default function TrackPage() {
  const { token } = useParams();
  const [data, setData] = useState(null);
  const [ended, setEnded] = useState(false);
  const [error, setError] = useState("");
  const [now, setNow] = useState(Date.now());
  const live = useRef(true);

  const load = useCallback(async () => {
    try {
      const res = await fetchJson(`${BASE}/${encodeURIComponent(token)}`);
      if (!live.current) return;
      if (res.status === 404) {
        setEnded(true);
        return;
      }
      if (!res.ok) {
        setError(res.status === 429 ? "Too many requests. The page tries again by itself." : "Something went wrong. The page tries again by itself.");
        return;
      }
      setData(res.body);
      setError("");
      setNow(Date.now());
    } catch {
      if (live.current) setError("No connection. The page tries again by itself.");
    }
  }, [token]);

  useEffect(() => {
    live.current = true;
    load();
    return () => {
      live.current = false;
    };
  }, [load]);

  // Every 20 seconds while the page is in view and the job is not done.
  const polling = !ended && data?.state !== "done";
  useEffect(() => {
    if (!polling) return undefined;
    let timer = null;
    const start = () => {
      if (!timer) timer = setInterval(load, POLL_MS);
    };
    const stop = () => {
      clearInterval(timer);
      timer = null;
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        load();
        start();
      } else stop();
    };
    if (document.visibilityState === "visible") start();
    document.addEventListener("visibilitychange", onVisibility);
    const tick = setInterval(() => setNow(Date.now()), 5000);
    return () => {
      stop();
      clearInterval(tick);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [polling, load]);

  const van = data?.van;
  const carPoint = data?.car;
  const onTheWay = data?.state === "on_the_way";
  const pins = useMemo(() => (carPoint ? [{ id: "car", lat: carPoint.lat, lng: carPoint.lng, label: "Your car" }] : []), [carPoint?.lat, carPoint?.lng]);
  const techs = useMemo(
    () => (onTheWay && van ? [{ id: "van", lat: van.lat, lng: van.lng, to: carPoint || null }] : []),
    [onTheWay, van?.lat, van?.lng, carPoint]
  );

  if (ended) return <Ended />;
  if (!data) {
    return (
      <div className="trk">
        <main className="trk-body trk-center">
          <div className="trk-muted">{error || "Loading…"}</div>
        </main>
      </div>
    );
  }

  const { insurer, steps = [], state, eta, service, plate } = data;
  const at = (key) => steps.find((s) => s.key === key)?.at || null;
  const serviceLabel = serviceName(service?.key) || service?.label || "";
  const facts = (
    <div className="trk-facts">
      {[serviceLabel ? <span key="s">{serviceLabel}</span> : null, plate ? <span key="p" className="plate">{plate}</span> : null]
        .filter(Boolean)
        .reduce((list, el, i) => (i ? [...list, <span key={`d${i}`} aria-hidden="true"> · </span>, el] : [el]), [])}
    </div>
  );

  if (state === "done") {
    const arrivedAt = at("arrived") || at("done");
    const asked = at("received");
    const took = arrivedAt && asked ? Math.max(1, Math.round((new Date(arrivedAt) - new Date(asked)) / 60000)) : null;
    return (
      <div className="trk">
        <TopBar insurer={insurer} />
        <main className="trk-body">
          <div className="trk-hero">
            <div className="trk-tick" aria-hidden="true">
              <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                <path d="M5 12.5l4.5 4.5L19 7.5" />
              </svg>
            </div>
            <h1 className="trk-h1">Your car is sorted</h1>
            {arrivedAt ? (
              <div className="trk-muted">
                {took != null
                  ? `Help arrived at ${hhmm(arrivedAt)}, ${took} ${took === 1 ? "minute" : "minutes"} after you asked.`
                  : `Help arrived at ${hhmm(arrivedAt)}.`}
              </div>
            ) : null}
            {facts}
          </div>
          {data.rating?.given ? <ThankYou insurer={insurer} /> : <Rating token={token} insurer={insurer} onEnded={() => setEnded(true)} />}
          <div className="trk-note">
            {insurer?.name
              ? `Answering is optional. Your answer goes to Sanad RSA. ${insurer.name} gets only overall results, never your answer. This page closes in 7 days.`
              : "Answering is optional. Your answer goes to Sanad RSA. This page closes in 7 days."}
          </div>
          <Footer insurer={insurer} />
        </main>
      </div>
    );
  }

  let label = "Request received";
  let headline = at("assigned") ? "A Sanad technician took the job" : "Finding the nearest technician";
  let sub = at("assigned") ? "They will set off shortly" : "";
  if (state === "on_the_way") {
    label = "On the way";
    headline = eta ? `Arriving in about ${eta.minutes} min` : "On the way to you";
    sub = eta ? `Around ${hhmm(eta.at)}` : "";
  } else if (state === "arrived") {
    label = "Arrived";
    headline = "The technician is with your car";
    sub = at("arrived") ? `Arrived at ${hhmm(at("arrived"))}` : "";
  }

  const showMap = state !== "arrived" && (carPoint || van);
  return (
    <div className="trk">
      <TopBar insurer={insurer} />
      {showMap ? (
        <div className="trk-map" role="img" aria-label="Map showing the van on its way to your car">
          <MapView pins={pins} techs={techs} height={330} fitKey={`${van ? "v" : ""}${carPoint ? "c" : ""}`} />
          {onTheWay ? (
            <div className="trk-seen">{van ? `Van position updated ${ago(van.at, now)}` : "Waiting for the van's position"}</div>
          ) : null}
        </div>
      ) : null}
      <main className={`trk-body${showMap ? " trk-sheet" : ""}`}>
        {state === "arrived" ? (
          <div className="trk-tick" aria-hidden="true">
            <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
              <path d="M5 12.5l4.5 4.5L19 7.5" />
            </svg>
          </div>
        ) : null}
        <div>
          <div className={`trk-label ${state}`}>{label}</div>
          <h1 className="trk-h1">{headline}</h1>
          <div className="trk-muted trk-line">
            {sub ? <span>{sub}</span> : null}
            {sub && (serviceLabel || plate) ? <span aria-hidden="true"> · </span> : null}
            {facts}
          </div>
        </div>
        <Steps steps={steps} state={state} />
        {data.branch ? <BranchChoice token={token} branch={data.branch} onChanged={load} onEnded={() => setEnded(true)} /> : null}
        {error ? <div className="trk-error">{error}</div> : null}
        <div className="trk-tip">{SAFETY}</div>
        <Footer insurer={insurer} />
      </main>
    </div>
  );
}
