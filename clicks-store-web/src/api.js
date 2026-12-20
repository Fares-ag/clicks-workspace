// The shop's calls to the server (/api/store on the admin API). The sign-in
// is kept on this device for 30 days (localStorage): a phone number and the
// session the texted code opened.
import { t } from "./i18n.js";

const BASE = import.meta.env.VITE_API_BASE_URL || "/api";
const ROOT = `${BASE}/store`;
export const MARKET = (import.meta.env.VITE_MARKET || "QA").toUpperCase();
const KEY = "sanad_parts_session";

export function getSession() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || "null");
    return raw && raw.token ? raw : null;
  } catch {
    return null;
  }
}

export function setSession(session) {
  try {
    if (session) localStorage.setItem(KEY, JSON.stringify(session));
    else localStorage.removeItem(KEY);
  } catch {
    /* private mode */
  }
}

export class ApiError extends Error {
  constructor(status, body) {
    super(body?.message || "Something went wrong. Try again.");
    this.status = status;
    this.code = body?.code || "";
    this.body = body || {};
  }
}

// Server messages that carry a part's or seller's name cannot be looked up
// word for word: these are said in the shop's own words, by their code.
const BY_CODE = {
  OUT_OF_STOCK: "A part in your cart has sold out, or fewer are left. The cart now shows what the sellers have.",
  NO_FITTING: "Fitting is not offered for a part in your cart. Choose delivery for it.",
  NO_COURIER: "A seller in your cart does not deliver. Choose fitting for its parts.",
  SELLER_PAUSED: "A seller in your cart is not taking orders right now. Remove their parts to continue.",
  NO_SELLER: "A seller in your cart is no longer on the shop. Remove their parts to continue.",
  MIXED_SELLERS: "A part in your cart is no longer on the shop. Open the cart again.",
  NOT_FOR_YOUR_CAR: "A part in your cart does not fit your car, so it cannot be fitted. Choose delivery for it, or remove it.",
};

/** The server's message in the visitor's language. */
export function errorText(err) {
  if (!err) return "";
  if (err.status === 0) return t("No connection. Check the internet and try again.");
  if (BY_CODE[err.code]) return t(BY_CODE[err.code]);
  return t(err.message);
}

async function call(method, path, body, { signedIn = false } = {}) {
  const headers = { Accept: "application/json", "X-Market": MARKET };
  const session = getSession();
  if (signedIn && session) headers.Authorization = `Bearer ${session.token}`;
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
  if (res.status === 401 && signedIn) {
    // The session ended (30 days passed, or another market's): sign in again.
    setSession(null);
    window.dispatchEvent(new Event("sanad-parts-signed-out"));
  }
  if (!res.ok) throw new ApiError(res.status, data);
  return data;
}

const query = (params = {}) => {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== "") q.set(k, v);
  const s = q.toString();
  return s ? `?${s}` : "";
};

export const api = {
  meta: () => call("GET", "/meta"),
  cars: () => call("GET", "/cars"),
  products: (params) => call("GET", `/products${query(params)}`),
  product: (id, car) => call("GET", `/products/${encodeURIComponent(id)}${query(car || {})}`),
  sendCode: (phone, lang) => call("POST", "/auth/code", { phone, lang }),
  verifyCode: (phone, code) => call("POST", "/auth/verify", { phone, code }),
  placeOrders: (body) => call("POST", "/orders", body, { signedIn: true }),
  orders: () => call("GET", "/orders", undefined, { signedIn: true }),
  order: (number) => call("GET", `/orders/${encodeURIComponent(number)}`, undefined, { signedIn: true }),
  cancel: (number) => call("POST", `/orders/${encodeURIComponent(number)}/cancel`, {}, { signedIn: true }),
};

/** A product picture's address (pictures are plain images the browser keeps). */
export const photoUrl = (product, n = 0) =>
  `${ROOT}/products/${encodeURIComponent(product.id)}/photos/${n}?market=${MARKET}&v=${product.photoVersion || 0}`;
