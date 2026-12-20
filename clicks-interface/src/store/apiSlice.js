import { createApi, fetchBaseQuery } from "@reduxjs/toolkit/query/react";
import { setCredentials, logout } from "./authSlice";
import { getRoleFromToken } from "../utils/authRole";

const rawBase = fetchBaseQuery({
  baseUrl: import.meta.env.VITE_API_BASE_URL,
  prepareHeaders: (headers, { getState }) => {
    const token = getState().auth.token;
    if (token) {
      headers.set("authorization", `Bearer ${token}`);
    }
    // A Super Admin works inside the country they entered. The server reads
    // this from nobody else: for every other role the header is ignored.
    // A request that names its own country (head office asking each country
    // in turn) keeps it.
    const market = getState().market?.code;
    if (market && getState().auth.user?.role === "Super Admin" && !headers.has("x-country")) {
      headers.set("x-country", market);
    }
    return headers;
  },
});

/**
 * Wraps rawBase with automatic silent token refresh.
 * On 401 or 403 the refresh token is used to get a new access token, then the
 * original request is retried exactly once.
 *
 * The person is signed out only when the refresh itself is refused (401/403:
 * the session really is over). A deploy (502), a database blip (503) or lost
 * Wi-Fi keeps the session: the refresh is tried again a few times with a
 * growing pause, and if the server is still away the request just fails, so
 * the page shows its error and the half-filled form stays where it is.
 *
 * One refresh runs at a time: requests that fail together wait for it.
 */
function getRequestUrl(args) {
  return typeof args === "string" ? args : args?.url;
}

function withAnalysisTimeout(args) {
  const url = getRequestUrl(args) || "";
  if (!url.includes("/data-analysis/")) return { args, cancel: () => {} };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 28000);
  const next =
    typeof args === "string"
      ? { url: args, signal: controller.signal }
      : { ...args, signal: controller.signal };
  return {
    args: next,
    cancel: () => clearTimeout(timer),
  };
}

async function send(args, api, extraOptions) {
  const timed = withAnalysisTimeout(args);
  let result;
  try {
    result = await rawBase(timed.args, api, extraOptions);
  } finally {
    timed.cancel();
  }
  if (result?.error?.status === "ABORT_ERR" || result?.error?.name === "AbortError") {
    return {
      error: {
        status: 504,
        data: { message: "This range is too large. Narrow the dates or hide historical import." },
      },
    };
  }
  return result;
}

/** Pauses between refresh attempts while the server is away (about 18 s in all). */
const REFRESH_RETRY_DELAYS_MS = [1000, 2000, 5000, 10000];

/** The HTTP status, also when the body was not JSON (a proxy's HTML error page). */
function httpStatus(error) {
  if (typeof error?.status === "number") return error.status;
  if (typeof error?.originalStatus === "number") return error.originalStatus;
  return null;
}

