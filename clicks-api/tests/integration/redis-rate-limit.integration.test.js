const {
  RedisRateLimitStore,
  createRateLimitStore,
  withRedisStore,
  rateLimitPrefix,
} = require("../../clicks-shared/utils/redisRateLimitStore");
const {
  setRedisClientForTests,
  resetRedisClientForTests,
} = require("../../clicks-shared/utils/redisClient");

function createMemoryRedis() {
  const data = new Map();
  return {
    isOpen: true,
    data,
    async eval(_script, { keys, arguments: args }) {
      const key = keys[0];
      const windowMs = Number(args[0]);
      const row = data.get(key);
      const now = Date.now();
      if (row && row.expiresAt <= now) data.delete(key);
      const current = data.get(key);
      const n = (current ? current.value : 0) + 1;
      const expiresAt = current ? current.expiresAt : now + windowMs;
      data.set(key, { value: n, expiresAt });
      return [n, Math.max(expiresAt - now, 0)];
    },
    async decr(key) {
      const row = data.get(key);
      if (!row) return -1;
      row.value -= 1;
      return row.value;
    },
    async del(key) {
      data.delete(key);
      return 1;
    },
    async get(key) {
      const row = data.get(key);
      if (!row) return null;
      if (row.expiresAt <= Date.now()) {
        data.delete(key);
        return null;
      }
      return String(row.value);
    },
    async pTTL(key) {
      const row = data.get(key);
      if (!row) return -2;
      return Math.max(row.expiresAt - Date.now(), 0);
    },
  };
}

describe("redisRateLimitStore", () => {
  const prevService = process.env.SERVICE_NAME;

  beforeEach(() => {
    process.env.SERVICE_NAME = "clicks-admin-api";
    resetRedisClientForTests();
  });

  afterEach(() => {
    resetRedisClientForTests();
    if (prevService === undefined) delete process.env.SERVICE_NAME;
    else process.env.SERVICE_NAME = prevService;
  });

  test("createRateLimitStore is a no-op when REDIS_URL is unset", () => {
    expect(createRateLimitStore("auth", 1000)).toBeUndefined();
    const config = { windowMs: 1000, max: 10 };
    expect(withRedisStore("auth", config)).toBe(config);
  });

  test("keys are namespaced by service and limiter name", () => {
    expect(rateLimitPrefix("auth")).toBe("clicks:admin:rl:auth:");
  });

  test("INCR is atomic across two logical instances sharing Redis", async () => {
    const redis = createMemoryRedis();
    setRedisClientForTests(redis);
    const a = new RedisRateLimitStore({ name: "auth", windowMs: 60000 });
    const b = new RedisRateLimitStore({ name: "auth", windowMs: 60000 });

    const first = await a.increment("1.1.1.1");
    const second = await b.increment("1.1.1.1");

    expect(first.totalHits).toBe(1);
    expect(second.totalHits).toBe(2);
    expect(second.resetTime).toBeInstanceOf(Date);
  });

  test("distinct IPs do not share a counter", async () => {
    const redis = createMemoryRedis();
    setRedisClientForTests(redis);
    const store = new RedisRateLimitStore({ name: "auth", windowMs: 60000 });

    const a = await store.increment("10.0.0.1");
    const b = await store.increment("10.0.0.2");

    expect(a.totalHits).toBe(1);
    expect(b.totalHits).toBe(1);
  });

  test("each limiter counts on its own key in Redis, under its service's prefix", async () => {
    const redis = createMemoryRedis();
    setRedisClientForTests(redis);
    const auth = new RedisRateLimitStore({ name: "auth", windowMs: 60000 });
    const reading = new RedisRateLimitStore({ name: "hr-document-read", windowMs: 60000 });

    await auth.increment("10.0.0.1");
    await auth.increment("10.0.0.1");
    const other = await reading.increment("10.0.0.1");

    expect(other.totalHits).toBe(1);
    expect([...redis.data.keys()].sort()).toEqual(["clicks:admin:rl:auth:10.0.0.1", "clicks:admin:rl:hr-document-read:10.0.0.1"]);
    expect(await auth.get("10.0.0.1")).toMatchObject({ totalHits: 2 });
    await auth.decrement("10.0.0.1");
    expect(await auth.get("10.0.0.1")).toMatchObject({ totalHits: 1 });
  });

  test("a limiter built with the Redis store gets no option express-rate-limit does not know", () => {
    const prevUrl = process.env.REDIS_URL;
    process.env.REDIS_URL = "redis://127.0.0.1:6399";
    setRedisClientForTests(createMemoryRedis());
    const logged = jest.spyOn(console, "error").mockImplementation(() => {});
    const warned = jest.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const config = withRedisStore("auth", { windowMs: 60000, limit: 10 });
      expect(config.store).toBeInstanceOf(RedisRateLimitStore);
      expect(config).not.toHaveProperty("prefix");
      const rateLimit = require("../../clicks-admin-api/node_modules/express-rate-limit").rateLimit;
      rateLimit(config);
      const said = [...logged.mock.calls, ...warned.mock.calls].map((args) => args.map(String).join(" ")).join("\n");
      expect(said).not.toMatch(/ERR_ERL_UNKNOWN_OPTION|Unexpected configuration option/);
    } finally {
      logged.mockRestore();
      warned.mockRestore();
      if (prevUrl === undefined) delete process.env.REDIS_URL;
      else process.env.REDIS_URL = prevUrl;
    }
  });

  test("resetKey clears the window", async () => {
    const redis = createMemoryRedis();
    setRedisClientForTests(redis);
    const store = new RedisRateLimitStore({ name: "otp", windowMs: 60000 });

    await store.increment("9.9.9.9");
    await store.resetKey("9.9.9.9");
    const again = await store.increment("9.9.9.9");
    expect(again.totalHits).toBe(1);
  });
});
