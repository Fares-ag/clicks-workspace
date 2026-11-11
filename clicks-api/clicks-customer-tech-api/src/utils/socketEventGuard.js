/**
 * Per-socket rate guard for chatty client events.
 *
 * SOCKET_EVENT_LIMIT_MODE
 *   log (default) — count and log events over the limit; never drop anything.
 *   enforce       — drop the over-limit event (the client sees an
 *                   "rate_limited" error). Only switch to this after the
 *                   socket_stats numbers show the real rates.
 *   off           — no guard.
 *
 * Limits are per socket per rolling minute (fixed 60 s window):
 *   updateLocation 60, appLifecycle 30, register 10, cancelSOS 10.
 * The technician app sends updateLocation about every 4–12 s, so the default
 * leaves 5x headroom. createSOS keeps its own database throttle.
 */

const WINDOW_MS = 60000;
const DEFAULT_LIMITS = {
  updateLocation: 60,
  appLifecycle: 30,
  register: 10,
  cancelSOS: 10,
};
const LOG_EVERY_MS = 60000;

const stats = { overLimit: 0, dropped: 0, byEvent: {} };
let lastLogAt = 0;

function guardMode(env = process.env) {
  const raw = String(env.SOCKET_EVENT_LIMIT_MODE || "log").trim().toLowerCase();
  return ["log", "enforce", "off"].includes(raw) ? raw : "log";
}

/**
 * @param {import("socket.io").Namespace} namespace
 * @param {{ limits?: Record<string, number>, mode?: string, now?: () => number }} [opts]
 */
function attachSocketEventGuard(namespace, opts = {}) {
  const mode = opts.mode || guardMode();
  if (mode === "off") return;
  const limits = { ...DEFAULT_LIMITS, ...(opts.limits || {}) };
  const now = opts.now || Date.now;

  namespace.on("connection", (socket) => {
    const windows = new Map(); // event -> { start, count }
    socket.use((packet, next) => {
      const event = Array.isArray(packet) ? packet[0] : null;
      const limit = event ? limits[event] : undefined;
      if (!limit) return next();

      const t = now();
      let w = windows.get(event);
      if (!w || t - w.start >= WINDOW_MS) {
        w = { start: t, count: 0 };
        windows.set(event, w);
      }
      w.count += 1;
      if (w.count <= limit) return next();

      stats.overLimit += 1;
      stats.byEvent[event] = (stats.byEvent[event] || 0) + 1;
      if (t - lastLogAt >= LOG_EVERY_MS) {
        lastLogAt = t;
        console.warn(
          JSON.stringify({
            level: "warn",
            msg: "socket_event_over_limit",
            mode,
            namespace: namespace.name,
            event,
            limit,
            user: socket.user?.id ? String(socket.user.id) : null,
          })
        );
      }
      if (mode === "enforce") {
        stats.dropped += 1;
        return next(new Error("rate_limited"));
      }
      return next();
    });
  });
}

module.exports = {
  attachSocketEventGuard,
  socketEventGuardStats: () => ({ mode: guardMode(), ...stats, byEvent: { ...stats.byEvent } }),
  DEFAULT_LIMITS,
};
