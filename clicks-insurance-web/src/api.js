// Every call the portal makes. The sign-in is kept in this browser: for the
// tab only, or until sign-out when "Keep me signed in" is ticked.
import { reportError } from "./sentry.js";
// The demo (a private link): every call is answered in the browser instead (demo/demoApi.js).
import { demoOn, demoSession } from "./demo/demoMode.js";

const BASE = (import.meta.env.VITE_API_BASE_URL || "/api").replace(/\/$/, "") + "/insurer";
const KEY = "sanad-insurance-sign-in";

let onSignedOut = () => {};
export function whenSignedOut(fn) {
  onSignedOut = fn;
}

export function savedSignIn() {
  if (demoOn()) return demoSession();
  try {
    return JSON.parse(sessionStorage.getItem(KEY) || localStorage.getItem(KEY) || "null");
  } catch {
    return null;
  }
}

export function keepSignIn(data, remember) {
  // The demo keeps nothing, and never touches a real sign-in kept in this browser.
  if (demoOn()) return;
  forgetSignIn();
  (remember ? localStorage : sessionStorage).setItem(KEY, JSON.stringify(data));
}

export function forgetSignIn() {
  if (demoOn()) return;
  sessionStorage.removeItem(KEY);
  localStorage.removeItem(KEY);
}

export class ApiError extends Error {
  constructor(status, body) {
    super((body && body.message) || "Something went wrong. Try again.");
    this.status = status;
    this.code = body && body.code;
    this.body = body || {};
  }
}

function query(params) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params || {})) {
    if (v !== undefined && v !== null && v !== "") q.set(k, v);
  }
  const text = q.toString();
  return text ? `?${text}` : "";
}

async function call(method, path, { body, params, raw } = {}) {
  // Nothing goes to the server while the demo is on, except the check of its link.
  if (demoOn() && path !== "/demo/open") return (await import("./demo/demoApi.js")).demoCall(method, path, { body, params, raw });
  const token = path === "/demo/open" ? null : savedSignIn()?.accessToken;
  let res;
  try {
    res = await fetch(`${BASE}${path}${query(params)}`, {
      method,
      headers: {
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, { message: "No connection to Sanad. Check your internet and try again." });
  }
  if (raw && res.ok) return res;
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) {
    const ended = res.status === 401 || (res.status === 403 && ["INSURER_OFF", "NOT_INSURER"].includes(data?.code));
    // A wrong password or code on the sign-in pages is not a sign-in that ended.
    if (ended && !path.startsWith("/auth/")) {
      forgetSignIn();
      onSignedOut(data?.message || "");
    }
    if (res.status === 429) throw new ApiError(429, { message: data?.message || "Too many tries. Wait a few minutes." });
    const failure = new ApiError(res.status, data);
    if (res.status >= 500) reportError(failure, { method, path: path.replace(/[0-9a-f]{24}/gi, ":id"), status: res.status });
    throw failure;
  }
  return data;
}

/** Fetch a file with the sign-in and hand it to the browser to save. */
async function download(path, params, fallbackName) {
  const res = await call("GET", path, { params, raw: true });
  const blob = await res.blob();
  const named = /filename="?([^";]+)"?/.exec(res.headers.get("Content-Disposition") || "");
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = named ? named[1] : fallbackName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** A proof picture (signature, photo) fetched with the sign-in, as a blob: URL to revoke when done. */
async function picture(path) {
  const res = await call("GET", path, { raw: true });
  return URL.createObjectURL(await res.blob());
}

