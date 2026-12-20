import { createApi, fetchBaseQuery } from "@reduxjs/toolkit/query/react";
import { forgetMarket, logout } from "./authSlice";

/**
 * The headers every finance request carries: the sign-in, and the country
 * chosen by someone who keeps the books of several (X-Country). Without a
 * chosen country the server answers for the user's own. Also used by the
 * few downloads that are fetched by hand (CSV exports, payroll files).
 */
export function financeHeaders(state, extra = {}) {
  const out = { ...extra };
  const token = state?.auth?.token;
  const market = state?.auth?.marketCode;
  if (token) out.authorization = `Bearer ${token}`;
  if (token && market) out["X-Country"] = market;
  return out;
}

const rawBase = fetchBaseQuery({
  baseUrl: import.meta.env.VITE_API_BASE_URL || "/api",
  prepareHeaders: (headers, { getState }) => {
    for (const [name, value] of Object.entries(financeHeaders(getState()))) {
      if (!headers.has(name)) headers.set(name, value);
    }
    return headers;
  },
});

// authenticateFinance answers an expired/invalid token with 403, not 401, so a
// dead session has to clear auth on those too or the portal renders zeros
// forever. It is an allow-list, not "any 403": requireFinanceRole also answers
// 403 ("Insufficient finance role") and that is an authorisation refusal on a
// perfectly live session — logging the operator out there would be wrong.
const SESSION_DEAD_403 = [
  "Invalid token",
  "Finance access required",
  "Finance user inactive or not found",
];

function isSessionDead(error) {
  if (!error) return false;
  if (error.status === 401) return true;
  if (error.status !== 403) return false;
  return SESSION_DEAD_403.includes(error.data?.message);
}

async function baseQueryWithAuth(args, api, extraOptions) {
  const result = await rawBase(args, api, extraOptions);
  if (isSessionDead(result.error)) {
    api.dispatch(logout({ sessionExpired: true }));
    return result;
  }
  // Head office took the chosen country off this login. Forget it and start
  // again: the page reloads in the user's own country, or asks which
  // country when there are still several.
  const chosen = api.getState().auth?.marketCode;
  if (result.error?.status === 403 && result.error?.data?.code === "COUNTRY_NOT_ALLOWED" && chosen) {
    api.dispatch(forgetMarket({ dropped: chosen }));
    window.location.reload();
  }
  return result;
}
export const apiSlice = createApi({
  reducerPath: "api",
  baseQuery: baseQueryWithAuth,
  tagTypes: ["Me", "Dashboard", "Jobs", "Job"],
  endpoints: () => ({}),
});
