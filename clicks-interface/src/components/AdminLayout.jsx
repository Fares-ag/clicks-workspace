import React, { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { Button, message, notification } from "antd";
import { useDispatch, useSelector, useStore } from "react-redux";
import { Outlet, useNavigate } from "react-router-dom";
import io from "socket.io-client";
import AdminSidebar from "./AdminSidebar.jsx";
import AdminTopBar from "./AdminTopBar.jsx";
import SOSNotification from "./SOSNotification.jsx";
import ServiceRequestNotification from "./ServiceRequestNotification.jsx";
import BusinessJobNotification from "./BusinessJobNotification.jsx";
import TechnicianJobNotification from "./TechnicianJobNotification.jsx";
import HoldRequestNotification from "./HoldRequestNotification.jsx";
import { apiSlice } from "../store/apiSlice";
import {
  sosApi,
  sosErrorMessage,
  useClaimSOSMutation,
  useCloseSOSMutation,
  useGetSOSByIdQuery,
  useScheduleSOSMutation,
} from "../store/sosApi";
import {
  serviceRequestApi,
  useGetServiceRequestStatusQuery,
} from "../store/serviceRequestApi";
import { notificationApi } from "../store/notificationApi";
import { useGetJobByIdQuery } from "../store/jobApi";
import { AdminSocketContext } from "../context/AdminSocketContext.jsx";
import { prefetchCriticalAdminData } from "../utils/prefetchAdmin";
import { useAdminRole } from "../utils/adminRoles";
import { prefetchAdminRouteChunksWhenIdle } from "../utils/prefetchAdminRoutes";
import {
  installNotificationSoundUnlock,
  isNotificationSoundLocked,
  playNotificationSound,
  startAlarm,
  stopAlarm,
  subscribeNotificationSoundLock,
  unlockNotificationSound,
} from "../utils/notificationSound";
import {
  NOTIFICATION_TYPES,
  enqueueNotification,
  withoutNotification,
} from "../utils/notificationUtils";
import { isSosFormOpen } from "../hooks/useSosClaimKeepAlive";
import AnnouncementBar from "./AnnouncementBar.jsx";
import CallerCard from "./CallerCard.jsx";
import "antd/dist/reset.css";
import "./AdminLayout.css";

/** An SOS missed while the connection was down pops up if it is this recent. */
const MISSED_SOS_MAX_AGE_MS = 2 * 60 * 60 * 1000;
/** How often an open popup checks that its request is still waiting. */
const POPUP_RECHECK_MS = 15 * 1000;
/** Lists read on reconnect to re-sync the popups (the server's page limit). */
const RESYNC_LIMIT = 100;
/** Retries after the server refused the live connection, slowest last. */
const AUTH_RETRY_BASE_MS = 15 * 1000;
const AUTH_RETRY_MAX_MS = 5 * 60 * 1000;

const SOS_GONE_CODES = new Set([
  "SOS_ALREADY_CLAIMED",
  "SOS_UNAVAILABLE",
  "SOS_ALREADY_HANDLED",
  "SOS_NOT_FOUND",
  "SOS_NOT_CLOSABLE",
]);

/** Fields the job form reads from an SOS (see SOSInbox toJobPayload). */
function sosFormData(sos) {
  return {
    sos_id: sos.sos_id || sos._id,
    customer_id: sos.customer_id,
    customer_vehicle_id: sos.customer_vehicle_id,
    customer: sos.customer,
    vehicle: sos.vehicle,
    location: sos.location,
    expires_at: sos.expires_at,
    status: sos.status,
    skip_vehicle: sos.skip_vehicle ?? !sos.customer_vehicle_id,
    service_type: sos.service_type,
    outstanding_balance: sos.outstanding_balance || 0,
  };
}

/** Small fixed prompt while the browser still blocks sound on this page. */
function SoundUnlockPrompt() {
  return (
    <button
      type="button"
      className="admin-sound-unlock"
      onClick={() => {
        unlockNotificationSound();
        // After the unlock has primed the player, a short test so they hear it.
        setTimeout(playNotificationSound, 300);
      }}
    >
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          d="M4 9v6h4l5 4V5L8 9H4Z"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
        <path
          d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
      </svg>
      Click to enable alert sounds
    </button>
  );
}

function AdminLayout() {
  const [sidebarOpen, setSidebarOpen] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth > 900 : true
  );
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth <= 900 : false
  );
  const [notificationQueue, setNotificationQueue] = useState([]);
  const [socket, setSocket] = useState(null);
  const [socketConnected, setSocketConnected] = useState(false);
  const [soundLocked, setSoundLocked] = useState(() => isNotificationSoundLocked());
  const navigate = useNavigate();
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  const dispatch = useDispatch();
  const store = useStore();
  const { user, token } = useSelector((state) => state.auth);
  const hasToken = Boolean(token);
  // The country this tab works in (null for someone with one country).
  const marketCode = useSelector((state) => state.market?.code || null);
  const userId = user?._id || user?.id;
  // SOS alerts, bookings and job events belong to dispatch. A role outside it
  // (Mobile Support Specialist) gets no socket and no dispatch prefetch: the
  // server refuses both, and a refused socket would redial for ever.
  const { isOps } = useAdminRole();
  // SOS this dispatcher dismissed: not popped up again on a reconnect (an
  // escalation or a release still brings them back, on purpose).
  const dismissedSosRef = useRef(new Set());

  const [claimSOS] = useClaimSOSMutation();
  const [closeSOS] = useCloseSOSMutation();
  const [scheduleSOS] = useScheduleSOSMutation();

  const activeNotification = notificationQueue[0] ?? null;
  const queueCount = notificationQueue.length;

  const removeNotification = useCallback((type, id) => {
    if (!id) return;
    setNotificationQueue((queue) => withoutNotification(queue, type, String(id)));
  }, []);

  useEffect(() => {
    if (!isOps) return undefined;
    prefetchCriticalAdminData(dispatch);
    prefetchAdminRouteChunksWhenIdle();
    installNotificationSoundUnlock();
    setSoundLocked(isNotificationSoundLocked());
    return subscribeNotificationSoundLock(setSoundLocked);
  }, [dispatch, isOps]);

  useEffect(() => {
    let wasMobile = window.innerWidth <= 900;
    const onResize = () => {
      const mobile = window.innerWidth <= 900;
      setIsMobile(mobile);
      if (mobile !== wasMobile) {
        setSidebarOpen(!mobile);
        wasMobile = mobile;
      }
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    if (!isMobile || !sidebarOpen) return undefined;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [isMobile, sidebarOpen]);

  // An SOS on screen rings every few seconds until it is dismissed, claimed
  // or taken by someone else. Other popups sound once when they arrive.
  const sosOnScreen = activeNotification?.type === NOTIFICATION_TYPES.SOS;
  useEffect(() => {
    if (!sosOnScreen) return undefined;
    startAlarm();
    return () => stopAlarm();
  }, [sosOnScreen]);

  useEffect(() => {
    if (!userId || !hasToken || !isOps) {
      return undefined;
    }

    const myId = String(userId);
    let disposed = false;
    let everConnected = false;
    let authRetries = 0;
    let retryTimer = null;

    const enqueue = (type, data) =>
      setNotificationQueue((queue) => enqueueNotification(queue, { type, data }));
    const remove = (type, id) => {
      if (id) setNotificationQueue((queue) => withoutNotification(queue, type, String(id)));
    };
    const refreshSos = () => dispatch(apiSlice.util.invalidateTags(["SOS", "NavBadges"]));
    const refreshBell = () => dispatch(apiSlice.util.invalidateTags(["Notifications"]));

    /** The SOS as it is now, if it still waits for a dispatcher. */
    const loadWaitingSos = async (sosId) => {
      const result = await dispatch(
        sosApi.endpoints.getSOSById.initiate(String(sosId), {
          forceRefetch: true,
          subscribe: false,
        })
      );
      const row = result?.data?.request;
      if (!row || row.status !== "pending" || row.claimed_by) return null;
      return row;
    };

    /**
     * An SOS that is waiting again: escalated (still nobody on it) or back in
     * the queue after a claim. It pops up again, even if dismissed, and rings.
     */
    const realertSos = async (data, realert) => {
      const sosId = String(data?.sos_id || "");
      if (!sosId) return;
      dismissedSosRef.current.delete(sosId);
      // The dispatcher whose form is open for it hears it from the form.
      if (
        realert === "released" &&
        String(data?.previous_admin_id || "") === myId &&
        isSosFormOpen(sosId)
      ) {
        return;
      }
      const row = await loadWaitingSos(sosId).catch(() => null);
      if (disposed) return;
      if (!row) {
        remove(NOTIFICATION_TYPES.SOS, sosId);
        return;
      }
      enqueue(NOTIFICATION_TYPES.SOS, {
        ...row,
        escalation_level: Math.max(
          Number(row.escalation_level) || 0,
          Number(data?.escalation_level) || 0
        ),
        realert,
        release_reason: data?.reason || null,
      });
    };

    /**
     * After the connection comes back: read everything again, drop popups
     * for requests that were dealt with meanwhile, and pop up an SOS that
     * arrived while it was down.
     */
    const resyncAfterReconnect = async () => {
      dispatch(
        apiSlice.util.invalidateTags([
          "SOS",
          "ServiceRequest",
          "NavBadges",
          "Notifications",
          "Job",
          "Dashboard",
          "SupportTicket",
        ])
      );
      const [sosRes, srRes] = await Promise.all([
        dispatch(
          sosApi.endpoints.getSOSRequests.initiate(
            { page: 1, limit: RESYNC_LIMIT, status: "pending", sort: "oldest" },
            { forceRefetch: true, subscribe: false }
          )
        ),
        dispatch(
          serviceRequestApi.endpoints.getServiceRequests.initiate(
            { page: 1, limit: RESYNC_LIMIT, status: "pending" },
            { forceRefetch: true, subscribe: false }
          )
        ),
      ]).catch(() => [null, null]);
      if (disposed) return;

      const sosData = sosRes?.data;
      if (sosData?.requests) {
        const complete = (sosData.pagination?.total ?? 0) <= sosData.requests.length;
        const waiting = sosData.requests.filter((r) => r.status === "pending" && !r.claimed_by);
        const waitingIds = new Set(waiting.map((r) => String(r.sos_id)));
        const cutoff = Date.now() - MISSED_SOS_MAX_AGE_MS;
        setNotificationQueue((queue) => {
          let next = complete
            ? queue.filter(
                (item) => item.type !== NOTIFICATION_TYPES.SOS || waitingIds.has(item.id)
              )
            : queue;
          for (const row of waiting) {
            const id = String(row.sos_id);
            if (dismissedSosRef.current.has(id) || isSosFormOpen(id)) continue;
            if (next.some((item) => item.type === NOTIFICATION_TYPES.SOS && item.id === id)) {
              continue;
            }
            if (new Date(row.createdAt).getTime() < cutoff) continue;
            next = enqueueNotification(next, {
              type: NOTIFICATION_TYPES.SOS,
              data: { ...row, realert: "missed" },
            });
          }
          return next;
        });
      }

      const srData = srRes?.data;
      if (srData?.requests && (srData.pagination?.total ?? 0) <= srData.requests.length) {
        const open = new Set(
          srData.requests
            .filter((r) => r.status === "pending" && !r.job_id)
            .map((r) => String(r.service_request_id || r._id))
        );
        setNotificationQueue((queue) =>
          queue.filter(
            (item) => item.type !== NOTIFICATION_TYPES.SERVICE_REQUEST || open.has(item.id)
          )
        );
      }
    };

    const socketUrl = import.meta.env.VITE_SOCKET_URL || "http://localhost:5001";
    const adminSocket = io(`${socketUrl}/admin`, {
      transports: ["websocket", "polling"],
      reconnection: true,
      // Never give up. Ten attempts ran out in under a minute, so an outage
      // longer than that (a slow deploy) left the dashboard permanently
      // without SOS alerts or map updates until someone reloaded the page.
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 10000,
      // Read on every (re)connect, so a refreshed sign-in is used at once and
      // a token refresh does not tear down a live connection.
      // `country`: the country this tab works in, for everyone who has one
      // chosen (a Super Admin's entered country, or the one picked by
      // someone with several). The server hears only from a login that
      // works there. None chosen: the login's home country.
      auth: (cb) => {
        const current = store.getState().auth?.token;
        cb(marketCode ? { token: current, country: marketCode } : { token: current });
      },
    });

    adminSocket.on("connect", () => {
      setSocketConnected(true);
      adminSocket.emit("register", userId);
      authRetries = 0;
      const isReconnect = everConnected;
      everConnected = true;
      if (isReconnect) resyncAfterReconnect().catch(() => {});
    });

    /**
     * The server refused this connection ("Unauthorized") or closed it
     * (session revoked): usually an expired sign-in. Any signed-in call
     * through the API refreshes the sign-in (or signs out when that is
     * impossible); then dial again with the new token. A refusal with a
     * still-valid token (the server could not check it) waits longer each
     * time instead of hammering it.
     */
    const recoverFromRefusal = () => {
      const tokenBefore = store.getState().auth?.token;
      Promise.resolve(
        dispatch(
          notificationApi.endpoints.getUnreadNotificationCount.initiate(undefined, {
            forceRefetch: true,
            subscribe: false,
          })
        )
      )
        .catch(() => {})
        .finally(() => {
          if (disposed) return;
          const tokenNow = store.getState().auth?.token;
          if (!tokenNow) return; // signed out: this effect is torn down
          const refreshed = tokenNow !== tokenBefore;
          authRetries = refreshed ? 0 : authRetries + 1;
          const wait = refreshed
            ? 0
            : Math.min(AUTH_RETRY_MAX_MS, AUTH_RETRY_BASE_MS * 2 ** (authRetries - 1));
          clearTimeout(retryTimer);
          retryTimer = setTimeout(() => {
            if (!disposed && !adminSocket.connected) adminSocket.connect();
          }, wait);
        });
    };

    adminSocket.on("disconnect", (reason) => {
      setSocketConnected(false);
      // Closed by the server on purpose: socket.io does not redial by itself.
      if (reason === "io server disconnect" && !disposed) recoverFromRefusal();
    });

    adminSocket.on("connect_error", (error) => {
      setSocketConnected(false);
      // Network trouble: socket.io keeps redialling by itself.
      if (adminSocket.active) return;
      console.error("Socket connection refused:", error?.message);
      recoverFromRefusal();
    });

    adminSocket.on("newSOSRequest", (data) => {
      dismissedSosRef.current.delete(String(data?.sos_id || ""));
      enqueue(NOTIFICATION_TYPES.SOS, data);
      refreshSos();
      refreshBell();
    });

    // Still nobody on it (2 min: everyone again; 5 min: on-call; 8 min: the
    // customer is told). It pops up again and rings.
    adminSocket.on("sosEscalated", (data) => {
      refreshSos();
      refreshBell();
      realertSos(data, "escalated").catch(() => {});
    });

    // A claim ran out or was handed back: the SOS is waiting again.
    adminSocket.on("sosClaimReleased", (data) => {
      refreshSos();
      refreshBell();
      realertSos(data, "released").catch(() => {});
    });

    adminSocket.on("newServiceRequest", (data) => {
      enqueue(NOTIFICATION_TYPES.SERVICE_REQUEST, data);
      dispatch(apiSlice.util.invalidateTags(["ServiceRequest", "NavBadges"]));
      refreshBell();
      playNotificationSound();
    });

    adminSocket.on("serviceRequestCancelled", (data) => {
      const cancelledId = data?.service_request_id || data?.id || data?._id;
      setNotificationQueue((queue) => {
        if (cancelledId) {
          return withoutNotification(queue, NOTIFICATION_TYPES.SERVICE_REQUEST, String(cancelledId));
        }
        return queue.filter((item) => item.type !== NOTIFICATION_TYPES.SERVICE_REQUEST);
      });
      dispatch(apiSlice.util.invalidateTags(["ServiceRequest", "Lead", "NavBadges"]));
      refreshBell();
    });

    adminSocket.on("newBusinessLead", (data) => {
      enqueue(NOTIFICATION_TYPES.BUSINESS_LEAD, data);
      dispatch(apiSlice.util.invalidateTags(["Lead", "NavBadges"]));
      refreshBell();
      playNotificationSound();
    });

    adminSocket.on("newBusinessJob", (data) => {
      // Legacy job event — treat as lead if lead_id present
      const type = data?.lead_id
        ? NOTIFICATION_TYPES.BUSINESS_LEAD
        : NOTIFICATION_TYPES.BUSINESS_JOB;
      enqueue(type, data);
      dispatch(apiSlice.util.invalidateTags(["Lead", "Job", "NavBadges"]));
      refreshBell();
      playNotificationSound();
    });

    adminSocket.on("newTechnicianJob", (data) => {
      enqueue(NOTIFICATION_TYPES.TECHNICIAN_JOB, data);
      dispatch(apiSlice.util.invalidateTags(["Job", "NavBadges"]));
      refreshBell();
      playNotificationSound();
    });

    adminSocket.on("jobStatusUpdated", () => {
      dispatch(apiSlice.util.invalidateTags(["Job", "Dashboard"]));
    });

    // A technician handed a job back: it needs someone new, now.
    adminSocket.on("jobNeedsRedispatch", (data) => {
      dispatch(apiSlice.util.invalidateTags(["Job", "Dashboard", "NavBadges"]));
      refreshBell();
      playNotificationSound();
      const jobId = data?.job_id ? String(data.job_id) : "";
      const key = `redispatch-${jobId || Date.now()}`;
      notification.warning({
        key,
        message: "A job needs a new technician",
        description: data?.reason
          ? `The technician gave it back: ${String(data.reason).slice(0, 160)}`
          : "The technician gave it back and it is waiting for someone else.",
        duration: 0,
        placement: "topRight",
        actions: jobId ? (
          <Button
            type="primary"
            size="small"
            onClick={() => {
              notification.destroy(key);
              navigateRef.current(`/jobs/${jobId}`);
            }}
          >
            Open job
          </Button>
        ) : undefined,
      });
    });

    adminSocket.on("holdRequestPending", (data) => {
      enqueue(NOTIFICATION_TYPES.HOLD_REQUEST, data);
      dispatch(apiSlice.util.invalidateTags(["Job", "NavBadges"]));
      refreshBell();
      playNotificationSound();
    });

    // Approved or refused on another screen.
    adminSocket.on("holdRequestResolved", (data) => {
      remove(NOTIFICATION_TYPES.HOLD_REQUEST, data?.job_id);
      dispatch(apiSlice.util.invalidateTags(["Job", "NavBadges"]));
    });

    adminSocket.on("newSupportTicket", (data) => {
      dispatch(apiSlice.util.invalidateTags(["SupportTicket", "NavBadges"]));
      refreshBell();
      message.info(
        data?.ticket_number
          ? `New support request ${data.ticket_number}`
          : "New support request"
      );
    });

    adminSocket.on("sosExpired", (data) => {
      remove(NOTIFICATION_TYPES.SOS, data?.sos_id);
      refreshSos();
      refreshBell();
    });

    // Another dispatcher took it: the popup goes, quietly.
    adminSocket.on("sosClaimed", (data) => {
      if (String(data?.admin_id) !== myId) {
        remove(NOTIFICATION_TYPES.SOS, data?.sos_id);
      }
      refreshSos();
      refreshBell();
    });

    adminSocket.on("sosCancelled", (data) => {
      remove(NOTIFICATION_TYPES.SOS, data?.sos_id);
      refreshSos();
      refreshBell();
    });

    // Closed as not a job, scheduled, or given a job somewhere else.
    adminSocket.on("sosHandled", (data) => {
      remove(NOTIFICATION_TYPES.SOS, data?.sos_id);
      refreshSos();
      refreshBell();
    });

    adminSocket.on("error", (err) => {
      if (err?.code === "SOS_ALREADY_CLAIMED" || err?.code === "SOS_UNAVAILABLE") {
        message.error(
          err.code === "SOS_ALREADY_CLAIMED"
            ? "SOS already claimed by another dispatcher"
            : "SOS is no longer available"
        );
        // The SOS the error is about, never just the first popup.
        remove(NOTIFICATION_TYPES.SOS, err?.sos_id);
        refreshSos();
        refreshBell();
      }
    });

    setSocket(adminSocket);

    return () => {
      disposed = true;
      clearTimeout(retryTimer);
      adminSocket.disconnect();
    };
    // `navigate` is deliberately not a dependency: react-router re-creates it on
    // every navigation, which would tear down and re-dial this socket on each
    // route change and drop any SOS / service-request event in that window.
    // `token` is not one either: the socket reads the current token itself on
    // every (re)connect, so a sign-in refresh keeps the live connection.
  }, [userId, hasToken, dispatch, isOps, marketCode, store]);

  // ---------------------------------------------------------------------
  // The popup on screen checks, while it is up, that its request still
  // waits: another dispatcher may have dealt with it on a screen whose
  // event never reached this one.
  // ---------------------------------------------------------------------
  const activeSosId =
    activeNotification?.type === NOTIFICATION_TYPES.SOS ? activeNotification.id : null;
  const { data: activeSosRow, error: activeSosError } = useGetSOSByIdQuery(activeSosId, {
    skip: !activeSosId,
    pollingInterval: POPUP_RECHECK_MS,
  });
  useEffect(() => {
    if (!activeSosId) return;
    if (activeSosError?.status === 404) {
      removeNotification(NOTIFICATION_TYPES.SOS, activeSosId);
      return;
    }
    const row = activeSosRow?.request;
    if (!row || String(row.sos_id) !== activeSosId) return;
    if (row.status !== "pending" || row.claimed_by) {
      removeNotification(NOTIFICATION_TYPES.SOS, activeSosId);
      return;
    }
    // Keep the popup's level, bookings and balance current.
    setNotificationQueue((queue) =>
      queue.map((item) =>
        item.type === NOTIFICATION_TYPES.SOS && item.id === activeSosId
          ? {
              ...item,
              data: {
                ...item.data,
                escalation_level: Math.max(
                  Number(item.data?.escalation_level) || 0,
                  Number(row.escalation_level) || 0
                ),
                upcoming_bookings: row.upcoming_bookings || item.data?.upcoming_bookings,
                outstanding_balance: row.outstanding_balance ?? item.data?.outstanding_balance,
                after_hours: row.after_hours ?? item.data?.after_hours,
              },
            }
          : item
      )
    );
  }, [activeSosId, activeSosRow, activeSosError, removeNotification]);

  const activeSrId =
    activeNotification?.type === NOTIFICATION_TYPES.SERVICE_REQUEST ? activeNotification.id : null;
  const { data: activeSrRow, error: activeSrError } = useGetServiceRequestStatusQuery(
    activeSrId,
    { skip: !activeSrId, pollingInterval: POPUP_RECHECK_MS }
  );
  useEffect(() => {
    if (!activeSrId) return;
    if (activeSrError?.status === 404) {
      removeNotification(NOTIFICATION_TYPES.SERVICE_REQUEST, activeSrId);
      return;
    }
    const row = activeSrRow?.request;
    if (!row || String(row.service_request_id) !== activeSrId) return;
    if (row.status !== "pending" || row.job_id) {
      removeNotification(NOTIFICATION_TYPES.SERVICE_REQUEST, activeSrId);
    } else if (row.lead_id) {
      setNotificationQueue((queue) =>
        queue.map((item) =>
          item.type === NOTIFICATION_TYPES.SERVICE_REQUEST &&
          item.id === activeSrId &&
          !item.data?.lead_id
            ? { ...item, data: { ...item.data, lead_id: row.lead_id } }
            : item
        )
      );
    }
  }, [activeSrId, activeSrRow, activeSrError, removeNotification]);

  const activeHoldJobId =
    activeNotification?.type === NOTIFICATION_TYPES.HOLD_REQUEST ? activeNotification.id : null;
  const { data: activeHoldJob } = useGetJobByIdQuery(activeHoldJobId, {
    skip: !activeHoldJobId,
    pollingInterval: POPUP_RECHECK_MS,
  });
  useEffect(() => {
    const job = activeHoldJob?.job;
    if (!activeHoldJobId || !job || String(job._id) !== activeHoldJobId) return;
    if (job.hold_request?.status !== "pending") {
      removeNotification(NOTIFICATION_TYPES.HOLD_REQUEST, activeHoldJobId);
    }
  }, [activeHoldJobId, activeHoldJob, removeNotification]);

  const handleToggleSidebar = () => {
    setSidebarOpen((open) => !open);
  };

  const handleCloseSidebar = () => {
    if (isMobile) setSidebarOpen(false);
  };

  // ---------------------------------------------------------------------
  // SOS popup actions. Each is decided by the server first: a dispatcher who
  // loses a race is told, and only that SOS's popup goes.
  // ---------------------------------------------------------------------
  const refreshSosLists = () =>
    dispatch(apiSlice.util.invalidateTags(["SOS", "NavBadges", "Notifications"]));

  const handleSosRefused = (sosData, err) => {
    message.error(sosErrorMessage(err));
    if (SOS_GONE_CODES.has(err?.data?.code)) {
      removeNotification(NOTIFICATION_TYPES.SOS, sosData.sos_id);
    }
    refreshSosLists();
  };

  const handleCreateJob = async (sosData) => {
    const sosId = String(sosData.sos_id || "");
    try {
      await claimSOS(sosId).unwrap();
    } catch (err) {
      handleSosRefused(sosData, err);
      return false;
    }
    removeNotification(NOTIFICATION_TYPES.SOS, sosId);
    navigate("/jobs/new", { state: { sosData: sosFormData(sosData) } });
    return true;
  };

  const handleCloseNotAJob = async (sosData, reason) => {
    try {
      await closeSOS({ id: sosData.sos_id, reason }).unwrap();
    } catch (err) {
      handleSosRefused(sosData, err);
      return false;
    }
    removeNotification(NOTIFICATION_TYPES.SOS, sosData.sos_id);
    message.success("SOS closed. The customer has been told.");
    return true;
  };

  const handleSchedule = async (sosData, { service_type, scheduled_for }) => {
    try {
      await scheduleSOS({
        id: sosData.sos_id,
        service_type,
        scheduled_for,
        customer_vehicle_id: sosData.customer_vehicle_id || undefined,
      }).unwrap();
    } catch (err) {
      handleSosRefused(sosData, err);
      return false;
    }
    removeNotification(NOTIFICATION_TYPES.SOS, sosData.sos_id);
    message.success("Booked for later. The customer has been told.");
    return true;
  };

  const handleDismissSos = (sosData) => {
    const sosId = String(sosData?.sos_id || activeNotification?.id || "");
    dismissedSosRef.current.add(sosId);
    removeNotification(NOTIFICATION_TYPES.SOS, sosId);
  };

  // ---------------------------------------------------------------------
  // Booking popup: "Open lead" opens the booking's own lead. It never opens
  // a blank Add New Lead form (saving that failed: the lead already exists).
  // ---------------------------------------------------------------------
  const handleOpenServiceLead = async (requestData) => {
    const srId = String(
      requestData.service_request_id || requestData.id || requestData._id || ""
    );
    removeNotification(NOTIFICATION_TYPES.SERVICE_REQUEST, srId);
    dispatch(apiSlice.util.invalidateTags(["ServiceRequest", "Lead", "NavBadges"]));
    if (requestData.lead_id) {
      navigate(`/leads/${requestData.lead_id}`);
      return;
    }
    // The lead is made right after the booking: look it up.
    for (const waitMs of [0, 1500]) {
      if (waitMs) await new Promise((r) => setTimeout(r, waitMs));
      const res = await dispatch(
        serviceRequestApi.endpoints.getServiceRequestStatus.initiate(srId, {
          forceRefetch: true,
          subscribe: false,
        })
      );
      const leadId = res?.data?.request?.lead_id;
      if (leadId) {
        navigate(`/leads/${leadId}`);
        return;
      }
      if (res?.error && res.error.status !== "FETCH_ERROR") break;
    }
    message.info("This booking's lead is not ready yet. It is highlighted in Service Requests.");
    navigate(`/service-requests?highlight=${encodeURIComponent(srId)}`);
  };

  const handleDismissServiceRequest = (requestData) => {
    removeNotification(
      NOTIFICATION_TYPES.SERVICE_REQUEST,
      requestData?.service_request_id || requestData?.id || requestData?._id || activeNotification?.id
    );
  };

  const handleOpenBusinessLead = (leadData) => {
    const leadId = leadData?.lead_id;
    if (leadId) {
      navigate(`/leads/${leadId}/convert`);
    } else if (leadData?.job_id) {
      navigate(`/jobs/${leadData.job_id}`);
    } else {
      navigate("/leads");
    }
    removeNotification(activeNotification?.type, activeNotification?.id);
    dispatch(apiSlice.util.invalidateTags(["Lead", "Job", "NavBadges"]));
  };

  const handleDismissBusinessLead = () => {
    removeNotification(activeNotification?.type, activeNotification?.id);
    dispatch(apiSlice.util.invalidateTags(["Lead", "NavBadges"]));
  };

  const handleOpenBusinessJob = (jobData) => {
    if (jobData?.lead_id) {
      handleOpenBusinessLead(jobData);
      return;
    }
    if (jobData?.job_id) {
      navigate(`/jobs/${jobData.job_id}`);
    } else {
      navigate("/jobs");
    }
    removeNotification(activeNotification?.type, activeNotification?.id);
    dispatch(apiSlice.util.invalidateTags(["Job", "NavBadges"]));
  };

  const handleDismissBusinessJob = () => {
    removeNotification(activeNotification?.type, activeNotification?.id);
    dispatch(apiSlice.util.invalidateTags(["Job", "NavBadges"]));
  };

  const handleOpenTechnicianJob = (jobData) => {
    if (jobData?.job_id) {
      navigate(`/jobs/${jobData.job_id}`);
    } else {
      navigate("/jobs");
    }
    removeNotification(NOTIFICATION_TYPES.TECHNICIAN_JOB, activeNotification?.id);
    dispatch(apiSlice.util.invalidateTags(["Job", "NavBadges"]));
  };

  const handleDismissTechnicianJob = () => {
    removeNotification(NOTIFICATION_TYPES.TECHNICIAN_JOB, activeNotification?.id);
  };

  const handleOpenHoldRequest = (holdData) => {
    if (holdData?.job_id) {
      navigate(`/jobs/${holdData.job_id}`);
    } else {
      navigate("/jobs");
    }
    removeNotification(NOTIFICATION_TYPES.HOLD_REQUEST, activeNotification?.id);
    dispatch(apiSlice.util.invalidateTags(["Job", "NavBadges"]));
  };

  const handleDismissHoldRequest = () => {
    removeNotification(NOTIFICATION_TYPES.HOLD_REQUEST, activeNotification?.id);
  };

  const socketContextValue = useMemo(
    () => ({ socket, connected: socketConnected }),
    [socket, socketConnected]
  );

  const activeKey = activeNotification
    ? `${activeNotification.type}:${activeNotification.id}`
    : "none";

  return (
    <AdminSocketContext.Provider value={socketContextValue}>
    <div className="admin-layout">
      <AdminSidebar isOpen={sidebarOpen} onNavigate={handleCloseSidebar} />
      {isMobile && sidebarOpen && (
        <button
          type="button"
          className="admin-sidebar-backdrop"
          aria-label="Close sidebar"
          onClick={handleCloseSidebar}
        />
      )}
      <div
        className={`admin-layout-content${sidebarOpen ? "" : " content-sidebar-collapsed"}`}
      >
        <AdminTopBar
          onToggleSidebar={handleToggleSidebar}
          isSidebarOpen={sidebarOpen}
        />
        <div className="admin-layout-main">
          {isOps && <AnnouncementBar />}
          <Outlet />
        </div>
      </div>

      {isOps && soundLocked && <SoundUnlockPrompt />}
      {isOps && <CallerCard />}

      {activeNotification?.type === NOTIFICATION_TYPES.SOS && (
        <SOSNotification
          key={activeKey}
          sosData={activeNotification.data}
          queueCount={queueCount}
          onCreateJob={handleCreateJob}
          onSchedule={handleSchedule}
          onCloseNotAJob={handleCloseNotAJob}
          onDismiss={() => handleDismissSos(activeNotification.data)}
        />
      )}

      {activeNotification?.type === NOTIFICATION_TYPES.SERVICE_REQUEST && (
        <ServiceRequestNotification
          key={activeKey}
          requestData={activeNotification.data}
          queueCount={queueCount}
          onCreateJob={handleOpenServiceLead}
          onDismiss={() => handleDismissServiceRequest(activeNotification.data)}
        />
      )}

      {activeNotification?.type === NOTIFICATION_TYPES.BUSINESS_LEAD && (
        <BusinessJobNotification
          key={activeKey}
          jobData={activeNotification.data}
          queueCount={queueCount}
          onOpenJob={handleOpenBusinessLead}
          onDismiss={handleDismissBusinessLead}
        />
      )}

      {activeNotification?.type === NOTIFICATION_TYPES.BUSINESS_JOB && (
        <BusinessJobNotification
          key={activeKey}
          jobData={activeNotification.data}
          queueCount={queueCount}
          onOpenJob={handleOpenBusinessJob}
          onDismiss={handleDismissBusinessJob}
        />
      )}

      {activeNotification?.type === NOTIFICATION_TYPES.TECHNICIAN_JOB && (
        <TechnicianJobNotification
          key={activeKey}
          jobData={activeNotification.data}
          queueCount={queueCount}
          onOpenJob={handleOpenTechnicianJob}
          onDismiss={handleDismissTechnicianJob}
        />
      )}

      {activeNotification?.type === NOTIFICATION_TYPES.HOLD_REQUEST && (
        <HoldRequestNotification
          key={activeKey}
          holdData={activeNotification.data}
          job={
            activeHoldJob?.job && String(activeHoldJob.job._id) === activeHoldJobId
              ? activeHoldJob.job
              : null
          }
          queueCount={queueCount}
          onOpenJob={() => handleOpenHoldRequest(activeNotification.data)}
          onDismiss={handleDismissHoldRequest}
        />
      )}
    </div>
    </AdminSocketContext.Provider>
  );
}

export default AdminLayout;