/** Worth trying again later: no connection, a timeout, a busy or restarting server. */
function isTemporaryFailure(error) {
  if (error?.status === "FETCH_ERROR" || error?.status === "TIMEOUT_ERROR") return true;
  const status = httpStatus(error);
  return status === 408 || status === 429 || (status !== null && status >= 500);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let refreshInFlight = null;

/**
 * Get a new access token. Resolves to:
 *   "ok"           a new token is stored;
 *   "refused"      the server ended the session (the person has been signed out);
 *   "unavailable"  the server could not be reached; the session is kept;
 *   "stale"        someone signed out or in meanwhile; nothing was changed.
 */
function refreshAccessToken(api, extraOptions) {
  if (!refreshInFlight) {
    refreshInFlight = runRefresh(api, extraOptions).finally(() => {
      refreshInFlight = null;
    });
  }
  return refreshInFlight;
}

async function runRefresh(api, extraOptions) {
  const { refreshToken } = api.getState().auth;
  if (!refreshToken) {
    api.dispatch(logout({ reason: "expired" }));
    return "refused";
  }
  for (let attempt = 0; ; attempt += 1) {
    const res = await rawBase(
      { url: "/auth/refresh-token", method: "POST", body: { refreshToken } },
      api,
      extraOptions
    );
    // Signed out, or someone else signed in, while this was on its way.
    if (api.getState().auth.refreshToken !== refreshToken) return "stale";

    if (res.data?.accessToken) {
      const user = api.getState().auth.user || {};
      const roleFromToken = getRoleFromToken(res.data.accessToken);
      api.dispatch(
        setCredentials({
          user: roleFromToken ? { ...user, role: roleFromToken } : user,
          accessToken: res.data.accessToken,
          refreshToken,
        })
      );
      return "ok";
    }

    const status = httpStatus(res.error);
    if (status === 401 || status === 403) {
      api.dispatch(logout({ reason: "expired" }));
      return "refused";
    }
    if (!isTemporaryFailure(res.error) || attempt >= REFRESH_RETRY_DELAYS_MS.length) {
      return "unavailable";
    }
    await sleep(REFRESH_RETRY_DELAYS_MS[attempt]);
  }
}

async function baseQueryWithReauth(args, api, extraOptions) {
  // The token this request goes out with, to tell later whether another
  // request has already refreshed it.
  const tokenSent = api.getState().auth.token;
  let result = await send(args, api, extraOptions);

  const url = getRequestUrl(args);
  const isAuthEndpoint =
    url === "/auth/login" ||
    url === "/auth/refresh-token" ||
    url === "/auth/logout";
  // A 403 with a machine `code` (REFUND_SAME_APPROVER, REFUND_DECISION_FORBIDDEN,
  // ...) is a rule refusal on a live session: surface it, don't refresh/retry.
  const isRuleRefusal =
    result.error?.status === 403 && Boolean(result.error?.data?.code);
  const needsRefresh =
    !isAuthEndpoint &&
    !isRuleRefusal &&
    (result.error?.status === 401 || result.error?.status === 403);

  if (needsRefresh) {
    const tokenNow = api.getState().auth.token;
    if (tokenNow && tokenNow !== tokenSent) {
      // Another request refreshed while this one was out: just send it again.
      result = await send(args, api, extraOptions);
    } else if (tokenNow) {
      const outcome = await refreshAccessToken(api, extraOptions);
      // Retry the original request with the fresh token. Otherwise the
      // request fails as it came back, and the page shows its error.
      if (outcome === "ok") result = await send(args, api, extraOptions);
    }
  }

  return result;
}

export const apiSlice = createApi({
  reducerPath: "api",
  baseQuery: baseQueryWithReauth,
  keepUnusedDataFor: 120,
  refetchOnFocus: false,
  refetchOnReconnect: false,
  tagTypes: [
    "Admin",
    "Business",
    "Comparison",
    "Country",
    "SuperAudit",
    "Zone",
    "Customer",
    "Dashboard",
    "DataAnalysis",
    "FinanceOverview",
    "FinanceUser",
    "HrUser",
    "Job",
    "Lead",
    "LiveMapTechnician",
    "MembershipPlan",
    "CustomerMembership",
    "NavBadges",
    "Onboarding",
    "Notifications",
    "OpsSettings",
    "OutboxEvent",
    "Partner",
    "PaymentAttempt",
    "Performance",
    "Refund",
    "Repair",
    "ServiceRequest",
    "Shop",
    "ShopSettings",
    "ShopSeller",
    "ShopProduct",
    "ShopOrder",
    "ShopCars",
    "SOS",
    "Source",
    "SupportTicket",
    "Technician",
    "TechnicianActivity",
    "TechnicianFiles",
    "TechnicianPhotos",
    "TechnicianJobs",
    "TechnicianPerformance",
    "TechnicianSettlements",
    "TechnicianStats",
    "Vehicle",
    "VehicleInsurance",
    "VehicleMake",
    "VehicleModel",
  ],
  endpoints: () => ({}),
});
