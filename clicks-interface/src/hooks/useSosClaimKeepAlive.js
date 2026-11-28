import { createElement, useCallback, useEffect, useRef, useState } from "react";
import { Button, notification } from "antd";
import { useSelector } from "react-redux";
import { useAdminSocket } from "../context/AdminSocketContext.jsx";
import {
  sosErrorMessage,
  useClaimSOSMutation,
  useReleaseSOSMutation,
  useRenewSOSClaimMutation,
} from "../store/sosApi";

/**
 * Keeps a dispatcher's claim on an SOS alive while its job form is open.
 *
 *   const sosClaim = useSosClaimKeepAlive(sosData?.sos_id);
 *
 * One line is enough: the hook tells the server "still on it" at once and
 * then about every minute (POST /sos/:id/claim/renew). Without it the server
 * handed the SOS back to the queue 5 minutes after the claim, however busy
 * the dispatcher was, and a second dispatcher then took the same customer
 * (dispatcher QA, 28 Nov).
 *
 * When the claim is lost the hook says so itself, in a notice that stays on
 * screen until it is resolved:
 *   - "released": the hold ran out (no word from this form for 5 minutes,
 *     e.g. the laptop slept) and the SOS is back in the queue. The notice has
 *     a "Claim again" button.
 *   - "not_claimed": the form was opened for an SOS this dispatcher never
 *     claimed. Same notice and button.
 *   - "lost": another dispatcher or an admin holds it now. Do not create a job.
 *   - "closed": the customer cancelled it, or it was closed or scheduled.
 *   - "unconfirmed": the server could not be reached for two renewals.
 * A job created for it ("handled") ends the hook quietly.
 *
 * Returned, for a page that wants its own banner or buttons (all optional):
 *   state        "idle" | "checking" | "held" | "released" | "not_claimed" |
 *                "lost" | "closed" | "handled" | "unconfirmed" | "handed_back"
 *   held         true while this dispatcher holds the claim
 *   message      one plain sentence describing a problem state, else ""
 *   holderName   who holds it, when state is "lost" (may be "")
 *   expiresAt    when the claim lapses if nothing renews it (ISO string)
 *   reclaim()    claim it again (state "released" / "not_claimed")
 *   release()    hand it back to the queue on purpose
 *   reclaiming, releasing   true while those requests run
 *
 * @param {string|null|undefined} sosId  the SOS the form is for; falsy = off
 * @param {{ enabled?: boolean }} [options]
 */
const DEFAULT_RENEW_MS = 60 * 1000;
const RETRY_MS = 15 * 1000;

/** SOS ids whose job form is open in this browser tab (see isSosFormOpen). */
const openForms = new Map();

/**
 * True while a job form for this SOS is open in this tab. AdminLayout uses
 * it so the dispatcher on the form gets the form's notice, not a popup.
 */
export function isSosFormOpen(sosId) {
  return (openForms.get(String(sosId || "")) || 0) > 0;
}

const PROBLEM_STATES = new Set(["released", "not_claimed", "lost", "closed", "unconfirmed"]);
const STOPPED_STATES = new Set(["lost", "closed", "handled", "handed_back"]);

const TEXT = {
  released: {
    title: "Your hold on this SOS ran out",
    body:
      "It went back to the queue and the other dispatchers were alerted. Claim it again before you save this job, or another dispatcher may take it.",
  },
  not_claimed: {
    title: "You have not claimed this SOS",
    body: "Claim it before you create the job, so no other dispatcher takes the same customer.",
  },
  lost: {
    title: "Another dispatcher has this SOS now",
    body: "Do not create a job for it from this form.",
  },
  closed: {
    title: "This SOS is closed",
    body: "It can no longer be turned into a job.",
  },
  unconfirmed: {
    title: "Cannot confirm you still hold this SOS",
    body:
      "The server is not answering. Check your connection: after 5 minutes without a word from this form the SOS goes back to the queue.",
  },
};

