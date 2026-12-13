import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { get, session } from "./api.js";

const AuthContext = createContext(null);

export const ROLE_NAMES = { manager: "HR Manager", officer: "HR Officer", head_office: "Head office HR" };

/** Who is signed in, which country they are looking at, and what they may do. */
export function AuthProvider({ children }) {
  const [state, setState] = useState({ loading: Boolean(session.token), user: null, viewing: null, countries: [] });

  const load = useCallback(async () => {
    if (!session.token) {
      setState({ loading: false, user: null, viewing: null, countries: [] });
      return null;
    }
    try {
      const me = await get("/me");
      setState({ loading: false, user: me.user, viewing: me.viewing, countries: me.countries || [] });
      return me.user;
    } catch {
      session.clear();
      setState({ loading: false, user: null, viewing: null, countries: [] });
      return null;
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const value = useMemo(() => {
    const role = state.user?.role || "";
    return {
      ...state,
      reload: load,
      signIn: async (token) => {
        session.token = token;
        return load();
      },
      signOut: () => {
        session.clear();
        setState({ loading: false, user: null, viewing: null, countries: [] });
      },
      setCountry: async (code) => {
        session.country = code;
        await load();
      },
      role,
      /** May change staff files, documents, hiring and leave. */
      canWrite: role === "manager" || role === "officer",
      /** May change pay, payroll and settings. */
      isManager: role === "manager",
      /** May see pay. */
      canSeePay: role === "manager" || role === "head_office",
      currency: state.viewing?.currency || "QAR",
    };
  }, [state, load]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
