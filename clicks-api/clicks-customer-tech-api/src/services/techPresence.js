/**
 * Technician presence: "does this technician still have a live socket?"
 *
 * TECH_PRESENCE_MODE
 *   legacy (default) — callers keep today's userHasLiveSockets() path
 *                      (fetchSockets, false on any error).
 *   single           — one replica. This process's own rooms are the
 *                      authority, so the answer never depends on Redis: a
 *                      Redis blip can no longer make a connected technician
 *                      look gone and get force-Offlined.
 *   shared           — reserved for multi-instance presence (not built yet);
 *                      behaves like `single` until it is.
 *
 * The probe is tri-state. Callers act on a definite "absent" only; "unknown"
 * means "do not Offline anyone, try again later".
 */

const PRESENCE_MODES = ["legacy", "single", "shared"];

function getPresenceMode(env = process.env) {
  const raw = String(env.TECH_PRESENCE_MODE || "legacy").trim().toLowerCase();
  return PRESENCE_MODES.includes(raw) ? raw : "legacy";
}

const SERVER_COUNT_CHECK_MS = 60000;
const SERVER_COUNT_TIMEOUT_MS = 3000;

function withTimeout(promise, ms) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`timed out after ${ms}ms`)), ms);
      timer.unref?.();
    }),
  ]).finally(() => clearTimeout(timer));
}

/**
 * @param {object} opts
 * @param {import("socket.io").Namespace} opts.namespace technician namespace
 * @param {string} opts.mode one of PRESENCE_MODES
 * @param {(err: Error) => void} [opts.captureException]
 * @param {(userId: string) => string} opts.userRoom
 */
function createTechPresence({ namespace, mode, captureException = () => {}, userRoom }) {
  const counters = { present: 0, absent: 0, unknown: 0 };
  // Safety net for `single`: if the adapter ever reports another server, this
  // process is no longer the authority. Answer "unknown" (never "absent")
  // until it is alone again.
  let otherServersSeen = false;
  let serverCountTimer = null;

  function localSocketCount(userId) {
    const room = namespace.adapter?.rooms?.get(userRoom(userId));
    return room ? room.size : 0;
  }

  /** @returns {Promise<"present" | "absent" | "unknown">} */
  async function probe(userId) {
    if (localSocketCount(userId) > 0) {
      counters.present += 1;
      return "present";
    }
    if (otherServersSeen) {
      counters.unknown += 1;
      return "unknown";
    }
    counters.absent += 1;
    return "absent";
  }

  async function checkServerCount() {
    const adapter = namespace.adapter;
    if (typeof adapter?.serverCount !== "function") return;
    try {
      const count = await withTimeout(adapter.serverCount(), SERVER_COUNT_TIMEOUT_MS);
      const many = Number(count) > 1;
      if (many && !otherServersSeen) {
        captureException(
          new Error(
            `TECH_PRESENCE_MODE=${mode} but the socket adapter reports ${count} servers; ` +
              "presence answers 'unknown' (no auto-Offline) until this is the only server"
          )
        );
      }
      otherServersSeen = many;
    } catch (_) {
      // Redis unreachable: keep the last answer. A hang here must not flip
      // anything, and the local rooms are still this process's truth.
    }
  }

  function start() {
    if (serverCountTimer) return;
    checkServerCount();
    serverCountTimer = setInterval(checkServerCount, SERVER_COUNT_CHECK_MS);
    serverCountTimer.unref?.();
  }

  function stop() {
    if (serverCountTimer) clearInterval(serverCountTimer);
    serverCountTimer = null;
  }

  return {
    mode,
    probe,
    localSocketCount,
    checkServerCount,
    start,
    stop,
    stats: () => ({ mode, otherServersSeen, ...counters }),
  };
}

module.exports = {
  PRESENCE_MODES,
  getPresenceMode,
  createTechPresence,
};
