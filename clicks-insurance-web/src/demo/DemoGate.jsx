// /demo#<token>: a private demo link. The token sits after "#", so it never
// reaches a server log or a Referer header; it is taken out of the address
// bar at once. The server says only whether the link is live; the demo then
// runs in this browser on made-up data (demoMode.js) and asks nothing more.
import { useEffect, useRef, useState } from "react";
import { api } from "../api.js";
import { enterDemo, forgetDemo } from "./demoMode.js";
import "./demo.css";

function tokenInAddress() {
  const text = String(window.location.hash || "").replace(/^#/, "");
  return /^[A-Za-z0-9_-]{20,200}$/.test(text) ? text : "";
}

export default function DemoGate({ onEnter }) {
  const [token] = useState(tokenInAddress);
  const [state, setState] = useState(token ? "checking" : "ended");
  const asked = useRef(false);

  useEffect(() => {
    if (window.location.hash) window.history.replaceState(null, "", window.location.pathname + window.location.search);
    if (asked.current || !token) return;
    asked.current = true;
    // A demo already open in this tab ends here: the new link is checked on its own.
    forgetDemo();
    api
      .openDemo(token)
      .then((answer) => {
        if (answer && answer.valid === true) {
          enterDemo();
          onEnter();
        } else {
          setState("ended");
        }
      })
      .catch((err) => setState(err && err.status === 0 ? "offline" : "ended"));
  }, [token, onEnter]);

  return (
    <div className="demo-gate">
      <div className="box">
        <img src="/logo-red.png" alt="Sanad RSA" />
        {state === "checking" ? <p className="mut">Opening the demo…</p> : null}
        {state === "ended" ? <p>This demo link has ended or is not valid. Ask Sanad RSA for a new one.</p> : null}
        {state === "offline" ? <p>No connection to Sanad. Check your internet and try again.</p> : null}
      </div>
    </div>
  );
}
