const http = require("http");
const { Server } = require("socket.io");
const mongoose = require("../../clicks-shared/mongoose");
const { getCorsOrigins } = require("./utils/requireEnv");
const { createTechApp } = require("./createApp");

try {
  require("../../clicks-shared/utils/assertProductionConfig").assertProductionConfig({ service: "tech" });
} catch (err) {
  console.error(err.message);
  process.exit(1);
}

const { app } = createTechApp({ stubNotify: false, checkRedis: true });
const server = http.createServer(app);

const { buildSocketServerOptions } = require("./utils/socketServerOptions");

const corsOrigins = getCorsOrigins();
// Defaults equal the previous Socket.IO defaults (see socketServerOptions.js).
const io = new Server(
  server,
  buildSocketServerOptions({
    corsOrigins,
    getClientsCount: () => io.engine.clientsCount,
  })
);

const { initializeSOSSocket } = require("./services/sosSocketService");
const { attachSocketAdapter } = require("./utils/socketAdapter");

let outboxWorkerHandle;
let sosEscalationHandle;
let sosEscalationNotifier;
let paymentReconcilerHandle;
let serviceBookingHandle;
let sosSocketHandlers;

// Matches the admin API: without this a stray rejection (a Redis blip inside
// the adapter's publish, say) hits Node's default throw mode and takes the
// whole realtime layer down — every technician's location feed with it.
process.on("unhandledRejection", (reason) => {
  const err = reason instanceof Error ? reason : new Error(String(reason));
  console.error("Unhandled promise rejection:", err.stack || err.message);
  try {
    const { captureException } = require("../../clicks-shared/middleware/sentry");
    captureException(err, { source: "unhandledRejection" });
  } catch (reportErr) {
    console.error("Failed to report unhandled rejection:", reportErr.message);
  }
});

async function shutdown(signal) {
  console.log(`Received ${signal}, shutting down gracefully...`);
  const hardExit = setTimeout(() => {
    console.error("Graceful shutdown timed out after 10s");
    process.exit(1);
  }, 10000);
  hardExit.unref?.();

  try {
    const { stopOutboxWorker } = require("../../clicks-shared/services/outboxWorker");
    await stopOutboxWorker(outboxWorkerHandle);
    const {
      stopSosEscalationSweeper,
    } = require("../../clicks-shared/services/sosEscalation");
    await stopSosEscalationSweeper(sosEscalationHandle);
    const { stopPaymentReconciler } = require("../../clicks-shared/services/paymentReconciler");
    await stopPaymentReconciler(paymentReconcilerHandle);
    const {
      stopServiceBookingSweeper,
    } = require("../../clicks-shared/services/serviceBookingSweeper");
    await stopServiceBookingSweeper(serviceBookingHandle);

    // Socket.IO first. server.close() waits for open connections to drain and
    // a WebSocket never drains on its own, so awaiting it first meant every
    // restart sat until the 10s hard-exit and killed clients mid-flight
    // instead of disconnecting them cleanly.
    //
    // Presence sweeps stop (and hand their leases over) BEFORE the sockets go:
    // a replica that is dropping every socket must not then decide who is
    // Offline. The disconnects below start the normal grace for each
    // technician while they reconnect to the next replica.
    try {
      await sosSocketHandlers?.stopPresence?.();
    } catch (err) {
      console.error("Stopping presence sweeps failed:", err.message);
    }
    io.disconnectSockets(true);
    await new Promise((resolve) => io.close(() => resolve()));

    await new Promise((resolve) => {
      // io.close() already closes the http server it was attached to; this is
      // just a belt-and-braces call, so an "already closed" error is expected.
      server.close(() => resolve());
    });

    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }

    const { closeRedis } = require("../../clicks-shared/utils/redisClient");
    await closeRedis();

    clearTimeout(hardExit);
    process.exit(0);
  } catch (err) {
    console.error("Shutdown error:", err);
    process.exit(1);
  }
}

process.once("SIGTERM", () => shutdown("SIGTERM"));
process.once("SIGINT", () => shutdown("SIGINT"));

