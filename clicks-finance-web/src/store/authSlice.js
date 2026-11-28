import { createSlice } from "@reduxjs/toolkit";

const initialState = {
  user: null,
  token: null,
  // The country whose books this user keeps (see utils/market.js).
  market: null,
  sessionExpired: false,
};

const authSlice = createSlice({
  name: "auth",
  initialState,
  reducers: {
    setCredentials: (state, action) => {
      state.user = action.payload.user ?? null;
      state.token = action.payload.accessToken ?? null;
      state.market = action.payload.market ?? null;
      state.sessionExpired = false;
    },
    logout: (state, action) => {
      state.user = null;
      state.token = null;
      state.market = null;
      state.sessionExpired = Boolean(action.payload?.sessionExpired);
    },
  },
});
export const { setCredentials, logout } = authSlice.actions;
export default authSlice.reducer;
