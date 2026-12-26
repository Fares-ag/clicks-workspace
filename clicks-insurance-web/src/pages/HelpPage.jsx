// The page a car's QR sticker opens: /h/<code>. Public: no sign-in, no app,
// no cookies. The car is known from the code, so the driver says only where it
// is, what is wrong and a phone number. Sanad rings that phone before anyone
// is sent. The phone keeps a secret for its own request, so it can follow it
// and move on to the tracking page (/t/<token>) once there is one.
//
// Arabic works as on the tracking page: one text node a sentence, wording in
// locales/ar.js.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import MapView from "../components/MapView.jsx";
import { isArabic, switchLabel } from "../i18n.js";
import { phone as phoneText, setMarket } from "../format.js";
import "../track.css";
import "../help.css";

const BASE = (import.meta.env.VITE_API_BASE_URL || "/api").replace(/\/$/, "") + "/help";
const POLL_MS = 20000;
const PROBLEM_TEXT = {
  battery: "Battery",
  tyre: "Flat tyre",
  locked: "Locked out",
  fuel: "Out of fuel",
  accident: "Accident",
  tow: "Needs a tow",
  other: "Something else",
};
const ZONE = { QA: "Asia/Qatar", AE: "Asia/Dubai", EG: "Africa/Cairo" };
/** The ambulance, by country. */
const EMERGENCY = { QA: "999", AE: "998", EG: "123" };
const telOf = (number) => `tel:${String(number || "").replace(/[^\d+]/g, "")}`;

async function fetchJson(path, body) {
  const res = await fetch(`${BASE}${path}`, {
    method: body ? "POST" : "GET",
    credentials: "omit",
    cache: "no-store",
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, ok: res.ok, body: data || {} };
}

// The secret of this phone's own request; without storage it lives in the open page.
const keyOf = (code) => `sanad-help:${code}`;
function savedRequest(code) {
  try {
    return localStorage.getItem(keyOf(code)) || "";
  } catch {
    return "";
  }
}
function saveRequest(code, secret) {
  try {
    if (secret) localStorage.setItem(keyOf(code), secret);
    else localStorage.removeItem(keyOf(code));
  } catch {
    /* private mode */
  }
}

function switchLanguage() {
  const url = new URL(window.location.href);
  url.searchParams.set("lang", isArabic ? "en" : "ar");
  window.location.replace(url.toString());
}

function Page({ account, children }) {
  return (
    <div className="trk hlp">
      <header className="hlp-top">
        <img src="/logo-white.png" alt="Sanad RSA" />
        <div>
          {account?.name ? <span data-no-translate>{account.name}</span> : null}
          <button type="button" className="lang-switch on-dark" onClick={switchLanguage} data-no-translate>
            {switchLabel}
          </button>
        </div>
      </header>
      <main className="hlp-body">{children}</main>
    </div>
  );
}

function Call({ number, strong }) {
  if (!number) return null;
  return (
    <a className={`hlp-call${strong ? " strong" : ""}`} href={telOf(number)}>
      <span>Call us, any time</span>
      <b data-no-translate dir="ltr">
        {phoneText(number)}
      </b>
    </a>
  );
}

const COVER = {
  on: ["good", "This car is covered", "You pay only for parts, such as a new battery."],
  check: ["warn", "This car is on the list", "This visit may have a price. We tell you before anyone comes."],
  off: ["warn", "This car is not on cover today", "We can still help. We tell you the price before anyone comes."],
};

function CarBox({ view }) {
  const [kind, title, line] = COVER[view.cover] || COVER.check;
  return (
    <div className={`hlp-car ${kind}`} role="status">
      <div className="hlp-plate" data-no-translate>
        <bdi dir="ltr">{[view.car.plate, view.car.name].filter(Boolean).join(" · ")}</bdi>
      </div>
      <b>{title}</b>
      <span>{line}</span>
    </div>
  );
}

function Where({ point, setPoint, place, setPlace }) {
  const [state, setState] = useState("ask"); // ask, finding, found, refused, picked
  const [accuracy, setAccuracy] = useState(null);
  const find = useCallback(() => {
    if (!navigator.geolocation) return setState("refused");
    setState("finding");
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setPoint({ lat: p.coords.latitude, lng: p.coords.longitude });
        setAccuracy(Math.max(5, Math.round((p.coords.accuracy || 0) / 5) * 5));
        setState("found");
      },
      () => setState("refused"),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 }
    );
  }, [setPoint]);
  // Allowed on an earlier visit: no need to press again.
  useEffect(() => {
    navigator.permissions
      ?.query({ name: "geolocation" })
      .then((p) => p.state === "granted" && find())
      .catch(() => {});
  }, [find]);
  const pick = (p) => {
    setPoint(p);
    setState("picked");
  };
  const pins = useMemo(() => (point ? [{ id: "car", lat: point.lat, lng: point.lng, label: "Your car" }] : []), [point]);
  return (
    <section className="hlp-card" aria-label="Where is the car?">
      <h2>Where is the car?</h2>
      {state === "ask" || state === "finding" ? (
        <button type="button" className="hlp-locate" onClick={find} disabled={state === "finding"}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z" />
            <circle cx="12" cy="9.5" r="2.5" />
          </svg>
          <span>{state === "finding" ? "Finding you…" : "Use my phone's location"}</span>
        </button>
      ) : null}
      {state === "ask" ? (
        <button type="button" className="hlp-link" onClick={() => setState("refused")}>
          Show it on the map instead
        </button>
      ) : null}
      {state === "refused" || state === "found" || state === "picked" ? (
        <>
          <div className="trk-muted">
            {state === "found" ? (
              <span>{`From your phone, right to about ${accuracy} m. Tap the map to move the pin.`}</span>
            ) : state === "picked" ? (
              <span>Tap the map again to move the pin.</span>
            ) : (
              <span>Tap the map where the car is.</span>
            )}
          </div>
          <div className="hlp-map">
            <MapView pins={pins} height={230} onPick={pick} fitKey={state === "found" ? `f${point?.lat},${point?.lng}` : point ? "p" : ""} />
          </div>
          {state !== "found" ? (
            <button type="button" className="hlp-link" onClick={find}>
              Use my phone's location
            </button>
          ) : null}
        </>
      ) : null}
      <label className="hlp-field">
        <span>{point ? "Building, gate or landmark (optional)" : "Or type the place"}</span>
        <input value={place} onChange={(e) => setPlace(e.target.value)} maxLength={300} autoComplete="off" />
      </label>
    </section>
  );
}

