import React, { useEffect, useRef, useState } from "react";
import { useResolveJobLocationMutation } from "../store/jobApi";
import "./LocationPreview.css";

const SOURCE_TEXT = {
  coords: "from the coordinates typed",
  link: "from the map link",
  address: "from Google's reading of the address",
};

/**
 * Shows, under a job's Location field, exactly where the technician's pin
 * will be: the coordinates the server will save, how it found them, a link to
 * check them on Google Maps, a warning when Google only knows the area, and
 * the words the technician will read beside the pin.
 *
 * Dispatch used to type a place and only find out on the job page (or from
 * the technician) where it had landed (dispatcher QA, 28 Nov 2026).
 *
 * Props:
 *  - value: the Location text as typed.
 *  - onResolved(result | null): optional, told the server's answer.
 *  - note: optional line shown above the result (e.g. SOS pin rules).
 */
export default function LocationPreview({ value, onResolved, note }) {
  const [resolve] = useResolveJobLocationMutation();
  const [state, setState] = useState({ status: "idle" });
  const seq = useRef(0);
  const onResolvedRef = useRef(onResolved);
  onResolvedRef.current = onResolved;

  useEffect(() => {
    const text = String(value || "").trim();
    if (!text) {
      setState({ status: "idle" });
      onResolvedRef.current?.(null);
      return undefined;
    }
    const mine = ++seq.current;
    setState((prev) => ({ ...prev, status: "loading" }));
    const timer = setTimeout(async () => {
      try {
        const result = await resolve(text).unwrap();
        if (mine !== seq.current) return;
        setState({ status: "ok", result });
        onResolvedRef.current?.(result);
      } catch (err) {
        if (mine !== seq.current) return;
        setState({
          status: "error",
          message:
            err?.data?.message ||
            "Could not check this place. The job can still be saved; the server checks it again.",
        });
        onResolvedRef.current?.(null);
      }
    }, 700);
    return () => clearTimeout(timer);
  }, [value, resolve]);

  if (state.status === "idle") return note ? <div className="location-preview-note">{note}</div> : null;

  return (
    <div className="location-preview" aria-live="polite">
      {note && <div className="location-preview-note">{note}</div>}
      {state.status === "loading" && <div className="location-preview-muted">Finding the place…</div>}
      {state.status === "error" && <div className="location-preview-error">{state.message}</div>}
      {state.status === "ok" && state.result && (
        <>
          <div className="location-preview-line">
            <span className="location-preview-pin">Technician's pin: {state.result.location}</span>
            <span className="location-preview-muted"> · {SOURCE_TEXT[state.result.source] || ""}</span>
            {" · "}
            <a href={state.result.maps_url} target="_blank" rel="noreferrer">
              Check on Google Maps
            </a>
          </div>
          {state.result.formatted_address && (
            <div className="location-preview-muted">Google reads it as: {state.result.formatted_address}</div>
          )}
          {state.result.approximate && (
            <div className="location-preview-warning">
              {state.result.source === "link"
                ? "This link has no pin, only the centre of the sender's map: the place may be off. Ask the customer to share their location (a pin)."
                : "Google only knows the area for this address, not the exact spot. Check the pin, or ask the customer to share their location."}
            </div>
          )}
          {state.result.label && (
            <div className="location-preview-muted">
              The technician also reads: “{state.result.label}”
            </div>
          )}
        </>
      )}
    </div>
  );
}
