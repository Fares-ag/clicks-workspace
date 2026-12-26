import { useCallback, useEffect, useState } from "react";
import { Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { api, forgetSignIn, keepSignIn, savedSignIn, whenSignedOut } from "./api.js";
import { setMarket } from "./format.js";
import Shell from "./components/Shell.jsx";
import SignIn from "./pages/SignIn.jsx";
import LiveCases from "./pages/LiveCases.jsx";
import OpenCase from "./pages/OpenCase.jsx";
import Cases from "./pages/Cases.jsx";
import CaseDetail from "./pages/CaseDetail.jsx";
import Cars from "./pages/Cars.jsx";
import Reports from "./pages/Reports.jsx";
import Statement from "./pages/Statement.jsx";

export default function App() {
  const [session, setSession] = useState(() => savedSignIn());
  const [notice, setNotice] = useState("");
  const navigate = useNavigate();
  const location = useLocation();

  if (session?.insurer) setMarket(session.insurer.timezone, session.insurer.currency);

  const signOut = useCallback(
    (message = "") => {
      forgetSignIn();
      setSession(null);
      setNotice(message);
      navigate("/sign-in", { replace: true });
    },
    [navigate]
  );

  useEffect(() => {
    whenSignedOut((message) => signOut(message || "Your sign-in has ended. Sign in again."));
  }, [signOut]);

  // The insurer's terms can change while someone is signed in: read them again on arrival.
  useEffect(() => {
    if (!session?.accessToken) return;
    let live = true;
    api
      .me()
      .then((fresh) => {
        if (!live) return;
        const remembered = !!localStorage.getItem("sanad-insurance-sign-in");
        const next = { ...session, ...fresh };
        keepSignIn(next, remembered);
        setSession(next);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
    // Once per sign-in.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.accessToken]);

  const signedIn = (data, remember) => {
    keepSignIn(data, remember);
    setNotice("");
    setSession(data);
    navigate(location.state?.from || "/", { replace: true });
  };

  if (!session?.accessToken) {
    return (
      <Routes>
        <Route path="/sign-in" element={<SignIn onSignedIn={signedIn} notice={notice} />} />
        <Route path="*" element={<Navigate to="/sign-in" replace state={{ from: location.pathname }} />} />
      </Routes>
    );
  }

  return (
    <Shell session={session} onSignOut={() => signOut("")}>
      <Routes>
        <Route path="/" element={<LiveCases session={session} />} />
        <Route path="/open" element={<OpenCase session={session} />} />
        <Route path="/cases" element={<Cases />} />
        <Route path="/cases/:id" element={<CaseDetail />} />
        <Route path="/cars" element={<Cars session={session} />} />
        <Route path="/reports" element={<Reports />} />
        <Route path="/statement" element={<Statement />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Shell>
  );
}
