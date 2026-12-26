import React, { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useGetLiveCallQuery } from "../store/phoneCallsApi";
import { usePageVisible } from "../hooks/usePageVisible";
import { currentMarket } from "../utils/market";
import { jobLine, leadFromCall, showPhone } from "../utils/phoneCalls";
import "./PhoneCalls.css";

const POLL_ONLINE_MS = 3000;
const POLL_OFFLINE_MS = 20000;
/** The phone link is off in this country: hardly ask at all. */
const POLL_OFF_MS = 10 * 60 * 1000;
/** After an answered call ends the card stays a moment, to start the lead. */
const KEEP_MS = 60 * 1000;

export function PhoneIcon({ size = 16 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z" />
    </svg>
  );
}

const day = (value) =>
  new Date(value).toLocaleDateString("en-GB", {
    day: "numeric", month: "short", year: "numeric", timeZone: currentMarket().timezone || "Asia/Qatar",
  });

/** The call the card shows now, or null: the live one, or one that just ended. */
function useCardCall(live) {
  const [ended, setEnded] = useState(null);
  const last = useRef(null);
  useEffect(() => {
    if (live) {
      last.current = live;
      setEnded(null);
      return undefined;
    }
    const before = last.current;
    last.current = null;
    // Never picked up: it goes to Missed calls, not here.
    if (!before || before.ringing) return undefined;
    setEnded(before);
    return undefined;
  }, [live]);
  useEffect(() => {
    if (!ended) return undefined;
    const timer = setTimeout(() => setEnded(null), KEEP_MS);
    return () => clearTimeout(timer);
  }, [ended]);
  if (live) return live;
  return ended ? { ...ended, over: true } : null;
}

/** Who is calling the office, in the corner of every page. */
export default function CallerCard() {
  const navigate = useNavigate();
  const visible = usePageVisible();
  const [pollMs, setPollMs] = useState(POLL_OFF_MS);
  const { data } = useGetLiveCallQuery(undefined, {
    pollingInterval: visible ? pollMs : 0,
  });
  useEffect(() => {
    setPollMs(!data?.enabled ? POLL_OFF_MS : data.online ? POLL_ONLINE_MS : POLL_OFFLINE_MS);
  }, [data?.enabled, data?.online]);

  const call = useCardCall(data?.enabled ? data.call : null);
  const [closed, setClosed] = useState("");
  if (!call || closed === call.id) return null;

  const { caller } = call;
  const phone = showPhone(caller.phone);
  const title = caller.name || (caller.known ? phone : caller.phone ? "New customer" : "Hidden number");
  let line = call.over ? "The call has ended" : call.ringing ? "Calling now" : "On the phone now";
  if (caller.phone) {
    line = call.over ? `${phone}, the call has ended` : `${phone} is ${call.ringing ? "calling" : "on the phone"}`;
  }
  const close = () => setClosed(call.id);
  const go = (to, state) => {
    close();
    navigate(to, state ? { state } : undefined);
  };
  const startLead = () => go("/leads/new", leadFromCall({ callId: call.id, phone: caller.phone, caller }));
  const main = caller.openJob
    ? { label: "Open the job", run: () => go(`/jobs/${caller.openJob.id}`) }
    : caller.openLead
      ? { label: "Open the lead", run: () => go(`/leads/${caller.openLead.id}`) }
      : null;

  return (
    <section className="caller-card" role="status" aria-label="Phone call">
      <header className="caller-card-head">
        <span className="caller-card-icon"><PhoneIcon /></span>
        <div>
          <strong>{title}</strong>
          <span>{line}</span>
        </div>
        <button type="button" className="caller-card-close" aria-label="Close" onClick={close}>
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
            <path d="M11 1L1 11M1 1L11 11" stroke="currentColor" strokeWidth="1.67" strokeLinecap="round" />
          </svg>
        </button>
      </header>
      <div className="caller-card-body">
        {caller.openJob && (
          <div className="caller-card-job">
            <b>Open job: {caller.openJob.type || "Job"}</b>
            {jobLine(caller.openJob) && <div>{jobLine(caller.openJob)}</div>}
            {caller.openJob.place && <div>{caller.openJob.place}</div>}
          </div>
        )}
        {!caller.openJob && caller.openLead && (
          <div className="caller-card-job">
            <b>Open lead</b>
            {caller.openLead.inquiry && <div className="caller-card-clip">{caller.openLead.inquiry}</div>}
          </div>
        )}
        {!caller.known && <p>{caller.phone ? "This number is not in Sanad yet." : "The caller's number is hidden."}</p>}
        {(caller.car || caller.membershipUntil || caller.pastJobs > 0) && (
          <dl>
            {caller.car && (<><dt>Car</dt><dd>{caller.car}</dd></>)}
            {caller.membershipUntil && (<><dt>Membership</dt><dd>Active until {day(caller.membershipUntil)}</dd></>)}
            {caller.pastJobs > 0 && (<><dt>Past jobs</dt><dd>{caller.pastJobs}</dd></>)}
          </dl>
        )}
      </div>
      <footer className="caller-card-foot">
        {main && <button type="button" className="phone-btn-main" onClick={main.run}>{main.label}</button>}
        <button type="button" className={main ? "phone-btn" : "phone-btn-main"} onClick={startLead}>
          {main ? "New lead" : "Start a lead"}
        </button>
      </footer>
    </section>
  );
}
