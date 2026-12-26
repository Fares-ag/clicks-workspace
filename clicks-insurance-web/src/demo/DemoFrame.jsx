// What the demo adds to the portal's frame (Shell.jsx): the banner at the top
// of every page, the side panel's "Like what you see?" box, the five-step
// tour, and the page shown where the demo has nothing to show.
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { leaveDemo, setTourStep, tourStep } from "./demoMode.js";
import "./demo.css";

const TOUR_EVENT = "sanad-demo-tour";

const STEPS = [
  {
    to: "/",
    title: "Live cases",
    text: "Everything open, live. Every case of yours is on the map and in the list as it happens. These sample cases move by themselves.",
    next: "Next: watch help arrive",
  },
  {
    to: "/",
    title: "Watch help arrive",
    text: "The blue dot is the Sanad van on its way. Your team sees its position and arrival time, never the technician's name or number.",
    next: "Next: open a case",
  },
  {
    to: "/open",
    title: "Open a case",
    text: "Pick a car, choose the problem, and it is sent to Sanad dispatch. Try plate 100 001, then follow it on Live cases.",
    next: "Next: reports",
  },
  {
    to: "/reports",
    title: "Reports",
    text: "Response times against the promise in your contract, and the monthly report.",
    next: "Next: statement",
  },
  {
    to: "/statement",
    title: "Statement",
    text: "What was used this month, priced by your contract.",
    next: "Finish the tour",
  },
];

function tellTour() {
  window.dispatchEvent(new Event(TOUR_EVENT));
}

/** The banner at the top of every page. */
export function DemoBar() {
  const navigate = useNavigate();
  const restart = () => {
    setTourStep(0);
    tellTour();
    navigate(STEPS[0].to);
  };
  return (
    <div className="demo-bar no-print" role="note">
      <span>
        <b>Demo.</b> Everything here is made up: no real cars, customers or technicians. It starts fresh when you leave.
      </span>
      <span className="acts">
        <button type="button" onClick={restart}>
          Restart the tour
        </button>
        <button type="button" className="leave" onClick={leaveDemo}>
          Leave the demo
        </button>
      </span>
    </div>
  );
}

/** The side panel's box, in place of the dispatch desk's number. */
export function DemoHelp() {
  return (
    <div className="help">
      <b>Like what you see?</b>
      Sanad RSA sets up your own portal with your cars and your team.
      <div>
        <a className="talk" href="mailto:info@sanad-rsa.com">
          Talk to us
        </a>
      </div>
    </div>
  );
}

/** The tour card: five steps, Back and Next move between the pages. */
export function DemoTour() {
  const navigate = useNavigate();
  const [step, setStep] = useState(() => tourStep());

  useEffect(() => {
    const again = () => setStep(tourStep());
    window.addEventListener(TOUR_EVENT, again);
    return () => window.removeEventListener(TOUR_EVENT, again);
  }, []);

  if (step == null) return null;
  const s = STEPS[step];
  const go = (next) => {
    if (next == null || next >= STEPS.length) {
      setTourStep(null);
      setStep(null);
      return;
    }
    setTourStep(next);
    setStep(next);
    navigate(STEPS[next].to);
  };

  return (
    <div className="demo-tour no-print" role="dialog" aria-label={`Tour, step ${step + 1} of ${STEPS.length}`}>
      <div className="tt">
        <span>{`Tour, step ${step + 1} of ${STEPS.length}`}</span>
        <button type="button" className="skip" onClick={() => go(null)}>
          Skip the tour
        </button>
      </div>
      <h2>{s.title}</h2>
      <p>{s.text}</p>
      <div className="dots" aria-hidden="true">
        {STEPS.map((x, i) => (
          <i key={x.title} className={i <= step ? "on" : ""} />
        ))}
      </div>
      <div className="go">
        <button type="button" onClick={() => go(step - 1)} disabled={step === 0}>
          Back
        </button>
        <button type="button" className="next" onClick={() => go(step + 1)}>
          {s.next}
        </button>
      </div>
    </div>
  );
}

/** Pages of your own portal that the demo does not have: the team, sign-in and alert settings. */
export function NotInDemo() {
  return (
    <>
      <div className="hd">
        <div>
          <h1>Not in the demo</h1>
          <div className="sub">This page is for your own team: logins, sign-in and alert settings. Sanad RSA sets it up with your portal.</div>
        </div>
      </div>
      <div className="card pad">
        <Link className="btn g" to="/">
          Back to live cases
        </Link>
      </div>
    </>
  );
}
