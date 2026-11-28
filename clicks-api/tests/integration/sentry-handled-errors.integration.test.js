/**
 * Errors the API answers itself must still reach Sentry.
 * (Unit tests — they live here because the jest config only runs this folder.)
 *
 * Before this, ~320 catch blocks replied 500 and dropped the error: it never
 * reached the Express error handler, so Sentry and the logs saw nothing.
 */
const fs = require("fs");
const path = require("path");
const { EventEmitter } = require("events");

const mockSentry = {
  init: jest.fn(),
  expressIntegration: jest.fn(() => ({ name: "Express" })),
  requestDataIntegration: jest.fn((opts) => ({ name: "RequestData", opts })),
  expressErrorHandler: jest.fn(() => jest.fn((err, _req, _res, next) => next(err))),
  captureMessage: jest.fn(),
  captureException: jest.fn(),
  getIsolationScope: jest.fn(() => ({ setTag: jest.fn() })),
  withScope: jest.fn((fn) => fn(mockScope)),
};
const mockScope = { setTag: jest.fn(), setFingerprint: jest.fn() };
jest.mock("@sentry/node", () => mockSentry, { virtual: true });

const sentry = require("../../clicks-shared/middleware/sentry");

function fakeRequest(overrides = {}) {
  return { method: "GET", originalUrl: "/api/jobs/abc123?x=1", baseUrl: "/api/jobs", route: { path: "/:id" }, requestId: "req-1", ...overrides };
}
function fakeResponse(statusCode) {
  const res = new EventEmitter();
  res.statusCode = statusCode;
  return res;
}

let errorLog;
beforeEach(() => {
  jest.clearAllMocks();
  process.env.SENTRY_DSN = "https://key@o1.ingest.sentry.io/1";
  errorLog = jest.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  delete process.env.SENTRY_DSN;
  errorLog.mockRestore();
});

describe("captureHandledError", () => {
  test("reports the caught error, logs it, and marks the request", () => {
    const req = fakeRequest();
    const boom = new Error("db exploded");
    sentry.captureHandledError(boom, req);

    expect(mockSentry.captureException).toHaveBeenCalledTimes(1);
    expect(mockSentry.captureException).toHaveBeenCalledWith(boom);
    expect(req.sentryReported).toBe(true);
    // Grouped per route: a database timeout on two routes is two issues.
    expect(mockScope.setFingerprint).toHaveBeenCalledWith(["{{ default }}", "/api/jobs/:id"]);
    expect(mockScope.setTag).toHaveBeenCalledWith("route", "/api/jobs/:id");
    const logged = JSON.parse(errorLog.mock.calls[0][0]);
    expect(logged).toMatchObject({ msg: "handled_error", requestId: "req-1", path: "/api/jobs/:id", error: "db exploded" });
  });

  test("turns a thrown non-error into an error", () => {
    sentry.captureHandledError("just a string", fakeRequest());
    expect(mockSentry.captureException.mock.calls[0][0]).toBeInstanceOf(Error);
    expect(mockSentry.captureException.mock.calls[0][0].message).toMatch(/just a string/);
  });

  test("never throws, even if Sentry itself fails or there is no request", () => {
    mockSentry.withScope.mockImplementationOnce(() => {
      throw new Error("sentry down");
    });
    expect(() => sentry.captureHandledError(new Error("x"), fakeRequest())).not.toThrow();
    expect(() => sentry.captureHandledError(new Error("x"))).not.toThrow();
    expect(() => sentry.captureHandledError(undefined, undefined)).not.toThrow();
  });

  test("without SENTRY_DSN it still logs and sends nothing", () => {
    delete process.env.SENTRY_DSN;
    sentry.captureHandledError(new Error("quiet"), fakeRequest());
    expect(mockSentry.captureException).not.toHaveBeenCalled();
    expect(errorLog).toHaveBeenCalledTimes(1);
  });
});

describe("safety net for unreported 5xx replies", () => {
  function finish(statusCode, mutate = () => {}) {
    const req = fakeRequest();
    const res = fakeResponse(statusCode);
    const next = jest.fn();
    sentry.sentryRequestMiddleware()(req, res, next);
    expect(next).toHaveBeenCalledTimes(1);
    mutate(req);
    res.emit("finish");
  }

  test("a 500 nobody reported becomes one event named after the route pattern", () => {
    finish(500);
    expect(mockSentry.captureMessage).toHaveBeenCalledWith("HTTP 500 GET /api/jobs/:id", "error");
  });

  test("a 500 already reported by the handler is not sent twice", () => {
    finish(500, (req) => sentry.captureHandledError(new Error("known"), req));
    expect(mockSentry.captureException).toHaveBeenCalledTimes(1);
    expect(mockSentry.captureMessage).not.toHaveBeenCalled();
  });

  test("an uncaught error handled by the Express error middleware is not sent twice", () => {
    const req = fakeRequest();
    const res = fakeResponse(500);
    sentry.sentryRequestMiddleware()(req, res, jest.fn());
    sentry.sentryErrorMiddleware()(new Error("uncaught"), req, res, jest.fn());
    res.emit("finish");
    expect(mockSentry.captureMessage).not.toHaveBeenCalled();
  });

  test.each([200, 404, 429, 503])("status %i is not reported (503 means switched off or degraded)", (status) => {
    finish(status);
    expect(mockSentry.captureMessage).not.toHaveBeenCalled();
  });

  test("without SENTRY_DSN the middleware is a pass-through", () => {
    delete process.env.SENTRY_DSN;
    const res = fakeResponse(500);
    const next = jest.fn();
    sentry.sentryRequestMiddleware()(fakeRequest(), res, next);
    res.emit("finish");
    expect(next).toHaveBeenCalledTimes(1);
    expect(mockSentry.captureMessage).not.toHaveBeenCalled();
  });
});

