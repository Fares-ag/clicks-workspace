/**
 * Which of the two admin shells this page is.
 *
 *   ops    admin.clicks.qa   one country's daily work (dispatch, GM)
 *   super  super.clicks.qa   head office: the countries side by side
 *
 * It is one build. The shell is chosen by the address:
 *   - a host that starts with "super." is head office;
 *   - VITE_ADMIN_SHELL=super (or =ops) forces it, for a staging host that
 *     has no "super." name yet;
 *   - on a developer's machine, ?shell=super (remembered for the tab) or
 *     http://super.localhost:5173.
 *
 * Nothing here decides what a person may see. The server does that: a
 * Country GM who opens the head-office address is refused by the API, and
 * this file only sends them back to their own admin.
 */
const TAB_KEY = "sanad.shell";

function isLocalHost(host) {
  return host === "localhost" || host === "127.0.0.1" || host.endsWith(".localhost");
}

function readTab() {
  try {
    return window.sessionStorage.getItem(TAB_KEY);
  } catch {
    return null;
  }
}

function writeTab(value) {
  try {
    window.sessionStorage.setItem(TAB_KEY, value);
  } catch {
    /* a private window: the address still decides */
  }
}

export function detectShell() {
  const forced = import.meta.env.VITE_ADMIN_SHELL;
  if (forced === "super" || forced === "ops") return forced;

  const host = window.location.hostname;
  if (host.startsWith("super.")) return "super";

  if (isLocalHost(host)) {
    const asked = new URLSearchParams(window.location.search).get("shell");
    if (asked === "super" || asked === "ops") writeTab(asked);
    return readTab() === "super" ? "super" : "ops";
  }
  return "ops";
}

/** True when both shells live at the same address (a developer's machine). */
function sameAddressForBoth() {
  const host = window.location.hostname;
  return Boolean(import.meta.env.VITE_ADMIN_SHELL) || (isLocalHost(host) && !host.startsWith("super."));
}

function swapHost(to) {
  const { protocol, hostname, port } = window.location;
  const from = to === "admin" ? "super." : "admin.";
  const host = hostname.startsWith(from) ? `${to}.${hostname.slice(from.length)}` : hostname;
  return `${protocol}//${host}${port ? `:${port}` : ""}`;
}

/** The address of a page in the country admin (ops shell). */
export function opsUrl(path = "/dashboard") {
  const configured = import.meta.env.VITE_OPS_ORIGIN;
  if (configured) return `${configured.replace(/\/$/, "")}${path}`;
  if (sameAddressForBoth()) {
    const joiner = path.includes("?") ? "&" : "?";
    return `${window.location.origin}${path}${joiner}shell=ops`;
  }
  return `${swapHost("admin")}${path}`;
}

/** The address of a page in head office (super shell). */
export function superUrl(path = "/") {
  const configured = import.meta.env.VITE_SUPER_ORIGIN;
  if (configured) return `${configured.replace(/\/$/, "")}${path}`;
  if (sameAddressForBoth()) {
    const joiner = path.includes("?") ? "&" : "?";
    return `${window.location.origin}${path}${joiner}shell=super`;
  }
  return `${swapHost("super")}${path}`;
}

export const SUPER_ADMIN_ROLE = "Super Admin";
