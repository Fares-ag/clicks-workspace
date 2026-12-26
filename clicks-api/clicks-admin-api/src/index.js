// Clicks API Entry Point

const mongoose = require("../../clicks-shared/mongoose");
const { createAdminApp } = require("./createApp");

try {
  require("../../clicks-shared/utils/assertProductionConfig").assertProductionConfig({ service: "admin" });
} catch (err) {
  console.error(err.message);
  process.exit(1);
}

const app = createAdminApp();

const PORT = process.env.PORT || 5000;
const MONGO_URI = process.env.MONGODB_URI;

let outboxWorkerHandle;
let statsRefresherHandle;
let repzoSyncHandle;
let insurerAlertsHandle;
let insurerReportHandle;
let server;

// Express 4 does not forward async handler rejections to the error middleware,
// so a stray unhandled rejection would otherwise hit Node's default `throw`
// mode and kill the container. Report it instead of taking the API down.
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
    const { stopStatsRefresher } = require("./services/statsRefresher");
    stopStatsRefresher(statsRefresherHandle);
    require("../../clicks-shared/services/repzoSync").stopRepzoSync(repzoSyncHandle);
    require("../../clicks-shared/services/insurerAlerts").stopInsurerAlertTimers(insurerAlertsHandle);
    require("../../clicks-shared/services/insurerMonthlyReport").stopMonthlyReportTimer(insurerReportHandle);

    if (server) {
      await new Promise((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    }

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

mongoose
  .connect(MONGO_URI)
  .then(() => {
    const {
      startOutboxWorker,
      OUTBOX_TYPES,
    } = require("../../clicks-shared/services/outboxWorker");
    outboxWorkerHandle = startOutboxWorker(30000, {
      // Cross-API notifies (scenario 68): retried here until the tech API
      // accepts them or they are marked failed (Sentry alert).
      types: [
        OUTBOX_TYPES.ADMIN_BUSINESS_JOB_NOTIFY,
        OUTBOX_TYPES.TECH_API_NOTIFY,
        OUTBOX_TYPES.CUSTOMER_NOTIFY,
        // Insurance portal alerts by email (the tech API sends the texts).
        OUTBOX_TYPES.INSURER_ALERT_EMAIL,
        // The insurers' monthly report by email (services/insurerMonthlyReport.js).
        OUTBOX_TYPES.INSURER_REPORT_EMAIL,
      ],
    });
    // Insurance portal alerts: running-late scan every minute and the 08:00
    // (Qatar) cover/contract reminders. Off in tests; safe on two servers.
    insurerAlertsHandle = require("../../clicks-shared/services/insurerAlerts").startInsurerAlertTimers();
    // Insurers' monthly report: on the 1st from 09:00 (Qatar), once per month and account.
    insurerReportHandle = require("../../clicks-shared/services/insurerMonthlyReport").startMonthlyReportTimer();
    // Markets: make the Qatar row on first boot, then leave it alone.
    require("../../clicks-shared/services/countryRegistry")
      .seedQatarCountry()
      .catch((err) => {
        console.error("country seed failed:", err.message);
      });
    const { startStatsRefresher } = require("./services/statsRefresher");
    statsRefresherHandle = startStatsRefresher();
    // Head office's daily summary by email; does nothing until it is switched on.
    require("./services/digestScheduler").startDigestScheduler();
    // QTree HQ (head office phone app): urgent alerts, warnings and the
    // morning summary by push; does nothing until a phone is registered.
    require("./services/hqAlertWatcher").startHqAlertWatcher();
    // Sanad Finance (finance phone app): new money requests, Fawran package
    // sales and refunds by push; does nothing until a phone is registered.
    require("./services/financeAlertWatcher").startFinanceAlertWatcher();
    // Sales to Repzo's books; does nothing unless REPZO_SYNC=on with its key and start day.
    repzoSyncHandle = require("../../clicks-shared/services/repzoSync").startRepzoSync();
    const { warmAdminLookups } = require("../../clicks-shared/utils/adminLookups");
    warmAdminLookups().catch((err) => {
      console.error("admin lookup warm failed:", err.message);
    });
    server = app.listen(PORT, () => {
      console.log(`Clicks API running on port ${PORT}`);
    });
  })
  .catch((err) => {
    console.error("MongoDB connection error:", err);
    process.exit(1);
  });
