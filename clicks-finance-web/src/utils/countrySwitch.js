import { chooseMarket, forgetMarket, refreshFromMe } from "../store/authSlice";
import { financeHeaders } from "../store/apiSlice";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "/api";

/** The finance roles as people say them. */
export const FINANCE_ROLE_NAMES = { admin: "Admin", operator: "Operator" };

/** "Egypt" from either shape of a country's name. */
export function marketName(market) {
  if (!market) return "";
  if (market.name && typeof market.name === "object") return market.name.en || market.code || "";
  return market.name || market.code || "";
}

/**
 * Work on another country's books (`store` is the Redux store: dispatch and
 * getState).
 *
 * The country's details (its clock as well as its name and currency) and
 * the role there are read first, the choice is kept with the sign-in, and
 * the page loads again from the start, so no figure of the country just left
 * stays on screen or in memory.
 */
export async function switchToCountry({ dispatch, getState }, code) {
  try {
    const response = await fetch(`${API_BASE_URL}/finance/me`, {
      headers: { ...financeHeaders(getState()), "X-Country": code },
    });
    const body = await response.json().catch(() => null);
    if (response.ok && body) {
      dispatch(refreshFromMe(body));
    } else if (response.status === 403 && body?.code === "COUNTRY_NOT_ALLOWED") {
      // No longer theirs: off the list, and the page asks again.
      dispatch(forgetMarket({ dropped: code }));
      window.location.reload();
      return;
    }
  } catch {
    /* no connection: the reloaded page asks the server again */
  }
  dispatch(chooseMarket(code));
  window.location.reload();
}
