import { useEffect, useRef, useState } from "react";
import { useSelector } from "react-redux";
import { useGetMoneyRequestCountsQuery } from "../store/moneyRequestsApi";
import { isSoundOn, playChime, primeSoundOnFirstGesture } from "../utils/requestChime";

const POLL_MS = 20000;

function pageVisible() {
  return typeof document === "undefined" || document.visibilityState !== "hidden";
}

function newerThan(a, b) {
  if (!a) return false;
  if (!b) return true;
  return new Date(a).getTime() > new Date(b).getTime();
}

/**
 * The waiting money requests, for the menu badge. Asks the server every 20 s
 * while the portal is signed in and on screen (not while the tab is hidden),
 * and plays the chime when a new request has arrived since the last answer.
 * The first answer after loading or signing in never chimes.
 */
export function useMoneyRequestAlerts() {
  const token = useSelector((state) => state.auth.token);
  const [visible, setVisible] = useState(pageVisible);
  const { data, refetch } = useGetMoneyRequestCountsQuery(undefined, {
    skip: !token,
    pollingInterval: visible ? POLL_MS : 0,
  });
  const lastSeen = useRef(null);

  useEffect(() => primeSoundOnFirstGesture(), []);

  useEffect(() => {
    const onVisibility = () => setVisible(pageVisible());
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  // Back on screen: ask at once instead of waiting for the next poll.
  useEffect(() => {
    if (visible && token) refetch();
  }, [visible, token, refetch]);

  // A new sign-in starts fresh: its first answer is not "new".
  useEffect(() => {
    lastSeen.current = null;
  }, [token]);

  useEffect(() => {
    if (!data) return;
    const now = { waiting: Number(data.waiting) || 0, latest: data.latest_waiting_at || null };
    const before = lastSeen.current;
    lastSeen.current = now;
    if (!before) return;
    if ((now.waiting > before.waiting || newerThan(now.latest, before.latest)) && isSoundOn()) {
      playChime();
    }
  }, [data]);

  return { waiting: Number(data?.waiting) || 0, approved: Number(data?.approved) || 0 };
}