async function bootstrap() {
  await attachSocketAdapter(io);

  const sosHandlers = initializeSOSSocket(io);
  sosSocketHandlers = sosHandlers;
  app.set("io", io); // /api/customers/internal/disconnect (admin block)

  app.set("notifyAssignedTechnician", sosHandlers.notifyAssignedTechnician);
  // A paid inspection fee confirms a held job: this is how its technician is told.
  require("../../clicks-shared/services/inspectionFee").setAssignmentNotifier(
    sosHandlers.notifyAssignedTechnician
  );
  app.set("notifyJobReassigned", sosHandlers.notifyJobReassigned);
  app.set("notifyCustomerTechnicianAssigned", sosHandlers.notifyCustomerTechnicianAssigned);
  app.set("notifyCustomerTechnicianAccepted", sosHandlers.notifyCustomerTechnicianAccepted);
  app.set("notifyCustomerJobEvent", sosHandlers.notifyCustomerJobEvent);
  app.set("notifyAdminTechnicianPresence", sosHandlers.notifyAdminTechnicianPresence);
  app.set("notifyAdminTechnicianLocation", sosHandlers.notifyAdminTechnicianLocation);
  app.set("notifySosClaimed", sosHandlers.notifySosClaimed);
  app.set("notifySosOutcome", sosHandlers.notifySosOutcome);
  app.set("cancelSosByCustomer", sosHandlers.cancelSosByCustomer);
  app.set("createSosOverHttp", sosHandlers.createSosOverHttp);
  app.set("notifyTechnicianJobEvent", sosHandlers.notifyTechnicianJobEvent);
  app.set("notifyAdminBusinessJob", sosHandlers.notifyAdminBusinessJob);
  app.set("notifyAdminBusinessLead", sosHandlers.notifyAdminBusinessLead);
  app.set("notifyAdminTechnicianJob", sosHandlers.notifyAdminTechnicianJob);
  app.set("notifyAdminJobStatus", sosHandlers.notifyAdminJobStatus);
  app.set("notifyAdminHoldRequest", sosHandlers.notifyAdminHoldRequest);
  app.set("notifyAdminServiceRequest", sosHandlers.notifyAdminServiceRequest);
  app.set(
    "notifyAdminServiceRequestCancelled",
    sosHandlers.notifyAdminServiceRequestCancelled
  );
  app.set("notifyJobRedispatch", sosHandlers.notifyJobRedispatch);
  app.set("sosEscalationNotifier", sosHandlers.sosEscalationNotifier);
  app.set("socketStats", sosHandlers.socketStats); // GET /api/health/sockets
  sosEscalationNotifier = sosHandlers.sosEscalationNotifier;

  io.on("connection", (socket) => {
    console.warn(
      `Deprecated root socket connected (${socket.id}) — use /technician, /customer, or /admin`
    );
  });

  const PORT = process.env.PORT || 5001;
  const MONGO_URI = process.env.MONGODB_URI;

  await mongoose.connect(MONGO_URI);

  // Markets: make the Qatar row on first boot, then leave it alone. This
  // server owns the launch switches, so it records what they are.
  {
    const registry = require("../../clicks-shared/services/countryRegistry");
    const { getLaunchFlags } = require("./utils/featureFlags");
    registry
      .seedQatarCountry({ flags: registry.countryFlagsFromLaunchFlags(getLaunchFlags()) })
      .catch((err) => {
        console.error("country seed failed:", err.message);
      });
  }

  const { shrinkTechnicianDocuments } = require("../../clicks-shared/utils/adminLookups");
  shrinkTechnicianDocuments().catch((err) => {
    console.error("tech shrink failed:", err.message);
  });

  const {
    startOutboxWorker,
    OUTBOX_TYPES,
  } = require("../../clicks-shared/services/outboxWorker");
  // Insurance portal alerts by text: this server holds the SMS provider.
  require("../../clicks-shared/services/insurerAlerts").useSmsSender(require("./services/smsService").sendSMS);
  outboxWorkerHandle = startOutboxWorker(30000, {
    types: [
      OUTBOX_TYPES.PARTNER_ACCRUAL,
      OUTBOX_TYPES.TECHNICIAN_CREDIT,
      OUTBOX_TYPES.INSURER_ALERT_SMS,
      // The driver's tracking-link texts (services/insurerTrackLinks.js).
      OUTBOX_TYPES.INSURER_TRACK_SMS,
    ],
  });
  // Daily, unref'd, idempotent — no stop needed on shutdown.
  require("../../clicks-shared/services/anonymiseDeletedCustomers").startCustomerAnonymiser();

  // SOS escalation ladder (re-push / on-call SMS / customer call card / claim
  // release). Lease-protected, so a second replica or an overlapping deploy
  // cannot double-send. Tests drive runEscalationSweep directly.
  if (process.env.NODE_ENV !== "test" && process.env.SOS_ESCALATION_DISABLED !== "true") {
    const {
      startSosEscalationSweeper,
    } = require("../../clicks-shared/services/sosEscalation");
    sosEscalationHandle = startSosEscalationSweeper({
      notifier: sosEscalationNotifier,
    });
  }

  // Card payments whose webhook never arrived: every 5 min, one instance (lease).
  if (process.env.NODE_ENV !== "test" && process.env.PAYMENT_RECONCILE_DISABLED !== "true") {
    const { startPaymentReconciler } = require("../../clicks-shared/services/paymentReconciler");
    paymentReconcilerHandle = startPaymentReconciler({
      intervalMs: Number(process.env.PAYMENT_RECONCILE_INTERVAL_MS) || 5 * 60 * 1000,
      notify: (...args) => {
        const fn = app.get("notifyCustomerJobEvent");
        return typeof fn === "function" ? fn(...args) : undefined;
      },
    });
  }

  // Held SOS jobs whose inspection fee was not paid in time: every minute.
  if (process.env.NODE_ENV !== "test") {
    require("../../clicks-shared/services/inspectionFee").startInspectionFeeSweeper();
  }

  // Service bookings: remind the customer before a scheduled time, and alert
  // staff again when a booking has waited too long. Every minute, one
  // instance (lease). Timings come from App Settings; 0 switches one off.
  if (process.env.NODE_ENV !== "test" && process.env.BOOKING_SWEEP_DISABLED !== "true") {
    const {
      startServiceBookingSweeper,
    } = require("../../clicks-shared/services/serviceBookingSweeper");
    serviceBookingHandle = startServiceBookingSweeper({
      alertAdmins: async (sr, waitingMinutes) => {
        const notify = app.get("notifyAdminServiceRequest");
        if (typeof notify !== "function") return;
        const {
          mapServiceRequest,
          populateForResponse,
        } = require("./controllers/serviceRequestController");
        const populated = await populateForResponse(sr._id);
        if (!populated) return;
        notify({
          ...mapServiceRequest(populated),
          unanswered: true,
          waiting_minutes: waitingMinutes,
        });
      },
    });
  }

  server.listen(PORT, () => {
    console.log(`Clicks Customer/Technician API running on port ${PORT}`);
  });
}

bootstrap().catch((err) => {
  console.error("Bootstrap failed:", err);
  process.exit(1);
});
