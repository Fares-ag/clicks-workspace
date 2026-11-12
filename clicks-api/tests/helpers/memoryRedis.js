/**
 * A tiny in-memory stand-in for the node-redis client, covering the calls the
 * API makes (GET, SET with PX, DEL, PEXPIRE). Inject it with
 * setRedisClientForTests(). `fail(true)` makes every call reject, like an
 * unreachable Redis.
 */
function createMemoryRedis() {
  const store = new Map(); // key -> { value, expiresAt }
  let failing = false;

  function live(key) {
    const entry = store.get(key);
    if (!entry) return null;
    if (entry.expiresAt !== null && entry.expiresAt <= Date.now()) {
      store.delete(key);
      return null;
    }
    return entry;
  }

  function guard() {
    if (failing) throw new Error("memoryRedis: simulated Redis outage");
  }

  return {
    isOpen: true,
    fail(on = true) {
      failing = on;
    },
    async get(key) {
      guard();
      return live(key)?.value ?? null;
    },
    async set(key, value, opts = {}) {
      guard();
      const ttl = Number(opts.PX) || (Number(opts.EX) ? Number(opts.EX) * 1000 : 0);
      store.set(key, { value: String(value), expiresAt: ttl ? Date.now() + ttl : null });
      return "OK";
    },
    async del(key) {
      guard();
      const keys = Array.isArray(key) ? key : [key];
      let n = 0;
      for (const k of keys) if (live(k) && store.delete(k)) n += 1;
      return n;
    },
    async pExpire(key, ms) {
      guard();
      const entry = live(key);
      if (!entry) return 0;
      entry.expiresAt = Date.now() + Number(ms);
      return 1;
    },
    /** Test inspection: live keys with an optional prefix. */
    keys(prefix = "") {
      return [...store.keys()].filter((k) => k.startsWith(prefix) && live(k));
    },
    clear() {
      store.clear();
      failing = false;
    },
  };
}

module.exports = { createMemoryRedis };