export const api = {
  picture,
  signIn: (email, password) => call("POST", "/auth/login", { body: { email, password } }),
  // A private demo link: only says whether it may open the demo.
  openDemo: (token) => call("POST", "/demo/open", { body: { token } }),
  me: () => call("GET", "/me"),
  cover: (q, jobType) => call("GET", "/cover", { params: { q, jobType } }),
  openCase: (body) => call("POST", "/cases", { body }),
  liveCases: () => call("GET", "/cases/live"),
  cases: (params) => call("GET", "/cases", { params }),
  oneCase: (id) => call("GET", `/cases/${id}`),
  // A fresh tracking link for the driver; the old one ends.
  trackLink: (id) => call("POST", `/cases/${id}/track-link`),
  // Where a towed car is going, the places it may go instead, and the move itself (with a reason).
  caseDestinations: (id) => call("GET", `/cases/${id}/destinations`),
  moveCase: (id, body) => call("POST", `/cases/${id}/destination`, { body }),
  // Insurers: garages (brand workshops, approved garages, salvage yards) and the tow rules that pick one.
  garages: () => call("GET", "/garages"),
  addGarage: (body) => call("POST", "/garages", { body }),
  changeGarage: (id, body) => call("PATCH", `/garages/${id}`, { body }),
  saveTowRules: (rules) => call("PUT", "/tow-rules", { body: { rules } }),
  cars: (params) => call("GET", "/cars", { params }),
  importCars: (rows, fileName = "") => call("POST", "/cars/import", { body: { rows, fileName } }),
  // The history of uploads of the car list, with the rows each one refused.
  carUploads: () => call("GET", "/cars/uploads"),
  addCar: (body) => call("POST", "/cars", { body }),
  cancelCar: (id) => call("POST", `/cars/${id}/cancel`),
  restoreCar: (id) => call("POST", `/cars/${id}/restore`),
  // The QR stickers of these cars ({ ids }), or of every car without one ({ without: true }).
  makeStickers: (body) => call("POST", "/cars/stickers", { body }),
  replaceSticker: (id) => call("POST", `/cars/${id}/sticker/replace`, { body: {} }),
  reports: (params) => call("GET", "/reports", { params }),
  statement: (month) => call("GET", "/statement", { params: { month } }),
  downloadCars: () => download("/cars/export", null, "covered-cars.xlsx"),
  downloadTemplate: () => download("/cars/template", null, "covered-cars-template.xlsx"),
  downloadReport: (params) => download("/reports/export", params, "cases.xlsx"),
  downloadStatement: (month) => download("/statement/export", { month }, "statement.xlsx"),
  // The monthly report: the months, one month, its cases, and the owner's sending settings and logo.
  monthlyReports: () => call("GET", "/reports/monthly"),
  monthlyReport: (month) => call("GET", `/reports/monthly/${month}`),
  downloadMonthlyCases: (month) => download(`/reports/monthly/${month}/cases.xlsx`, null, `cases-${month}.xlsx`),
  saveReportSettings: (body) => call("PUT", "/reports/settings", { body }),
  saveReportLogo: (dataUrl) => call("PUT", "/reports/logo", { body: { dataUrl } }),
  removeReportLogo: () => call("DELETE", "/reports/logo"),
  // Dealerships: workshop visits our technicians advised, and their follow-up.
  visitsAdvised: (params) => call("GET", "/visits-advised", { params }),
  setVisitAdvised: (jobId, body) => call("PATCH", `/visits-advised/${jobId}`, { body }),
  // Alerts: the bell, read/unread, own choices and the account's defaults.
  alerts: (params) => call("GET", "/alerts", { params }),
  readAlerts: (body) => call("POST", "/alerts/read", { body }),
  alertSettings: () => call("GET", "/alerts/settings"),
  saveAlertSettings: (body) => call("PUT", "/alerts/settings", { body }),
  alertDefaults: () => call("GET", "/alerts/account-defaults"),
  saveAlertDefaults: (defaults) => call("PUT", "/alerts/account-defaults", { body: { defaults } }),
  // Sign-in steps, password links, own two-step, the team and the activity history.
  signInCode: (ticket, code) => call("POST", "/auth/two-step", { body: { ticket, code } }),
  signInSetup: (ticket, code) => call("POST", "/auth/two-step/setup", { body: { ticket, code } }),
  forgotPassword: (email) => call("POST", "/auth/forgot", { body: { email } }),
  checkLink: (token) => call("POST", "/auth/link", { body: { token } }),
  setPassword: (token, password) => call("POST", "/auth/reset", { body: { token, password } }),
  startTwoStep: () => call("POST", "/account/two-step/start"),
  confirmTwoStep: (code) => call("POST", "/account/two-step/confirm", { body: { code } }),
  stopTwoStep: (code) => call("POST", "/account/two-step/off", { body: { code } }),
  setTwoStepRequired: (required) => call("PUT", "/account/two-step-required", { body: { required } }),
  team: () => call("GET", "/team"),
  addToTeam: (body) => call("POST", "/team", { body }),
  changeLogin: (id, body) => call("PATCH", `/team/${id}`, { body }),
  resetTwoStep: (id) => call("POST", `/team/${id}/reset-two-step`),
  resendInvitation: (id) => call("POST", `/team/${id}/resend`),
  activity: (params) => call("GET", "/activity", { params }),
  downloadActivity: (params) => download("/activity/export", params, "activity.xlsx"),
  // Dealerships: plans (read only), branches, enrol at handover, cars towed in.
  plans: () => call("GET", "/plans"),
  branches: (params) => call("GET", "/branches", { params }),
  addBranch: (body) => call("POST", "/branches", { body }),
  changeBranch: (id, body) => call("PATCH", `/branches/${id}`, { body }),
  setLoginBranch: (userId, branchId) => call("PUT", `/logins/${userId}/branch`, { body: { branch_id: branchId || null } }),
  enrolOptions: () => call("GET", "/enrol/options"),
  enrol: (body) => call("POST", "/enrol", { body }),
  incoming: (params) => call("GET", "/incoming", { params }),
  markIncoming: (id, step) => call("POST", `/incoming/${id}/${step}`),
  // The repair order opened on a towed car, and the month's Won back report.
  saveRepairOrder: (id, body) => call("POST", `/incoming/${id}/repair-order`, { body }),
  // Hire cars for owners whose car is in the workshop, and repaired cars going back to them.
  hireCars: () => call("GET", "/hire-cars"),
  saveHireSettings: (hours) => call("PUT", "/hire-cars/settings", { body: { hire_after_hours: hours } }),
  hireNotNeeded: (caseId) => call("POST", "/hire-cars/not-needed", { body: { case_id: caseId } }),
  bookHire: (body) => call("POST", "/hire-cars", { body }),
  stepHire: (id, step, body) => call("POST", `/hire-cars/${id}/${step}`, { body }),
  bookReturn: (body) => call("POST", "/returns", { body }),
  cancelReturn: (id) => call("POST", `/returns/${id}/cancel`, { body: {} }),
  wonBack: (month) => call("GET", "/reports/won-back", { params: { month } }),
};