export function useSosClaimKeepAlive(sosId, { enabled = true } = {}) {
  const id = sosId ? String(sosId) : "";
  const active = Boolean(enabled && id);
  const myId = useSelector((s) => String(s.auth?.user?._id || s.auth?.user?.id || ""));
  const socket = useAdminSocket()?.socket || null;

  const [renewClaim] = useRenewSOSClaimMutation();
  const [claimSOS, { isLoading: reclaiming }] = useClaimSOSMutation();
  const [releaseSOS, { isLoading: releasing }] = useReleaseSOSMutation();

  const [status, setStatus] = useState({
    state: active ? "checking" : "idle",
    message: "",
    holderName: "",
    expiresAt: null,
  });
  const stateRef = useRef(status.state);
  const everyRef = useRef(DEFAULT_RENEW_MS);
  const failingSinceRef = useRef(null);
  const wasHeldRef = useRef(false);
  const mountedRef = useRef(true);

  const moveTo = useCallback((state, extra = {}) => {
    if (!mountedRef.current) return;
    if (state === "held") wasHeldRef.current = true;
    stateRef.current = state;
    setStatus((prev) => ({
      ...prev,
      message: "",
      holderName: "",
      ...extra,
      state,
    }));
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // A new SOS on the same form starts over.
  useEffect(() => {
    wasHeldRef.current = false;
    failingSinceRef.current = null;
    everyRef.current = DEFAULT_RENEW_MS;
    moveTo(active ? "checking" : "idle");
  }, [active, id, moveTo]);

  // Let AdminLayout know this tab has the form open.
  useEffect(() => {
    if (!active) return undefined;
    openForms.set(id, (openForms.get(id) || 0) + 1);
    return () => {
      const left = (openForms.get(id) || 1) - 1;
      if (left > 0) openForms.set(id, left);
      else openForms.delete(id);
    };
  }, [active, id]);

  const renew = useCallback(async () => {
    if (!id) return;
    try {
      const res = await renewClaim(id).unwrap();
      failingSinceRef.current = null;
      if (Number(res?.renew_every_ms) > 0) everyRef.current = Number(res.renew_every_ms);
      moveTo("held", { expiresAt: res?.claim_expires_at || null });
    } catch (err) {
      const code = err?.data?.code;
      if (code === "SOS_ALREADY_CLAIMED") {
        moveTo("lost", {
          holderName: err.data?.claimed_by?.name || "",
          message: sosErrorMessage(err),
        });
      } else if (code === "SOS_NOT_CLAIMED") {
        moveTo(wasHeldRef.current ? "released" : "not_claimed", {
          message: sosErrorMessage(err),
        });
      } else if (code === "SOS_ALREADY_HANDLED") {
        moveTo("handled", { message: sosErrorMessage(err) });
      } else if (code === "SOS_UNAVAILABLE" || code === "SOS_NOT_FOUND") {
        moveTo("closed", { message: sosErrorMessage(err) });
      } else {
        // Network trouble or a server error: keep trying, and say so once
        // two renewals in a row have not landed.
        if (!failingSinceRef.current) failingSinceRef.current = Date.now();
        if (Date.now() - failingSinceRef.current >= 2 * everyRef.current) {
          moveTo("unconfirmed", { message: TEXT.unconfirmed.body });
        }
      }
    }
  }, [id, renewClaim, moveTo]);

  // The renewal loop: now, then every ~minute while the claim is (or may
  // still be) ours. It stops in the states where renewing cannot help.
  const looping = active && !STOPPED_STATES.has(status.state) &&
    status.state !== "released" && status.state !== "not_claimed";
  useEffect(() => {
    if (!looping) return undefined;
    let timer = null;
    let cancelled = false;
    const tick = async () => {
      await renew();
      if (cancelled) return;
      const failing = Boolean(failingSinceRef.current);
      timer = setTimeout(tick, failing ? RETRY_MS : everyRef.current);
    };
    tick();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [looping, renew]);

  // Live news about this SOS, before the next renewal would find out.
  useEffect(() => {
    if (!socket || !active) return undefined;
    const mine = (data) => String(data?.sos_id || "") === id;
    const onReleased = (data) => {
      if (!mine(data)) return;
      const previous = data?.previous_admin_id ? String(data.previous_admin_id) : "";
      if (previous && previous !== myId) return;
      moveTo(wasHeldRef.current ? "released" : "not_claimed", {
        message: TEXT.released.body,
      });
    };
    const onClaimed = (data) => {
      if (!mine(data)) return;
      if (String(data?.admin_id || "") === myId) {
        failingSinceRef.current = null;
        moveTo("held");
      } else {
        moveTo("lost", { message: TEXT.lost.body });
      }
    };
    const onCancelled = (data) => {
      if (!mine(data)) return;
      moveTo("closed", { message: "The customer cancelled this SOS." });
    };
    const onHandled = (data) => {
      if (!mine(data)) return;
      if (data?.job_id || data?.status === "accepted" || data?.status === "completed") {
        moveTo("handled", { message: "A job already exists for this SOS." });
      } else if (data?.status === "scheduled") {
        moveTo("closed", { message: "This SOS was turned into a booking for later." });
      } else {
        moveTo("closed", { message: "This SOS was closed as not a job." });
      }
    };
    socket.on("sosClaimReleased", onReleased);
    socket.on("sosClaimed", onClaimed);
    socket.on("sosCancelled", onCancelled);
    socket.on("sosHandled", onHandled);
    return () => {
      socket.off("sosClaimReleased", onReleased);
      socket.off("sosClaimed", onClaimed);
      socket.off("sosCancelled", onCancelled);
      socket.off("sosHandled", onHandled);
    };
  }, [socket, active, id, myId, moveTo]);

  const reclaim = useCallback(async () => {
    if (!id) return false;
    try {
      await claimSOS(id).unwrap();
      failingSinceRef.current = null;
      moveTo("held");
      return true;
    } catch (err) {
      const code = err?.data?.code;
      if (code === "SOS_ALREADY_CLAIMED") {
        moveTo("lost", {
          holderName: err.data?.claimed_by?.name || "",
          message: sosErrorMessage(err),
        });
      } else if (code === "SOS_UNAVAILABLE" || code === "SOS_NOT_FOUND") {
        moveTo("closed", { message: sosErrorMessage(err) });
      } else {
        notification.error({
          key: `sos-claim-error-${id}`,
          message: "Could not claim the SOS",
          description: sosErrorMessage(err, "Try again in a moment."),
        });
      }
      return false;
    }
  }, [id, claimSOS, moveTo]);

  const release = useCallback(async () => {
    if (!id) return false;
    try {
      await releaseSOS(id).unwrap();
      moveTo("handed_back");
      return true;
    } catch (err) {
      notification.error({
        key: `sos-claim-error-${id}`,
        message: "Could not hand the SOS back",
        description: sosErrorMessage(err, "Try again in a moment."),
      });
      return false;
    }
  }, [id, releaseSOS, moveTo]);

  // The on-screen notice for problem states; it goes away once resolved.
  const reclaimRef = useRef(reclaim);
  reclaimRef.current = reclaim;
  useEffect(() => {
    if (!id) return undefined;
    const key = `sos-claim-${id}`;
    const { state, message, holderName } = status;
    if (!active || !PROBLEM_STATES.has(state)) {
      notification.destroy(key);
      return undefined;
    }
    const text = TEXT[state];
    const canReclaim = state === "released" || state === "not_claimed";
    notification.warning({
      key,
      message:
        state === "lost" && holderName ? `${holderName} has this SOS now` : text.title,
      description: message && state !== "released" && state !== "not_claimed" ? message : text.body,
      duration: 0,
      placement: "top",
      actions: canReclaim
        ? createElement(
            Button,
            {
              type: "primary",
              danger: true,
              size: "small",
              onClick: () => reclaimRef.current(),
            },
            state === "released" ? "Claim again" : "Claim it"
          )
        : undefined,
    });
    return undefined;
  }, [active, id, status]);

  // Leaving the form takes its notice with it.
  useEffect(() => {
    if (!id) return undefined;
    return () => notification.destroy(`sos-claim-${id}`);
  }, [id]);

  return {
    state: status.state,
    held: status.state === "held",
    message: status.message,
    holderName: status.holderName,
    expiresAt: status.expiresAt,
    reclaim,
    release,
    reclaiming,
    releasing,
  };
}

export default useSosClaimKeepAlive;
