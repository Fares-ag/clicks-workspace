import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { get, getToken, setToken } from "./api.js";
import { setMarket } from "./format.js";

const AuthContext = createContext(null);

/** Who is signed in: the login, their shop, its market and Sanad's share per kind of part. */
export function AuthProvider({ children }) {
  const [state, setState] = useState({ loading: Boolean(getToken()), me: null });

  const load = useCallback(async () => {
    if (!getToken()) {
      setState({ loading: false, me: null });
      return null;
    }
    try {
      const me = await get("/me");
      setMarket(me.country);
      setState({ loading: false, me });
      return me;
    } catch {
      setState({ loading: false, me: null });
      return null;
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const value = useMemo(() => {
    const me = state.me;
    return {
      loading: state.loading,
      me,
      user: me?.user || null,
      seller: me?.seller || null,
      country: me?.country || null,
      isOwner: me?.user?.role === "owner",
      async signIn(token, opts) {
        setToken(token, opts);
        return load();
      },
      signOut() {
        setToken("");
        setState({ loading: false, me: null });
      },
      reload: load,
    };
  }, [state, load]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  return useContext(AuthContext);
}
