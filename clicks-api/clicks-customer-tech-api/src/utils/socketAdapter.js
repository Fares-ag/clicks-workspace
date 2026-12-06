/**
 * Opt-in Socket.IO Redis adapter for multi-instance fanout.
 * Enabled only when REDIS_URL is set. Soft launch / local: leave unset (memory adapter).
 *
 * Note: the adapter propagates EMITS across processes; it does not share state.
 * sosSocketService keeps per-process presence state (disconnect timers,
 * offlineTechnicians, the admin location batch). Only TECH_PRESENCE_MODE=shared
 * makes replicas agree on it (Redis grace markers + serverSideEmit, see
 * services/sharedPresence.js); legacy and single assume ONE replica, and the
 * production boot guard refuses SINGLE_INSTANCE=false (several replicas)
 * unless the mode is shared. Polling clients still need sticky sessions across
 * replicas (see docs/MULTI_INSTANCE_RUNBOOK.md).
 *
 * Pub/sub clients come from clicks-shared/utils/redisClient.js so cache GET/SET
 * and the adapter share one connection pool (pub is reused; sub is a duplicate).
 */
const {
  isRedisConfigured,
  getRedisClient,
  duplicateRedisClient,
  pingRedis: pingSharedRedis,
} = require("../../../clicks-shared/utils/redisClient");

let adapterState = { adapter: "memory", pubClient: null };

function getSocketAdapterType() {
  return isRedisConfigured() ? "redis" : "memory";
}

async function pingRedis(timeoutMs = 1000) {
  await pingSharedRedis(timeoutMs);
}

async function attachSocketAdapter(io) {
  if (!isRedisConfigured()) {
    adapterState = { adapter: "memory", pubClient: null };
    console.log(
      JSON.stringify({
        level: "info",
        msg: "socket_adapter",
        adapter: "memory",
      })
    );
    return { adapter: "memory" };
  }

  const { createAdapter } = require("@socket.io/redis-adapter");

  // REDIS_URL being set means multi-instance. Fail loudly instead of
  // silently degrading to the memory adapter, which would split presence.
  const pubClient = await getRedisClient({ required: true });
  const subClient = await duplicateRedisClient();

  // TECH_PRESENCE_MODE=shared asks the cluster "is this technician connected
  // anywhere?" and waits at most 2.5s for the answer, so the adapter's own
  // request timeout (default 5s) comes down to 3s to free those requests.
  // Other modes keep the library default.
  const { getPresenceMode } = require("../services/techPresence");
  const adapterOpts = {};
  if (getPresenceMode() === "shared") {
    adapterOpts.requestsTimeout =
      Number(process.env.SOCKET_ADAPTER_REQUESTS_TIMEOUT_MS) > 0
        ? Number(process.env.SOCKET_ADAPTER_REQUESTS_TIMEOUT_MS)
        : 3000;
  }

  io.adapter(createAdapter(pubClient, subClient, adapterOpts));
  adapterState = { adapter: "redis", pubClient, subClient };

  console.log(
    JSON.stringify({
      level: "info",
      msg: "socket_adapter",
      adapter: "redis",
    })
  );

  return { adapter: "redis", pubClient, subClient };
}

module.exports = { attachSocketAdapter, getSocketAdapterType, pingRedis };