describe("what leaves the process", () => {
  test("init asks for no request bodies or cookies and installs the scrubber", () => {
    expect(sentry.initSentry()).toBe(true);
    const options = mockSentry.init.mock.calls[0][0];
    expect(options.sendDefaultPii).toBe(false);
    expect(options.beforeSend).toBe(sentry.scrubEvent);
    expect(mockSentry.requestDataIntegration).toHaveBeenCalledWith({ include: { data: false, cookies: false } });
  });

  test("scrubEvent drops bodies, cookies and secret headers, and masks phones and tokens", () => {
    const event = sentry.scrubEvent({
      message: "login failed for +97433333333",
      exception: { values: [{ value: "E11000 duplicate key { phone_number: \"+97455550001\" } Bearer abc.def.ghi" }] },
      request: {
        url: "https://api.example/api/customers/otp?phone=%2B97433333333",
        query_string: "phone=%2B97433333333",
        data: { password: "hunter2" },
        cookies: { session: "s" },
        headers: { Authorization: "Bearer abc.def.ghi", Cookie: "a=b", "X-Internal-Secret": "s3cret", "User-Agent": "Clicks/1.1.6", "x-app-version": "1.1.6" },
      },
      breadcrumbs: [{ message: "SMS to +97433333333", data: { url: "https://sms.example/send?apikey=KEY&to=97433333333", "http.query": "apikey=KEY" } }],
    });
    const text = JSON.stringify(event);
    expect(text).not.toMatch(/97433333333|97455550001|hunter2|abc\.def\.ghi|s3cret|apikey|KEY/);
    expect(event.request.headers).toEqual({ "User-Agent": "Clicks/1.1.6", "x-app-version": "1.1.6" });
    expect(event.request.data).toBeUndefined();
    expect(event.breadcrumbs[0].data.url).toBe("https://sms.example/send");
  });

  test("scrubEvent returns the event even when it has an unexpected shape", () => {
    const odd = { request: { headers: null }, breadcrumbs: [null] };
    expect(sentry.scrubEvent(odd)).toBe(odd);
  });
});

describe("every catch block that answers 500–502 reports the error", () => {
  // Static check over both API packages, so a new handler cannot quietly
  // swallow an error again.
  const parser = require("@babel/parser");
  const API = path.join(__dirname, "../..");

  function sourceFiles(dir, out = []) {
    for (const name of fs.readdirSync(dir)) {
      const full = path.join(dir, name);
      if (fs.statSync(full).isDirectory()) {
        if (name !== "node_modules") sourceFiles(full, out);
      } else if (name.endsWith(".js")) out.push(full);
    }
    return out;
  }

  const isFunction = (n) => /^(Function|ArrowFunction|ObjectMethod|ClassMethod)/.test(n.type);
  // A reply that is, or at run time may be, a 500–502:
  //   res.status(500)   res.status(status)   fail(res, 500, ...)   fail(res, status, ...)
  const is5xxReply = (n) => {
    if (n.type !== "CallExpression") return false;
    let status = null;
    if (n.callee.type === "MemberExpression" && n.callee.property.name === "status") status = n.arguments[0];
    else if (n.callee.type === "Identifier" && n.callee.name === "fail") status = n.arguments[1];
    if (!status) return false;
    if (status.type === "NumericLiteral") return status.value >= 500 && status.value <= 502;
    return true;
  };

  function children(node) {
    const out = [];
    for (const key of Object.keys(node)) {
      if (key === "loc" || key === "start" || key === "end") continue;
      const value = node[key];
      if (Array.isArray(value)) out.push(...value.filter((v) => v && typeof v.type === "string"));
      else if (value && typeof value.type === "string") out.push(value);
    }
    return out;
  }
  // 5xx replies in this subtree, not counting nested functions or nested
  // try/catch (those are checked as their own catch blocks).
  function repliesIn(node, found = []) {
    for (const child of children(node)) {
      if (isFunction(child) || child.type === "TryStatement") continue;
      if (is5xxReply(child)) found.push(child);
      repliesIn(child, found);
    }
    return found;
  }
  function catchClauses(node, found = []) {
    for (const child of children(node)) {
      if (child.type === "CatchClause") found.push(child);
      catchClauses(child, found);
    }
    return found;
  }

  test("no catch block replies 500–502 without captureHandledError or captureException", () => {
    const offenders = [];
    for (const pkg of ["clicks-customer-tech-api/src", "clicks-admin-api/src"]) {
      for (const file of sourceFiles(path.join(API, pkg))) {
        const src = fs.readFileSync(file, "utf8");
        if (!/\bcatch\b/.test(src)) continue;
        const ast = parser.parse(src, { sourceType: "script", allowReturnOutsideFunction: true, errorRecovery: true });
        for (const clause of catchClauses(ast.program)) {
          for (const reply of repliesIn(clause.body)) {
            const before = src.slice(clause.body.start, reply.start);
            if (!/captureHandledError\(|captureException\(/.test(before)) {
              offenders.push(`${path.relative(API, file).replace(/\\/g, "/")}:${reply.loc.start.line}`);
            }
          }
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  test("the shared sendError helpers report server errors themselves", () => {
    for (const file of [
      "clicks-admin-api/src/controllers/paymentAdminController.js",
      "clicks-customer-tech-api/src/controllers/skipcashController.js",
    ]) {
      const src = fs.readFileSync(path.join(API, file), "utf8");
      const body = src.slice(src.indexOf("function sendError("), src.indexOf("function sendError(") + 300);
      expect(body).toMatch(/if \(status >= 500\) captureHandledError\(err, res\.req\);/);
    }
  });
});
