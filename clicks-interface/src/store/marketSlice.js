import { createSlice } from "@reduxjs/toolkit";

/**
 * The country a Super Admin has entered, for this browser tab.
 *
 * Everyone else works in the country they were hired into and the server
 * knows it from their sign-in; nothing is kept here for them. A Super Admin
 * picks one country at a time: it is sent with every request (X-Country,
 * see apiSlice.js) and kept in sessionStorage, so it lasts for the tab and
 * is gone when the tab closes.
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
