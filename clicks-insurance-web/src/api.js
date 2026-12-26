// Every call the portal makes. The sign-in is kept in this browser: for the
// tab only, or until sign-out when "Keep me signed in" is ticked.
const BASE = (import.meta.env.VITE_API_BASE_URL || "/api").replace(/\/$/, "") + "/insurer";
const KEY = "sanad-insurance-sign-in";

let onSignedOut = () => {};
export function whenSignedOut(fn) {
  onSignedOut = fn;
}

export function savedSignIn() {
  try {
    return JSON.parse(sessionStorage.getItem(KEY) || localStorage.getItem(KEY) || "null");
  } catch {
    return null;
  }
}

export function keepSignIn(data, remember) {
  forgetSignIn();
  (remember ? localStorage : sessionStorage).setItem(KEY, JSON.stringify(data));
}

export function forgetSignIn() {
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
  const token = savedSignIn()?.accessToken;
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
    if (ended && path !== "/auth/login") {
      forgetSignIn();
      onSignedOut(data?.message || "");
    }
    if (res.status === 429) throw new ApiError(429, { message: data?.message || "Too many tries. Wait a few minutes." });
    throw new ApiError(res.status, data);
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

export const api = {
  signIn: (email, password) => call("POST", "/auth/login", { body: { email, password } }),
  me: () => call("GET", "/me"),
  cover: (q, jobType) => call("GET", "/cover", { params: { q, jobType } }),
  openCase: (body) => call("POST", "/cases", { body }),
  liveCases: () => call("GET", "/cases/live"),
  cases: (params) => call("GET", "/cases", { params }),
  oneCase: (id) => call("GET", `/cases/${id}`),
  cars: (params) => call("GET", "/cars", { params }),
  importCars: (rows) => call("POST", "/cars/import", { body: { rows } }),
  addCar: (body) => call("POST", "/cars", { body }),
  cancelCar: (id) => call("POST", `/cars/${id}/cancel`),
  restoreCar: (id) => call("POST", `/cars/${id}/restore`),
  reports: (params) => call("GET", "/reports", { params }),
  statement: (month) => call("GET", "/statement", { params: { month } }),
  downloadCars: () => download("/cars/export", null, "covered-cars.xlsx"),
  downloadTemplate: () => download("/cars/template", null, "covered-cars-template.xlsx"),
  downloadReport: (params) => download("/reports/export", params, "cases.xlsx"),
  downloadStatement: (month) => download("/statement/export", { month }, "statement.xlsx"),
};
