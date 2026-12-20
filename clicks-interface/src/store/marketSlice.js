import { createSlice } from "@reduxjs/toolkit";

/**
 * The country this browser tab works in.
 *
 * A Super Admin enters one from head office (?enter=EG). Someone who works
 * in several countries picks one of theirs after signing in (see
 * components/MarketGate.jsx). Someone with one country has nothing kept
 * here: the server knows it from their sign-in.
 *
 * It is sent with every request (X-Country, see apiSlice.js) and on the
 * admin socket, and kept in sessionStorage, so it lasts for the tab and is
 * gone when the tab closes.
 */
const KEY = "sanad.market";

function readStored() {
  try {
    const code = window.sessionStorage.getItem(KEY);
    return code && /^[A-Z]{2}$/.test(code) ? code : null;
  } catch {
    return null;
  }
}

function store(code) {
  try {
    if (code) window.sessionStorage.setItem(KEY, code);
    else window.sessionStorage.removeItem(KEY);
  } catch {
    /* a private window: the choice lasts until the page reloads */
  }
}

const marketSlice = createSlice({
  name: "market",
  initialState: { code: readStored() },
  reducers: {
    enterMarket: (state, action) => {
      const code = String(action.payload || "").trim().toUpperCase();
      state.code = /^[A-Z]{2}$/.test(code) ? code : null;
      store(state.code);
    },
    leaveMarket: (state) => {
      state.code = null;
      store(null);
    },
  },
});

export const { enterMarket, leaveMarket } = marketSlice.actions;
export default marketSlice.reducer;
