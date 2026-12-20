// The seller centre's calls to the API (/api/seller on the admin API).
// The sign-in token is kept for this browser tab only (sessionStorage), or
// across tabs when the seller ticked "Keep me signed in" (localStorage).
import { t } from "./i18n.js";

const ROOT = `${import.meta.env.VITE_API_BASE_URL || "/api"}/seller`;
const KEY = "sanad_seller_token";

export function getToken() {
  try {
    return sessionStorage.getItem(KEY) || localStorage.getItem(KEY) || "";
  } catch {
    return "";
  }
}

export function setToken(token, { remember = false } = {}) {
  try {
    sessionStorage.removeItem(KEY);
    localStorage.removeItem(KEY);
    if (token) (remember ? localStorage : sessionStorage).setItem(KEY, token);
  } catch {
    /* private mode */
  }
}

export function keepsSignIn() {
  try {
    return Boolean(localStorage.getItem(KEY));
  } catch {
    return false;
  }
}

export class ApiError extends Error {
  constructor(status, body) {
    super(body?.message || t("Something went wrong. Try again."));
    this.status = status;
    this.code = body?.code || "";
    this.body = body || {};
  }
}

/** The server's message in the seller's language, by its code where the words carry a number. */
export function errorText(err) {
  if (!err) return "";
  if (err.code === "LOCKED") return t("Too many wrong passwords. Try again in {n} min, or ask Sanad to reset it.", { n: err.body?.minutes ?? 15 });
  if (err.status === 0) return t("No connection. Check the internet and try again.");
  return t(err.message);
}

async function call(method, path, body) {
  const headers = { Accept: "application/json" };
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  let res;
  try {
    res = await fetch(`${ROOT}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError(0, { message: "No connection. Check the internet and try again." });
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (res.status === 401 && path !== "/auth/login") {
    // The session ended (password changed, login switched off, 12 hours passed).
    setToken("");
    if (!window.location.pathname.startsWith("/login")) window.location.assign("/login?ended=1");
  }
  if (!res.ok) throw new ApiError(res.status, data);
  return data;
}

export const get = (path) => call("GET", path);
export const post = (path, body = {}) => call("POST", path, body);
export const patch = (path, body = {}) => call("PATCH", path, body);
