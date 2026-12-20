// Error reporting for the insurance portal. Off unless VITE_SENTRY_DSN is set at build time.
// Nothing personal is sent: no names, emails, phones, plates or sign-in links.
import * as Sentry from "@sentry/react";

const dsn = import.meta.env.VITE_SENTRY_DSN;
export const sentryOn = Boolean(dsn);

const SECRET_PARAMS = /([?&](token|ticket|code)=)[^&#]*/gi;
function scrubUrl(url) {
  return typeof url === "string" ? url.replace(SECRET_PARAMS, "$1[removed]") : url;
}

if (sentryOn) {
  Sentry.init({
    dsn,
    environment: import.meta.env.VITE_SENTRY_ENVIRONMENT || import.meta.env.MODE,
    release: import.meta.env.VITE_SENTRY_RELEASE || undefined,
    sendDefaultPii: false,
    tracesSampleRate: 0,
    initialScope: { tags: { app: "insurance-portal", site: window.location.hostname } },
    beforeSend(event) {
      if (event.request) {
        event.request.url = scrubUrl(event.request.url);
        delete event.request.cookies;
        delete event.request.headers;
      }
      if (event.user) event.user = event.user.id ? { id: event.user.id } : undefined;
      return event;
    },
    beforeBreadcrumb(crumb) {
      if (crumb.category === "ui.input") return null;
      if (crumb.data) {
        if (crumb.data.url) crumb.data.url = scrubUrl(crumb.data.url);
        if (crumb.data.from) crumb.data.from = scrubUrl(crumb.data.from);
        if (crumb.data.to) crumb.data.to = scrubUrl(crumb.data.to);
      }
      return crumb;
    },
  });
}

// Who is signed in, by id only, so a fault can be matched to an account.
export function setSentryAccount(me) {
  if (!sentryOn) return;
  if (!me) {
    Sentry.setUser(null);
    return;
  }
  const user = me.user || me;
  Sentry.setUser(user && (user.id || user._id) ? { id: String(user.id || user._id) } : null);
  const account = me.insurer || me.account;
  if (account && (account.id || account._id)) Sentry.setTag("account", String(account.id || account._id));
  if (me.kind || account?.kind) Sentry.setTag("kind", me.kind || account.kind);
}

export function reportError(error, context) {
  if (!sentryOn) return;
  Sentry.captureException(error, context ? { extra: context } : undefined);
}

export const ErrorBoundary = Sentry.ErrorBoundary;
