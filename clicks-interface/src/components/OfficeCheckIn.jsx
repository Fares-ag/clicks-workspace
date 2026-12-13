import React, { useEffect } from "react";
import { useSelector } from "react-redux";
import {
  useCheckOfficeAttendanceMutation,
  useGetOfficeAttendanceQuery,
} from "../store/officeAttendanceApi";
import { marketTimeZone } from "../utils/marketTime";
import "./OfficeCheckIn.css";

// "08:02", on the office's clock.
function clockTime(value) {
  const at = new Date(value);
  if (Number.isNaN(at.getTime())) return "";
  return at.toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: marketTimeZone(),
  });
}

/**
 * Office check-in for the day, in the top bar. It is off unless HR has
 * switched it on, and then the server says so: until it does, and whenever a
 * call fails, nothing is drawn and nothing is said.
 */
function OfficeCheckIn() {
  const token = useSelector((state) => state.auth.token);
  const { data, fulfilledTimeStamp, refetch } = useGetOfficeAttendanceQuery(undefined, {
    skip: !token,
  });
  const [check, { isLoading }] = useCheckOfficeAttendanceMutation();

  // A tab left open overnight still holds yesterday: ask again the first
  // time it is looked at on a new day.
  useEffect(() => {
    if (!token || !fulfilledTimeStamp) return undefined;
    const onShow = () => {
      if (document.visibilityState !== "visible") return;
      if (new Date(fulfilledTimeStamp).toDateString() === new Date().toDateString()) return;
      try {
        refetch();
      } catch {
        /* quiet on purpose */
      }
    };
    document.addEventListener("visibilitychange", onShow);
    return () => document.removeEventListener("visibilitychange", onShow);
  }, [token, fulfilledTimeStamp, refetch]);

  if (!data?.enabled) return null;

  const send = async (action) => {
    const result = await check(action);
    // Refused (switched off since, or the day moved on): show where it stands.
    if (result.error) {
      try {
        refetch();
      } catch {
        /* quiet on purpose */
      }
    }
  };

  if (data.checked_out_at) {
    return (
      <span className="office-checkin">
        <span className="office-checkin-text">Checked out {clockTime(data.checked_out_at)}</span>
      </span>
    );
  }
  if (data.checked_in_at) {
    return (
      <span className="office-checkin">
        <span className="office-checkin-text">In since {clockTime(data.checked_in_at)}</span>
        <button
          type="button"
          className="office-checkin-btn"
          disabled={isLoading}
          onClick={() => send("out")}
        >
          Check out
        </button>
      </span>
    );
  }
  return (
    <span className="office-checkin">
      <button
        type="button"
        className="office-checkin-btn"
        disabled={isLoading}
        onClick={() => send("in")}
      >
        Check in
      </button>
    </span>
  );
}

export default OfficeCheckIn;
