function isSentryEnabled() {
  return Boolean(process.env.SENTRY_DSN && String(process.env.SENTRY_DSN).trim());
}

function loadSentry() {
  // Resolved from the API package that boots the process (admin-api / tech-api).
  return require("@sentry/node");
}

// Request headers worth keeping on an event. Everything else (authorization,
// cookies, internal secrets) is dropped before the event leaves the process.
const SAFE_HEADERS = new Set([
  "user-agent",
  "content-type",
  "accept-language",
  "x-request-id",
  "x-app-version",
  "x-app-platform",
  "x-client-version",
  "x-client-platform",
  "x-platform",
]);

function scrubText(value) {
  if (typeof value !== "string") return value;
  return value
    .replace(/Bearer\s+\S+/gi, "Bearer [REDACTED]")
    .replace(/(\+|%2B)\d{8,15}/gi, "[PHONE_REDACTED]");
}

/**
 * Keeps customer data out of Sentry: no request bodies or cookies, only the
 * headers listed above, and no phone numbers or bearer tokens in text.
 * Mirrors the scrubbing the mobile apps do before sending.
 */
function scrubEvent(event) {
  try {
    if (typeof event.message === "string") event.message = scrubText(event.message);
    const exceptions = (event.exception && event.exception.values) || [];
    for (const ex of exceptions) ex.value = scrubText(ex.value);

    const request = event.request;
    if (request) {
      delete request.data;
      delete request.cookies;
      request.url = scrubText(request.url);
      request.query_string = scrubText(request.query_string);
      if (request.headers) {
        request.headers = Object.fromEntries(
          Object.entries(request.headers).filter(([name]) => SAFE_HEADERS.has(name.toLowerCase()))
        );
      }
    }

    for (const crumb of event.breadcrumbs || []) {
      crumb.message = scrubText(crumb.message);
      // Outgoing calls (SMS, payments) can carry keys or numbers in the query.
      if (crumb.data && typeof crumb.data.url === "string") {
        crumb.data.url = crumb.data.url.split("?")[0];
      }
      if (crumb.data) delete crumb.data["http.query"];
    }
  } catch (_) {
    // Scrubbing must never stop an event from being reported.
  }
  return event;
}

function initSentry() {
  if (!isSentryEnabled()) return false;

  const Sentry = loadSentry();
  Sentry.init({
    dsn: process.env.SENTRY_DSN,
    environment: process.env.NODE_ENV,
    release: process.env.GIT_SHA || undefined,
    sendDefaultPii: false,
    integrations: [
      Sentry.expressIntegration(),
      Sentry.requestDataIntegration({ include: { data: false, cookies: false } }),
    ],
    beforeSend: scrubEvent,
  });
  return true;
}

/** Route pattern without ids ("/api/jobs/:id"), so the same failure groups together. */
function routeLabel(req) {
  if (req.route && req.route.path) return `${req.baseUrl || ""}${req.route.path}`;
  return String(req.originalUrl || req.url || "").split("?")[0];
}

/** Early Express middleware — pairs with expressIntegration for request-scoped errors. */
function sentryRequestMiddleware() {
  if (!isSentryEnabled()) {
    return (_req, _res, next) => next();
  }
  const Sentry = loadSentry();
  return (req, res, next) => {
    if (req.requestId) {
      Sentry.getIsolationScope().setTag("requestId", req.requestId);
    }
    // Safety net: a handler answered 500–502 and nobody reported an error
    // (it had no error object, or it forgot captureHandledError). 503 is left
    // out on purpose: it means "switched off" or "degraded", including health.
    res.on("finish", () => {
      if (res.statusCode < 500 || res.statusCode > 502 || req.sentryReported) return;
      try {
        Sentry.captureMessage(`HTTP ${res.statusCode} ${req.method} ${routeLabel(req)}`, "error");
      } catch (_) {
        // Reporting must never affect the request.
      }
    });
    next();
  };
}

/** Install before the app's own errorHandler so Sentry captures then JSON still goes out. */
function sentryErrorMiddleware() {
  if (!isSentryEnabled()) {
    return (err, _req, _res, next) => next(err);
  }
  const handler = loadSentry().expressErrorHandler();
  return (err, req, res, next) => {
    req.sentryReported = true;
    handler(err, req, res, next);
  };
}

function captureException(err, tags = {}) {
  if (!isSentryEnabled()) return;
  const Sentry = loadSentry();
  Sentry.withScope((scope) => {
    for (const [key, value] of Object.entries(tags)) {
      if (value != null) scope.setTag(key, String(value));
    }
    Sentry.captureException(err);
  });
}

/**
 * For handlers that catch an error and answer 5xx themselves: without this the
 * error is gone, since it never reaches the Express error handler. Logs it and
 * reports it to Sentry. Never throws, so it cannot change the response.
 */
function captureHandledError(err, req) {
  try {
    if (req) req.sentryReported = true;
    const error = err instanceof Error ? err : new Error(`Non-error thrown: ${String(err)}`);
    console.error(
      JSON.stringify({
        level: "error",
        msg: "handled_error",
        requestId: req && req.requestId,
        path: req ? routeLabel(req) : undefined,
        error: error.message,
        stack: process.env.NODE_ENV === "production" ? undefined : error.stack,
      })
    );
    if (!isSentryEnabled()) return;
    const Sentry = loadSentry();
    const route = req ? routeLabel(req) : undefined;
    Sentry.withScope((scope) => {
      scope.setTag("handled_in", "route");
      if (route) {
        scope.setTag("route", route);
        // A library error (a database timeout, say) has no frame of ours, so
        // the same stack from two routes would otherwise merge into one issue.
        scope.setFingerprint(["{{ default }}", route]);
      }
      Sentry.captureException(error);
    });
  } catch (_) {
    // Reporting must never affect the request.
  }
}

module.exports = {
  initSentry,
  isSentryEnabled,
  sentryRequestMiddleware,
  sentryErrorMiddleware,
  captureException,
  captureHandledError,
  scrubEvent,
};
