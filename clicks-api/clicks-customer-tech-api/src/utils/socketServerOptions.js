/**
 * Socket.IO server options for the tech API (index.js and the test stack).
 *
 * Every default here equals what the server ran with before (Socket.IO 4.8
 * defaults), written out so they are visible and overridable by env:
 *
 *   SOCKET_PING_INTERVAL_MS        default 25000
 *   SOCKET_PING_TIMEOUT_MS         default 20000
 *   SOCKET_MAX_HTTP_BUFFER_BYTES   default 1000000 (1 MB). Every client event
 *       is small JSON, but a long-polling client flushes buffered emits (e.g.
 *       location fixes queued while offline) in one POST, and a message over
 *       the limit closes the connection — so only lower this after watching
 *       real traffic. 262144 (256 KB) is the suggested next step.
 *   SOCKET_MAX_CONNECTIONS         unset = no cap. When set, NEW handshakes
 *       beyond the cap are refused (the client retries with backoff);
 *       existing connections are never touched.
 */

function intEnv(name, fallback, env = process.env) {
  const raw = env[name];
  if (raw === undefined || raw === null || String(raw).trim() === "") return fallback;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

const rejectedHandshakes = { overCap: 0 };

/**
 * @param {{ corsOrigins: string[], getClientsCount?: () => number, env?: object }} opts
 *   getClientsCount is read lazily (the engine exists only after `new Server`).
 */
function buildSocketServerOptions({ corsOrigins = [], getClientsCount, env = process.env } = {}) {
  const options = {
    cors: { origin: corsOrigins.length ? corsOrigins : "*" },
    pingInterval: intEnv("SOCKET_PING_INTERVAL_MS", 25000, env),
    pingTimeout: intEnv("SOCKET_PING_TIMEOUT_MS", 20000, env),
    maxHttpBufferSize: intEnv("SOCKET_MAX_HTTP_BUFFER_BYTES", 1000000, env),
  };

  const maxConnections = intEnv("SOCKET_MAX_CONNECTIONS", 0, env);
  if (maxConnections > 0 && typeof getClientsCount === "function") {
    // engine.io calls allowRequest only for a NEW session's handshake; polls
    // and upgrades of an existing session carry its sid and skip it.
    options.allowRequest = (_req, callback) => {
      let count = 0;
      try {
        count = Number(getClientsCount()) || 0;
      } catch (_) {
        count = 0;
      }
      if (count >= maxConnections) {
        rejectedHandshakes.overCap += 1;
        return callback("server at connection capacity, retry shortly", false);
      }
      return callback(null, true);
    };
  }
  return options;
}

module.exports = {
  buildSocketServerOptions,
  socketServerGuardStats: () => ({ ...rejectedHandshakes }),
};
