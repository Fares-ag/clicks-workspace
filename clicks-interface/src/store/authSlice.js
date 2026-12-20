import { createSlice } from "@reduxjs/toolkit";
import { getEffectiveRole } from "../utils/authRole";
import { apiSlice } from "./apiSlice";

const initialState = {
  user: null,
  token: null,
  refreshToken: null,
  // Why the last session ended: "signed_out" (the Logout button) or
  // "expired" (the server refused the session). After "expired" the sign-in
  // page returns to the page the person was on.
  endedBy: null
};

const authSlice = createSlice({
  name: "auth",
  initialState,
  reducers: {
    setCredentials: (state, action) => {
      const { user, accessToken, refreshToken } = action.payload;
      const role = getEffectiveRole(user, accessToken);
      state.user = role ? { ...(user || {}), role } : user;
      state.token = accessToken;
      state.refreshToken = refreshToken;
      state.endedBy = null;
    },
    // The login's countries as the server lists them now (GET /api/countries):
    // head office may have added or taken away one since sign-in.
    setStaffCountries: (state, action) => {
      if (!state.user) return;
      state.user = { ...state.user, countries: action.payload || [] };
    },
    logout: (state, action) => {
      state.user = null;
      state.token = null;
      state.refreshToken = null;
      state.endedBy = action.payload?.reason === "expired" ? "expired" : "signed_out";
    }
  }
});

const clearSession = authSlice.actions.logout;

export const { setCredentials, setStaffCountries } = authSlice.actions;

/**
 * End the session on this browser: forget the tokens, then empty every
 * cached list and record, so the next person on a shared PC never sees the
 * last session's data. Used as before: dispatch(logout()).
 * dispatch(logout({ reason: "expired" })) when the server refused the session.
 */
export const logout = (options = {}) => (dispatch) => {
  dispatch(clearSession({ reason: options.reason }));
  dispatch(apiSlice.util.resetApiState());
};

export default authSlice.reducer;
