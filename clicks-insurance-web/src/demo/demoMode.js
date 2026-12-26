// The portal's demo, opened only by a private link (/demo#<token>, see DemoGate.jsx).
//
// While the demo is on, every call api.js would send to the server is answered
// in the browser by demoApi.js on made-up data: nothing goes to the server and
// nothing is kept in localStorage. The tab remembers only that the demo is on
// and where the tour is (sessionStorage), so a reload stays in the demo.
// Leaving the demo forgets both and reloads the page at /sign-in.

const FLAG = "sanad-insurance-demo";
const TOUR = "sanad-insurance-demo-tour";

function read(key) {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key, value) {
  try {
    if (value == null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, value);
  } catch {
    /* private mode: the demo lasts until the page is reloaded */
  }
}

let onInMemory = false;

/** True while this tab is in the demo. */
export function demoOn() {
  return onInMemory || read(FLAG) === "1";
}

/** Turns the demo on for this tab, with the tour at its first step. */
export function enterDemo() {
  onInMemory = true;
  write(FLAG, "1");
  write(TOUR, "0");
}

/** Forgets the demo in this tab, without moving the page. */
export function forgetDemo() {
  onInMemory = false;
  write(FLAG, null);
  write(TOUR, null);
}

/** Leaves the demo: forgets it and starts the page again at the sign-in, so nothing of it stays in memory. */
export function leaveDemo() {
  forgetDemo();
  window.location.replace("/sign-in");
}

/** The tour's step (0 to 4), or null once it is skipped or finished. */
export function tourStep() {
  const v = read(TOUR);
  if (v == null || v === "off") return null;
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 && n <= 4 ? n : null;
}

export function setTourStep(step) {
  write(TOUR, step == null ? "off" : String(step));
}

export const DEMO_INSURER_NAME = "Demo Insurance Co.";
export const DEMO_CARS_ON_COVER = 36;
export const DEMO_SERVICES = ["Battery Replacement", "Flat Tire", "Towing", "Jump Start", "Fuel Delivery", "Lock Out"];
export const DEMO_TARGET_MINUTES = 45;

/** The demo's sign-in: a visitor who may look at everything and changes nothing real. */
export function demoSession() {
  const year = new Date().getUTCFullYear();
  return {
    accessToken: "demo",
    demo: true,
    dispatch_phone: "",
    user: { id: "demo-visitor", name: "Demo visitor", email: "", role: "viewer", roleLabel: "Viewer", two_step: false },
    rights: ["cases.view", "cases.open", "cars.view", "reports.view", "statement.view"],
    kind: "insurer",
    two_step_required: false,
    insurer: {
      id: "demo-insurer",
      name: DEMO_INSURER_NAME,
      kind: "insurer",
      currency: "QAR",
      timezone: "Asia/Qatar",
      cars_on_cover: DEMO_CARS_ON_COVER,
      coveredServices: DEMO_SERVICES,
      visitLimit: 20,
      towLimit: 8,
      responseTargetMinutes: DEMO_TARGET_MINUTES,
      contractStart: `${year - 1}-01-01T00:00:00.000Z`,
      contractEnd: `${year + 1}-12-31T00:00:00.000Z`,
      hotline: "",
    },
    job_types: DEMO_SERVICES,
  };
}
