import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { get, session } from "./api.js";

const AuthContext = createContext(null);

export const ROLE_NAMES = { manager: "HR Manager", officer: "HR Officer", head_office: "Head office HR" };

/** "Egypt", whichever shape the server sent the name in ("Egypt" or {en, ar}). */
function nameOf(country) {
  const name = country?.name;
  if (name && typeof name === "object") return name.en || country.code || "";
  return name || country?.names?.en || country?.code || "";
}

/**
 * The countries this login may look at: [{code, name, role?, home?}].
 * Head office HR: every open country. Someone who works in several: theirs,
 * each with their role there. Anyone else: none (no switcher).
 */
function countriesOf(me) {
  return (me?.countries || [])
    .filter((c) => c && c.code)
    .map((c) => ({ ...c, name: nameOf(c), role: c.role || "" }));
}

/** Who is signed in, which country they are looking at, and what they may do. */
export function AuthProvider({ children }) {
  const [state, setState] = useState({ loading: Boolean(session.token), user: null, viewing: null, countries: [] });

  const load = useCallback(async () => {
    if (!session.token) {
      setState({ loading: false, user: null, viewing: null, countries: [] });
      return null;
    }
    try {
      let me;
      try {
        me = await get("/me");
      } catch (err) {
        // The country looked at is no longer theirs (head office took it
        // off): back to their own country, still signed in.
        if (err?.code !== "COUNTRY_NOT_ALLOWED" || !session.country) throw err;
        session.country = "";
        me = await get("/me");
      }
      // `user.role` is the role in the country looked at (`viewing`).
      setState({ loading: false, user: me.user, viewing: me.viewing, countries: countriesOf(me) });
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
      /** Look at another country: head office HR, or someone who works in several. */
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
