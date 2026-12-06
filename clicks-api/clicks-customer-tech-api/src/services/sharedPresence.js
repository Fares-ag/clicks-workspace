/**
 * TECH_PRESENCE_MODE=shared: what several tech-api replicas must agree on.
 *
 * Disconnect grace marker — clicks:tech:grace:<technicianId>
 *   The replica that sees a technician's socket drop keeps its local 30s
 *   timer (as today) and also writes this marker, expiring in Redis after
 *   TECH_GRACE_MARKER_TTL_MS (30s grace + 60s follow-up + slack). While it
 *   exists, no OTHER replica's sweep may Offline that technician: the timer
 *   that owns the decision is still running somewhere. A register on any
 *   replica deletes it. Every operation is best effort; a failed write only
 *   ever makes Offline later, never sooner.
 *
 * clusterEmit — Socket.IO serverSideEmit to the other replicas, only when the
 *   attached adapter really implements it (the in-memory adapter just warns).
 */
const path = require("path");
// The base adapter class socket.io itself loads (not whatever copy hoisting
// left at the top level), so the prototype comparison below is exact.
const { Adapter } = require(
  require.resolve("socket.io-adapter", { paths: [path.dirname(require.resolve("socket.io"))] })
);
const {
  getRedisClient,
  isRedisConfigured,
} = require("../../../clicks-shared/utils/redisClient");
const { withTimeout } = require("./techPresence");

const GRACE_PREFIX = "clicks:tech:grace:";
const REDIS_OP_TIMEOUT_MS = 1000;

function graceKey(technicianId) {
  return `${GRACE_PREFIX}${String(technicianId)}`;
}

/**
 * @param {object} opts
 * @param {boolean} opts.enabled  false outside `shared` (every call is a no-op)
 * @param {string} opts.instanceId
 * @param {number} opts.ttlMs
 * @param {() => Promise<any>} [opts.getClient]
 */
function createPresenceGrace({
  enabled,
  instanceId,
  ttlMs,
  getClient = () => getRedisClient(),
}) {
  const counters = { armed: 0, cleared: 0, writeFailed: 0, readFailed: 0 };

  async function client() {
    try {
      return await withTimeout(Promise.resolve(getClient()), REDIS_OP_TIMEOUT_MS);
    } catch (_) {
      return null;
    }
  }

  /** Start (or refresh) this replica's grace for a technician. */
  async function arm(technicianId) {
    if (!enabled) return false;
    const c = await client();
    if (!c) return false;
    try {
      await withTimeout(
        c.set(graceKey(technicianId), `${instanceId}:${Date.now()}`, { PX: ttlMs }),
        REDIS_OP_TIMEOUT_MS
      );
      counters.armed += 1;
      return true;
    } catch (_) {
      counters.writeFailed += 1;
      return false;
    }
  }

  /** The technician is back, or this replica has made its decision. */
  async function clear(technicianId) {
    if (!enabled) return false;
    const c = await client();
    if (!c) return false;
    try {
      await withTimeout(c.del(graceKey(technicianId)), REDIS_OP_TIMEOUT_MS);
      counters.cleared += 1;
      return true;
    } catch (_) {
      counters.writeFailed += 1;
      return false;
    }
  }

  /**
   * @returns {Promise<"armed" | "clear" | "unknown">}
   *   "unknown" when Redis is configured but cannot answer — callers must
   *   then treat the technician as possibly in grace.
   */
  async function state(technicianId) {
    if (!enabled) return "clear";
    const c = await client();
    if (!c) return isRedisConfigured() ? "unknown" : "clear";
    try {
      const value = await withTimeout(c.get(graceKey(technicianId)), REDIS_OP_TIMEOUT_MS);
      return value ? "armed" : "clear";
    } catch (_) {
      counters.readFailed += 1;
      return "unknown";
    }
  }

  return { arm, clear, state, stats: () => ({ enabled, ...counters }) };
}

/** True when the namespace's adapter delivers serverSideEmit to other servers. */
function supportsClusterEmit(namespace) {
  const fn = namespace?.adapter?.serverSideEmit;
  return typeof fn === "function" && fn !== Adapter.prototype.serverSideEmit;
}

function clusterEmit(namespace, event, payload) {
  if (!supportsClusterEmit(namespace)) return false;
  try {
    namespace.serverSideEmit(event, payload);
    return true;
  } catch (err) {
    console.error(`serverSideEmit ${event} failed:`, err.message);
    return false;
  }
}

module.exports = {
  GRACE_PREFIX,
  graceKey,
  createPresenceGrace,
  supportsClusterEmit,
  clusterEmit,
};
