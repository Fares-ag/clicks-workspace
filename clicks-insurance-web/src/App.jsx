import { useCallback, useEffect, useState } from "react";
import { Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { api, forgetSignIn, keepSignIn, savedSignIn, whenSignedOut } from "./api.js";
import { setMarket } from "./format.js";
import { setKind } from "./terms.js";
import { setSentryAccount } from "./sentry.js";
import Shell from "./components/Shell.jsx";
import SignIn from "./pages/SignIn.jsx";
import LiveCases from "./pages/LiveCases.jsx";
import OpenCase from "./pages/OpenCase.jsx";
import Cases from "./pages/Cases.jsx";
import CaseDetail from "./pages/CaseDetail.jsx";
import CaseReport from "./pages/CaseReport.jsx";
import Cars from "./pages/Cars.jsx";
import Reports from "./pages/Reports.jsx";
import MonthlyReport from "./pages/MonthlyReport.jsx";
import Statement from "./pages/Statement.jsx";
import VisitsAdvised from "./pages/VisitsAdvised.jsx";
import Enrol from "./pages/Enrol.jsx";
import Incoming from "./pages/Incoming.jsx";
import Branches from "./pages/Branches.jsx";
import Garages from "./pages/Garages.jsx";
import Alerts from "./pages/Alerts.jsx";
import AlertSettings from "./pages/AlertSettings.jsx";
import Team from "./pages/Team.jsx";
import Activity from "./pages/Activity.jsx";
import Security from "./pages/Security.jsx";
import { ForgotPassword, SetPassword } from "./pages/PasswordPages.jsx";
import TrackPage from "./pages/TrackPage.jsx";
import HelpPage from "./pages/HelpPage.jsx";
import HireCars from "./pages/HireCars.jsx";
import Stickers from "./pages/Stickers.jsx";
// The demo, opened only by a private link (/demo#<token>): made-up data, in this browser only.
import DemoGate from "./demo/DemoGate.jsx";
import { NotInDemo } from "./demo/DemoFrame.jsx";

/** Pages a password link opens: the same whether or not someone is signed in here. */
const LINK_PAGES = ["/reset-password", "/set-password"];

/** The driver's tracking link: public, signed in or not, and it never reads or touches a sign-in. */
const isTrackPage = (path) => /^\/t\/[^/]+\/?$/.test(path);

/** The page a car's QR sticker opens: public in the same way. */
const isHelpPage = (path) => /^\/h\/[^/]+\/?$/.test(path);

export default function App() {
  const location = useLocation();
  if (isTrackPage(location.pathname)) {
    return (
      <Routes>
        <Route path="/t/:token" element={<TrackPage />} />
      </Routes>
    );
  }
  if (isHelpPage(location.pathname)) {
    return (
      <Routes>
        <Route path="/h/:code" element={<HelpPage />} />
      </Routes>
    );
  }
  return <Portal />;
}

function Portal() {
  const [session, setSession] = useState(() => savedSignIn());
  const [notice, setNotice] = useState("");
  const navigate = useNavigate();
  const location = useLocation();

  if (session?.insurer) setMarket(session.insurer.timezone, session.insurer.currency);
  // A dealership reads its own words; before sign-in the address decides (terms.js).
  setKind(session?.accessToken ? session.insurer?.kind || "insurer" : null);
  // The demo visitor is nobody: nothing of the demo is sent with an error report.
  useEffect(() => setSentryAccount(session?.accessToken && !session.demo ? session : null), [session]);

  const signOut = useCallback(
    (message = "") => {
      forgetSignIn();
      setSession(null);
      setNotice(message);
      navigate("/sign-in", { replace: true });
    },
    [navigate]
  );

  // A live demo link: the demo's sign-in, on its first page.
  const enteredDemo = useCallback(() => {
    setSession(savedSignIn());
    navigate("/", { replace: true });
  }, [navigate]);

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

  // Read the role, rights and two-step again after a change on the Security page.
  const refreshMe = async () => {
    const fresh = await api.me();
    const remembered = !!localStorage.getItem("sanad-insurance-sign-in");
    const next = { ...savedSignIn(), ...fresh };
    keepSignIn(next, remembered);
    setSession(next);
  };
  const may = (right) => (session?.rights || []).includes(right);
  // In the demo, the pages of a real account's own team and settings say "Not in the demo".
  const own = (page) => (session?.demo ? <NotInDemo /> : page);

  if (location.pathname === "/demo") return <DemoGate onEnter={enteredDemo} />;

  if (LINK_PAGES.includes(location.pathname)) {
    return (
      <Routes>
        <Route path="/reset-password" element={<SetPassword />} />
        <Route path="/set-password" element={<SetPassword invitation />} />
      </Routes>
    );
  }

  if (!session?.accessToken) {
    return (
      <Routes>
        <Route path="/sign-in" element={<SignIn onSignedIn={signedIn} notice={notice} />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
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
        <Route path="/cases/:id/report" element={<CaseReport />} />
        <Route path="/cars" element={<Cars session={session} />} />
        <Route path="/cars/stickers" element={own(<Stickers />)} />
        <Route path="/reports" element={<Reports />} />
        <Route path="/reports/monthly/:month" element={<MonthlyReport />} />
        <Route path="/statement" element={<Statement />} />
        <Route path="/visits-advised" element={own(<VisitsAdvised session={session} />)} />
        {/* Dealerships: enrol at handover, cars towed in, branches and plans. */}
        <Route path="/enrol" element={own(<Enrol session={session} />)} />
        <Route path="/incoming" element={own(<Incoming />)} />
        <Route path="/hire-cars" element={own(<HireCars />)} />
        <Route path="/branches" element={own(<Branches session={session} />)} />
        {/* Insurers: garages, tow rules and plans. */}
        <Route path="/garages" element={<Garages session={session} />} />
        <Route path="/alerts" element={<Alerts />} />
        <Route path="/alerts/settings" element={own(<AlertSettings />)} />
        {may("team.manage") ? <Route path="/team" element={<Team />} /> : null}
        {may("activity.view") ? <Route path="/activity" element={<Activity />} /> : null}
        <Route path="/security" element={own(<Security session={session} onChanged={refreshMe} />)} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Shell>
  );
}
