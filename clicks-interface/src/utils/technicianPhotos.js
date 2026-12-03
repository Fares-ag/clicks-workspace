/**
 * Technician photos for the screen.
 *
 * The server sends every photo once (GET /technicians/avatars), by technician
 * id. Most are the picture itself written as text ("data:image/jpeg;base64,…",
 * 140-320 KB each). Putting that text into 40 rows of a table makes the page
 * heavy, so each one is turned into a short address the browser keeps in
 * memory ("blob:…"). A photo that is already a link is left as it is.
 */

/** id -> { mark, url }: the short address made for a photo, and what it was made from. */
const kept = new Map();
const REVOKE_AFTER_MS = 60 * 1000;

const markOf = (source) => `${source.length}:${source.slice(-32)}`;

/** "data:image/png;base64,AAAA" -> a Blob of that picture, or null when it is not such text. */
export function dataUrlToBlob(dataUrl) {
  const comma = typeof dataUrl === "string" ? dataUrl.indexOf(",") : -1;
  if (comma < 0 || !dataUrl.startsWith("data:")) return null;
  const head = dataUrl.slice(5, comma).split(";");
  const type = head[0] || "application/octet-stream";
  const body = dataUrl.slice(comma + 1);
  if (!head.includes("base64")) return new Blob([decodeURIComponent(body)], { type });
  const binary = atob(body);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type });
}

/**
 * The server's photos, ready to put in an <img>.
 * A photo that did not change keeps the address it had, so the browser does
 * not load it again.
 */
export function toDisplayPhotos(avatars, env = {}) {
  const createUrl = env.createUrl || ((blob) => URL.createObjectURL(blob));
  const revokeUrl = env.revokeUrl || ((url) => URL.revokeObjectURL(url));
  const later = env.later || ((fn) => setTimeout(fn, REVOKE_AFTER_MS));
  const shown = {};
  for (const [id, source] of Object.entries(avatars || {})) {
    if (typeof source !== "string" || !source) continue;
    if (!source.startsWith("data:")) {
      shown[id] = source;
      continue;
    }
    const mark = markOf(source);
    const before = kept.get(id);
    if (before && before.mark === mark) {
      shown[id] = before.url;
      continue;
    }
    try {
      const blob = dataUrlToBlob(source);
      if (!blob) throw new Error("not a picture");
      const url = createUrl(blob);
      kept.set(id, { mark, url });
      shown[id] = url;
      // The old address may still be on screen for a moment.
      if (before) later(() => revokeUrl(before.url));
    } catch {
      shown[id] = source;
    }
  }
  return shown;
}

/** A technician's id, whichever name the answer gave it. */
export function technicianIdOf(technician) {
  if (!technician) return "";
  if (typeof technician === "string") return technician;
  return String(technician._id || technician.id || technician.technicianId || "");
}

/** Between tests. */
export function forgetDisplayPhotos() {
  kept.clear();
}
