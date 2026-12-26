import React, { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  useClearMissedCallMutation,
  useGetCustomerCallsQuery,
  useGetMissedCallsQuery,
  usePlayRecordingMutation,
} from "../store/phoneCallsApi";
import { usePageVisible } from "../hooks/usePageVisible";
import { currentMarket } from "../utils/market";
import { describeMissed, leadFromCall, showLength, showPhone } from "../utils/phoneCalls";
import "./PhoneCalls.css";

const zone = () => currentMarket().timezone || "Asia/Qatar";
const clock = (value) =>
  new Date(value).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: zone() });
const dayOf = (value) =>
  new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: zone() });
const when = (value) => (dayOf(value) === dayOf(new Date()) ? `Today, ${clock(value)}` : `${dayOf(value)}, ${clock(value)}`);

/** Callers nobody has spoken to yet. Shown on Leads only when there are any. */
export function MissedCalls() {
  const navigate = useNavigate();
  const visible = usePageVisible();
  const [pollMs, setPollMs] = useState(0);
  const { data } = useGetMissedCallsQuery(undefined, {
    pollingInterval: visible ? pollMs : 0,
    refetchOnMountOrArgChange: true,
  });
  const [clear, { isLoading: clearing }] = useClearMissedCallMutation();
  useEffect(() => setPollMs(data?.enabled ? 30000 : 0), [data?.enabled]);
  const calls = data?.calls || [];
  if (!calls.length) return null;

  const onClear = async (phone) => {
    try {
      await clear(phone).unwrap();
    } catch (err) {
      alert(err?.data?.message || "The call could not be cleared");
    }
  };

  return (
    <section className="missed-calls">
      <h2>Missed calls</h2>
      {calls.map(({ phone, at, times, caller }) => (
        <div className="missed-call" key={phone}>
          <div className="missed-call-who">
            <b>{caller?.name || showPhone(phone)}</b>
            <small>{[caller?.name ? showPhone(phone) : "", describeMissed(caller, times)].filter(Boolean).join(" · ")}</small>
          </div>
          <span className="missed-call-time">{when(at).replace("Today, ", "")}</span>
          <div className="missed-call-actions">
            <button type="button" className="phone-btn-main" onClick={() => navigate("/leads/new", { state: leadFromCall({ phone, caller }) })}>
              Start a lead
            </button>
            <button type="button" className="phone-btn" disabled={clearing} onClick={() => onClear(phone)}>
              Clear
            </button>
          </div>
        </div>
      ))}
    </section>
  );
}

function callTitle(call) {
  const by = call.extension ? `extension ${call.extension}` : "";
  if (call.direction === "outbound") {
    return `${by ? `We called from ${by}` : "We called"}${call.answered ? "" : ", no answer"}`;
  }
  if (!call.answered) return "Customer called, not answered";
  return by ? `Customer called, answered on ${by}` : "Customer called, answered";
}

function CallRow({ call, kind, id, canListen }) {
  const [play, { isLoading }] = usePlayRecordingMutation();
  const [audio, setAudio] = useState("");
  const [problem, setProblem] = useState("");
  const held = useRef("");
  // Let go of the browser's copy when the page is left.
  useEffect(() => () => { if (held.current) URL.revokeObjectURL(held.current); }, []);

  const onPlay = async () => {
    setProblem("");
    try {
      const url = await play({ kind, id, callId: call.id }).unwrap();
      held.current = url;
      setAudio(url);
    } catch (err) {
      setProblem(err?.data?.message || "The recording could not be fetched. Try again.");
    }
  };

  return (
    <div className="customer-call">
      <div className="customer-call-line">
        <div className="missed-call-who">
          <b>{callTitle(call)}</b>
          <small>{[when(call.at), call.answered ? showLength(call.seconds) : "", call.note].filter(Boolean).join(" · ")}</small>
        </div>
        {canListen && call.hasRecording && !audio && (
          <button type="button" className="phone-btn" onClick={onPlay} disabled={isLoading}>
            {isLoading ? "Fetching…" : "Listen"}
          </button>
        )}
      </div>
      {audio && (
        <audio
          controls
          autoPlay
          src={audio}
          controlsList="nodownload"
          onError={() => { setAudio(""); setProblem("This browser cannot play the phone system's recording format."); }}
        />
      )}
      {problem && <p className="customer-call-problem" role="alert">{problem}</p>}
    </div>
  );
}

/** The calls with a lead's or job's customer. Nothing is shown without any. */
export function CustomerCalls({ kind, id, className = "" }) {
  const { data } = useGetCustomerCallsQuery({ kind, id }, { skip: !id, refetchOnMountOrArgChange: true });
  const calls = data?.calls || [];
  if (!calls.length) return null;
  return (
    <section className={`customer-calls ${className}`.trim()}>
      <h2>Calls</h2>
      {calls.map((call) => (
        <CallRow key={call.id} call={call} kind={kind} id={id} canListen={data.canListen} />
      ))}
    </section>
  );
}
