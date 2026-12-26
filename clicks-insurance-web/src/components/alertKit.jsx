// What the bell, the alerts page and the settings page share: one coloured
// icon per event, the short beep, and the desktop notification.
import "../alerts.css";

const ICONS = {
  case_opened: <><path d="M7 3h8l4 4v14H7z" /><path d="M14 3v5h5M12 11v6M9 14h6" /></>,
  not_covered: <><circle cx="12" cy="12" r="9" /><path d="M6 6l12 12" /></>,
  on_the_way: <><path d="M5 16V11l2-5h10l2 5v5" /><path d="M3 16h18v2H3z" /><circle cx="7.5" cy="13.5" r="1" /><circle cx="16.5" cy="13.5" r="1" /></>,
  arrived: <><circle cx="12" cy="10" r="3" /><path d="M12 21s7-6.2 7-11a7 7 0 10-14 0c0 4.8 7 11 7 11z" /></>,
  finished: <><circle cx="12" cy="12" r="9" /><path d="M8 12.5l3 3 5-6" /></>,
  running_late: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  cancelled: <><circle cx="12" cy="12" r="9" /><path d="M9 9l6 6M15 9l-6 6" /></>,
  cover_ending: <><path d="M12 3l7 3v6c0 4.5-3 7.7-7 9-4-1.3-7-4.5-7-9V6z" /><path d="M12 8v5M12 16h.01" /></>,
  contract_ending: <><rect x="4" y="5" width="16" height="15" rx="2" /><path d="M8 3v4M16 3v4M4 10h16M12 13v3" /></>,
  car_coming: <><path d="M3 13l2-5h12l3 5v4H3z" /><circle cx="7.5" cy="17" r="1.5" /><circle cx="16.5" cy="17" r="1.5" /><path d="M21 9l-2 2 2 2" /></>,
};

export const BELL = (
  <>
    <path d="M6 16V11a6 6 0 1112 0v5l1.5 2h-15z" />
    <path d="M10 20a2 2 0 004 0" />
  </>
);

export function Svg({ children, size = 18 }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

/** The event's icon in its colour (alerts.css: .ev-<event>). */
export function EventIcon({ event }) {
  return (
    <span className={`ev ev-${event}`}>
      <Svg size={17}>{ICONS[event] || ICONS.case_opened}</Svg>
    </span>
  );
}

// ---- sound: a short two-note beep made in the browser (no audio file) ----
let audio = null;

/** Browsers start sound only after a click: call this on one. */
export function primeSound() {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    if (!audio) audio = new Ctx();
    if (audio.state === "suspended") audio.resume();
  } catch {
    /* no sound on this browser */
  }
}

export function beep() {
  try {
    if (!audio || audio.state !== "running") return;
    const start = audio.currentTime;
    [880, 1320].forEach((freq, i) => {
      const at = start + i * 0.17;
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.2, at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.15);
      osc.connect(gain);
      gain.connect(audio.destination);
      osc.start(at);
      osc.stop(at + 0.16);
    });
  } catch {
    /* no sound */
  }
}

// ---- desktop notifications ----
const ASKED_KEY = "sanad-insurance-desktop-alerts-asked";

export function desktopState() {
  if (typeof window === "undefined" || !("Notification" in window)) return "unsupported";
  return window.Notification.permission; // "default" | "granted" | "denied"
}

export function desktopAsked() {
  try {
    return localStorage.getItem(ASKED_KEY) === "1";
  } catch {
    return true;
  }
}

/** Ask the browser once; the answer is kept by the browser. */
export async function askDesktop() {
  try {
    localStorage.setItem(ASKED_KEY, "1");
  } catch {
    /* ignore */
  }
  if (desktopState() !== "default") return desktopState();
  try {
    return await window.Notification.requestPermission();
  } catch {
    return desktopState();
  }
}

export function showDesktop(alert, open) {
  if (desktopState() !== "granted") return;
  try {
    const n = new window.Notification(alert.title, { body: alert.body, tag: alert.id, icon: "/favicon.png" });
    n.onclick = () => {
      window.focus();
      open(alert);
      n.close();
    };
  } catch {
    /* some browsers only notify from a service worker */
  }
}
