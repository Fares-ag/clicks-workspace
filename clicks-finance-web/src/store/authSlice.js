import { createSlice } from "@reduxjs/toolkit";

const initialState = {
  user: null,
  token: null,
  // The country whose books this user keeps now (see utils/market.js).
  market: null,
  // Every country whose books this user keeps, with their role in each:
  // [{code, name: {en, ar}, currency, role, home}]. One for almost everyone.
  markets: [],
  // The country chosen after sign-in when there are several; sent with every
  // request as X-Country (see apiSlice.js). Null: the user's own country.
  marketCode: null,
  sessionExpired: false,
};

const codeOf = (value) => String(value || "").trim().toUpperCase();

const authSlice = createSlice({
  name: "auth",
  initialState,
  reducers: {
    setCredentials: (state, action) => {
      state.user = action.payload.user ?? null;
      state.token = action.payload.accessToken ?? null;
      state.market = action.payload.market ?? null;
      state.markets = Array.isArray(action.payload.markets) ? action.payload.markets : [];
      // Someone with several countries chooses one after every sign-in.
      state.marketCode = null;
      state.sessionExpired = false;
    },
    /**
     * The country chosen from the list. Its name and currency are known at
     * once; GET /finance/me then gives the rest (its clock).
     */
    chooseMarket: (state, action) => {
      const code = codeOf(action.payload);
      const entry = (state.markets || []).find((m) => codeOf(m.code) === code);
      if (!entry) return;
      state.marketCode = code;
      if (codeOf(state.market?.code) !== code) {
        state.market = { code, name: entry.name, currency: entry.currency };
      }
      if (entry.role && state.user) state.user = { ...state.user, role: entry.role };
    },
    /**
     * Forget the chosen country, so the next page asks again. `dropped`: a
     * country head office took off this login, left off the list as well.
     */
    forgetMarket: (state, action) => {
      const dropped = codeOf(action.payload?.dropped);
      if (dropped) state.markets = (state.markets || []).filter((m) => codeOf(m.code) !== dropped);
      state.marketCode = null;
    },
    /** What GET /finance/me says now: the country, the list and the role there. */
    refreshFromMe: (state, action) => {
      const me = action.payload || {};
      if (!state.token) return;
      if (me.user) state.user = { ...(state.user || {}), ...me.user };
      if (me.market) state.market = me.market;
      if (Array.isArray(me.markets)) state.markets = me.markets;
      // A chosen country no longer on the list is asked again.
      if (state.marketCode && !(state.markets || []).some((m) => codeOf(m.code) === state.marketCode)) {
        state.marketCode = null;
      }
    },
    logout: (state, action) => {
      state.user = null;
      state.token = null;
      state.market = null;
      state.markets = [];
      state.marketCode = null;
      state.sessionExpired = Boolean(action.payload?.sessionExpired);
    },
  },
});
export const { setCredentials, chooseMarket, forgetMarket, refreshFromMe, logout } = authSlice.actions;
export default authSlice.reducer;