/** What this phone's own request is doing, until it has a tracking page. */
function Sent({ state, phone }) {
  const on = state === "on_the_way";
  return (
    <div className="trk-hero">
      <div className="trk-tick" aria-hidden="true">
        <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
          <path d="M5 12.5l4.5 4.5L19 7.5" />
        </svg>
      </div>
      <h1 className="trk-h1">{on ? "On the way to you" : "We have your request"}</h1>
      <div className="trk-muted">{on ? "The technician will call you when close." : "Keep your phone near you. We will call you now, before we send a technician."}</div>
      {on ? null : <div className="trk-muted">Leave this page open. You can follow the technician on a map here.</div>}
      <div className="trk-tip">Stay with your car if it is safe. If you are on a main road, stand behind the barrier.</div>
      <Call number={phone} />
    </div>
  );
}

export default function HelpPage() {
  const { code } = useParams();
  const [view, setView] = useState(null);
  const [gone, setGone] = useState(null);
  const [error, setError] = useState("");
  const [secret, setSecret] = useState(() => savedRequest(code));
  const [request, setRequest] = useState(null);
  const [closed, setClosed] = useState("");
  const [point, setPoint] = useState(null);
  const [place, setPlace] = useState("");
  const [problem, setProblem] = useState("");
  const [details, setDetails] = useState("");
  const [phone, setPhone] = useState("");
  const [sending, setSending] = useState(false);
  const [problemWith, setProblemWith] = useState("");
  const followed = useRef(false);

  const load = useCallback(async () => {
    try {
      const res = await fetchJson(`/${encodeURIComponent(code)}`);
      if (res.ok) {
        // The map opens on the account's own country.
        setMarket(ZONE[res.body.country]);
        setView(res.body);
        setError("");
      } else if (res.status === 404) setGone(res.body);
      else setError(res.status === 429 ? "Too many tries. Wait a minute and try again." : "Something went wrong. Try again.");
    } catch {
      setError("No connection. Check your internet and try again.");
    }
  }, [code]);
  useEffect(() => {
    load();
  }, [load]);

  const forget = useCallback(() => {
    saveRequest(code, "");
    setSecret("");
    setRequest(null);
  }, [code]);

  const follow = useCallback(async () => {
    if (!secret) return;
    try {
      const res = await fetchJson(`/request/${encodeURIComponent(secret)}`);
      if (res.status === 404) return forget();
      if (!res.ok) return;
      const { state, track } = res.body;
      // An earlier request that has ended: this scan is a new breakdown.
      if (!followed.current && (state === "done" || state === "closed")) {
        forget();
        load();
        return;
      }
      followed.current = true;
      // A finished request with no tracking page (a car out of cover) ends here too.
      if (state === "closed" || (state === "done" && !track)) {
        setClosed(state);
        forget();
        load();
      } else if (track) {
        window.location.replace(`${track}?lang=${isArabic ? "ar" : "en"}`);
      } else setRequest(res.body);
    } catch {
      /* the page asks again by itself */
    }
  }, [secret, forget, load]);
  useEffect(() => {
    if (!secret) return undefined;
    follow();
    const timer = setInterval(() => document.visibilityState === "visible" && follow(), POLL_MS);
    const back = () => document.visibilityState === "visible" && follow();
    document.addEventListener("visibilitychange", back);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", back);
    };
  }, [secret, follow]);

  // What was missing may be there now.
  useEffect(() => {
    setProblemWith("");
  }, [point, place, problem, details, phone]);

  const send = async (e) => {
    e.preventDefault();
    if (sending) return;
    const missing = !point && place.trim().length < 3
      ? "Show where the car is on the map, or type the place."
      : !problem
        ? "Choose what is wrong."
        : problem === "other" && details.trim().length < 3
          ? "Say what is wrong."
          : phone.replace(/\D/g, "").length < 7
            ? "Enter your phone number, so we can call you."
            : "";
    setProblemWith(missing);
    if (missing) return;
    setSending(true);
    try {
      const res = await fetchJson(`/${encodeURIComponent(code)}`, {
        problem,
        details: details.trim(),
        phone,
        place: place.trim(),
        ...(point || {}),
      });
      if (res.ok) {
        saveRequest(code, res.body.request);
        followed.current = true;
        setClosed("");
        setRequest({ state: "received" });
        setSecret(res.body.request);
        window.scrollTo(0, 0);
      } else if (res.body.code === "ALREADY_OPEN") load();
      else if (res.status === 404) setGone(res.body);
      else setProblemWith(res.status >= 500 ? "Something went wrong. Try again, or call us." : res.body.message || "Something went wrong. Try again, or call us.");
    } catch {
      setProblemWith("No connection. Check your internet and try again, or call us.");
    } finally {
      setSending(false);
    }
  };

  if (gone) {
    return (
      <Page>
        <div className="trk-hero">
          <h1 className="trk-h1">This sticker is no longer in use</h1>
          <div className="trk-muted">We can still help. Call us and give us your plate number.</div>
          <Call number={gone.phone} strong />
        </div>
      </Page>
    );
  }
  if (!view || (secret && !request)) {
    return (
      <Page account={view?.account}>
        <div className="trk-hero">
          <div className="trk-muted">{error || "Loading…"}</div>
          {error ? (
            <button type="button" className="trk-send hlp-send" onClick={load}>
              Try again
            </button>
          ) : null}
        </div>
      </Page>
    );
  }
  if (request) {
    return (
      <Page account={view.account}>
        <Sent state={request.state} phone={view.phone} />
      </Page>
    );
  }
  if (view.busy) {
    return (
      <Page account={view.account}>
        <CarBox view={view} />
        <div className="trk-hero">
          <h1 className="trk-h1">Help has already been asked for this car</h1>
          <div className="trk-muted">If you have not heard from us, or something has changed, call us.</div>
          <Call number={view.phone} strong />
        </div>
      </Page>
    );
  }
  return (
    <Page account={view.account}>
      <h1 className="trk-h1">Get help with your car</h1>
      {closed === "closed" ? <div className="trk-error">Your last request was closed. Call us, or send a new one.</div> : null}
      {closed === "done" ? <div className="trk-tip">Your last request is finished. Send a new one if you need help again.</div> : null}
      <CarBox view={view} />
      <form onSubmit={send} noValidate>
        <Where point={point} setPoint={setPoint} place={place} setPlace={setPlace} />
        <section className="hlp-card" aria-label="What is wrong?">
          <h2>What is wrong?</h2>
          <div className="hlp-problems" role="radiogroup" aria-label="What is wrong?">
            {view.problems
              .filter((key) => PROBLEM_TEXT[key])
              .map((key) => (
                <button key={key} type="button" role="radio" aria-checked={problem === key} className={problem === key ? "on" : ""} onClick={() => setProblem(key)}>
                  {PROBLEM_TEXT[key]}
                </button>
              ))}
          </div>
          {problem === "accident" ? <div className="trk-tip">{`If anyone is hurt, call ${EMERGENCY[view.country] || "999"} first.`}</div> : null}
          {problem ? (
            <label className="hlp-field">
              <span>{problem === "other" ? "Say what is wrong" : "Anything we should know? (optional)"}</span>
              <input value={details} onChange={(e) => setDetails(e.target.value)} maxLength={300} autoComplete="off" />
            </label>
          ) : null}
        </section>
        <section className="hlp-card" aria-label="Your phone number">
          <h2>Your phone number</h2>
          <input className="hlp-phone" type="tel" inputMode="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={30} aria-label="Your phone number" />
          <div className="trk-muted">We call this number before we send a technician.</div>
        </section>
        {problemWith ? (
          <div className="trk-error" role="alert">
            {problemWith}
          </div>
        ) : null}
        <button type="submit" className="trk-send hlp-send" disabled={sending}>
          {sending ? "Sending…" : "Send for help"}
        </button>
      </form>
      <Call number={view.phone} />
      <div className="trk-by">Sanad RSA uses your location and phone number only to help with this request.</div>
    </Page>
  );
}
