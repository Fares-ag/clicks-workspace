// The HR portal's link to the server (/api/hr).
//
// The sign-in is kept for the browser tab only: closing the tab signs out.
// Scans and files are never linked to directly; they are fetched with the
// sign-in and shown from memory (see fileUrl).

const ROOT = `${(import.meta.env.VITE_API_BASE_URL || "/api").replace(/\/$/, "")}/hr`;
const TOKEN_KEY = "sanad_hr_token";
const COUNTRY_KEY = "sanad_hr_country";

export const session = {
  get token() {
    return sessionStorage.getItem(TOKEN_KEY) || "";
  },
  set token(value) {
    if (value) sessionStorage.setItem(TOKEN_KEY, value);
    else sessionStorage.removeItem(TOKEN_KEY);
  },
  /** Head office only: the country being looked at. */
  get country() {
    return sessionStorage.getItem(COUNTRY_KEY) || "";
  },
  set country(value) {
    if (value) sessionStorage.setItem(COUNTRY_KEY, value);
    else sessionStorage.removeItem(COUNTRY_KEY);
  },
  clear() {
    sessionStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(COUNTRY_KEY);
  },
};

export class ApiError extends Error {
  constructor(status, body) {
    super(body?.message || "Something went wrong. Try again.");
    this.status = status;
    this.code = body?.code || "";
    this.body = body || {};
  }
}

function headers(extra = {}) {
  const out = { ...extra };
  if (session.token) out.Authorization = `Bearer ${session.token}`;
  if (session.country) out["x-hr-country"] = session.country;
  return out;
}

async function send(path, { method = "GET", body, form, signal } = {}) {
  let response;
  try {
    response = await fetch(`${ROOT}${path}`, {
      method,
      signal,
      headers: headers(body !== undefined ? { "Content-Type": "application/json" } : {}),
      body: form || (body !== undefined ? JSON.stringify(body) : undefined),
    });
  } catch (err) {
    if (err?.name === "AbortError") throw err;
    throw new ApiError(0, { message: "The server could not be reached. Check your connection and try again." });
  }
  if (response.status === 401 && session.token && !path.startsWith("/auth/")) {
    // The sign-in ran out or was ended: back to the sign-in page.
    session.clear();
    window.location.assign("/login?ended=1");
    throw new ApiError(401, { message: "Sign in again" });
  }
  return response;
}

export async function api(path, options) {
  const response = await send(path, options);
  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  if (!response.ok) throw new ApiError(response.status, data);
  return data;
}

export const get = (path, options) => api(path, options);
export const post = (path, body = {}) => api(path, { method: "POST", body });
export const put = (path, body = {}) => api(path, { method: "PUT", body });
export const patch = (path, body = {}) => api(path, { method: "PATCH", body });
export const del = (path) => api(path, { method: "DELETE" });

/** Sends a form with files. `fields` may hold File objects. */
export function sendForm(path, fields, method = "POST") {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined || value === null) continue;
    form.append(key, value);
  }
  return api(path, { method, form });
}

/** A scan, fetched with the sign-in. Returns a URL to show; revoke it when done. */
export async function fileUrl(id) {
  const response = await send(`/files/${id}`);
  if (!response.ok) throw new ApiError(response.status, await response.json().catch(() => null));
  const blob = await response.blob();
  return { url: URL.createObjectURL(blob), type: blob.type };
}

/** Downloads a file the server makes (the bank salary file). */
export async function download(path) {
  const response = await send(path);
  if (!response.ok) throw new ApiError(response.status, await response.json().catch(() => null));
  const blob = await response.blob();
  const name = /filename="?([^";]+)"?/.exec(response.headers.get("Content-Disposition") || "")?.[1] || "download";
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  return name;
}
