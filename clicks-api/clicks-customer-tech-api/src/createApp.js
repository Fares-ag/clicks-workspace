/**
 * Express app factory — importable by integration tests without Socket.IO or listen().
 * Runtime entry point remains src/index.js (Socket.IO bootstrap + Mongo + listen).
 */
const dotenv = require("dotenv");
dotenv.config();

const { initSentry, sentryRequestMiddleware, sentryErrorMiddleware } = require("../../clicks-shared/middleware/sentry");
initSentry();

const express = require("express");
const compression = require("compression");
const cors = require("cors");
const morgan = require("morgan");
const mongoose = require("../../clicks-shared/mongoose");
const { requireEnv, getCorsOrigins } = require("./utils/requireEnv");

requireEnv();

const noopAsync = async () => {};

async function registerTechHealthRoutes(app, { checkRedis = false } = {}) {
  app.get("/api/health/live", (_req, res) => {
    res.json({ status: "ok" });
  });

  app.get("/api/health", async (_req, res) => {
    if (mongoose.connection.readyState !== 1) {
      return res.status(503).json({ status: "degraded", db: "down" });
    }

    if (checkRedis && process.env.REDIS_URL && String(process.env.REDIS_URL).trim()) {
      try {
        const { getSocketAdapterType, pingRedis } = require("./utils/socketAdapter");
        await pingRedis(1000);
        return res.json({ status: "ok", db: "up", socketAdapter: getSocketAdapterType() });
      } catch {
        return res.status(503).json({ status: "degraded", redis: "down" });
      }
    }

    res.json({ status: "ok", db: "up" });
  });

  // Socket-layer counters for ops (socket counts, presence, map sizes,
  // event-loop delay). Internal secret only; /api/health above stays the
  // unauthenticated Railway healthcheck and is unchanged.
  const { authenticateInternal } = require("./middleware/internalAuth");
  app.get("/api/health/sockets", authenticateInternal, (req, res) => {
    const socketStats = req.app.get("socketStats");
    if (typeof socketStats !== "function") {
      return res.status(503).json({ status: "unavailable", reason: "sockets not attached" });
    }
    res.set("Cache-Control", "no-store");
    res.json({ status: "ok", ...socketStats() });
  });
}

function attachStubNotifyHandlers(app) {
  app.set("notifyAssignedTechnician", noopAsync);
  app.set("notifyJobReassigned", noopAsync);
  app.set("notifyCustomerTechnicianAssigned", noopAsync);
  app.set("notifyCustomerTechnicianAccepted", noopAsync);
  app.set("notifyCustomerJobEvent", noopAsync);
  app.set("notifyAdminTechnicianPresence", noopAsync);
  app.set("notifyAdminTechnicianLocation", noopAsync);
  app.set("notifySosClaimed", noopAsync);
  app.set("notifySosOutcome", noopAsync);
  app.set("notifyTechnicianJobEvent", noopAsync);
  app.set("notifyAdminBusinessJob", noopAsync);
  app.set("notifyAdminBusinessLead", noopAsync);
  app.set("notifyAdminTechnicianJob", noopAsync);
  app.set("notifyAdminJobStatus", noopAsync);
  app.set("notifyAdminHoldRequest", noopAsync);
  app.set("notifyAdminServiceRequest", noopAsync);
  app.set("notifyAdminServiceRequestCancelled", noopAsync);
  app.set("notifyJobRedispatch", noopAsync);
}

/**
 * @param {{ stubNotify?: boolean }} [opts]
 *   stubNotify defaults true — tests never need live Socket.IO handlers.
 */
function createTechApp(opts = {}) {
  const stubNotify = opts.stubNotify !== false;

  const corsOrigins = getCorsOrigins();
  if (!corsOrigins.length) {
    console.warn(
      "CORS_ORIGINS is empty — allowing all origins (local/dev only). Set CORS_ORIGINS in production."
    );
  }

  const app = express();

  // A package a technician sold was paid by link (webhook or poll): tell the
  // technician from here (socket event and push).
  require("../../clicks-shared/services/packageSales").setSaleNotifier((payload) =>
    require("./controllers/packageSaleController").deliverToTechnician(app, payload)
  );

  app.use(
    cors({
      origin: corsOrigins.length ? corsOrigins : true,
    })
  );
  app.use(compression());
  app.use(express.json());

  const { sanitizeRequest } = require("../../clicks-shared/middleware/sanitize");
  app.use(sanitizeRequest({ reject: String(process.env.SANITIZE_REJECT || "") === "true" }));

  app.set("trust proxy", 1);
  const { requestContext, errorHandler } = require("../../clicks-shared/middleware/observability");
  process.env.SERVICE_NAME = process.env.SERVICE_NAME || "clicks-customer-tech-api";
  app.use(requestContext);
  app.use(sentryRequestMiddleware());
  // Every request starts in the default market; a customer's pin or a
  // technician's sign-in narrows it.
  app.use(require("../../clicks-shared/middleware/country").attachDefaultCountry);
  if (process.env.NODE_ENV === "development") {
    app.use(morgan("dev"));
  }

  const customerRoutes = require("./routes/customerRoutes");
  const technicianRoutes = require("./routes/technicianRoutes");
  const vehicleRoutes = require("./routes/vehicleRoutes");
  const sosRoutes = require("./routes/sosRoutes");
  const jobRoutes = require("./routes/jobRoutes");
  const supportRoutes = require("./routes/supportRoutes");
  const contactUsRoutes = require("./routes/contactUsRoutes");
  const contentRoutes = require("./routes/contentRoutes");

  registerTechHealthRoutes(app, { checkRedis: opts.checkRedis === true });

  app.use("/api/config", require("./routes/configRoutes"));
  app.use(require("./utils/appVersion").appVersionGate);
  app.use("/api/customers", customerRoutes);
  app.use("/api/technicians", technicianRoutes);
  app.use("/api/vehicles", vehicleRoutes);
  app.use("/api/sos", sosRoutes);
  app.use("/api/live-activities", require("./routes/liveActivityRoutes"));
  app.use("/api/watch", require("./routes/watchRoutes"));
  app.use("/api/service-requests", require("./routes/serviceRequestRoutes"));
  app.use("/api/free-inspection", require("./routes/freeInspectionRoutes"));
  app.use("/api/jobs", jobRoutes);
  app.use("/api/support", supportRoutes);
  app.use("/api/contact-us", contactUsRoutes);
  app.use("/api/content", contentRoutes);
  app.use("/api/analytics", require("./routes/analyticsRoutes"));
  app.use("/api/receipts", require("./routes/receiptRoutes"));
  app.use("/api/membership", require("./routes/membershipRoutes"));
  app.use("/api/payment-cards", require("./routes/paymentCardRoutes"));
  // /api/repairs removed: unauthenticated-by-job CRUD on billable line items.
  // Repairs are managed through POST /api/jobs/:id/repairs, which enforces assertJobAccess.
  app.use("/api/notifications", require("./routes/notificationRoutes"));
  app.use("/api/maps", require("./routes/mapsRoutes"));
  // Sanad Parts sign-in codes, asked for by the admin API (internal secret only).
  app.use("/api/internal", require("./routes/shopTextRoutes"));
  app.post(
    "/api/webhooks/skipcash",
    require("./controllers/skipcashController").handleWebhook
  );

  app.get("/api/launch-flags", async (req, res) => {
    const { getLaunchFlags } = require("./utils/featureFlags");
    const launch = getLaunchFlags();
    // Packages and card payment are per market. An app that says which
    // market it is in (?country=) is answered with that market's switches;
    // with none, or one that is not open, the answer is the server's own,
    // exactly as before markets.
    try {
      const registry = require("../../clicks-shared/services/countryRegistry");
      const code = registry.normalizeCode(req.query.country);
      if (code && code !== registry.DEFAULT_COUNTRY_CODE) {
        const market = (await registry.listActiveCountries()).find((c) => c.code === code);
        if (market) {
          const flags = registry.marketFlags(market, launch);
          return res.json({
            ...launch,
            publicSos: flags.publicSos,
            publicSignup: flags.publicSignup,
            customerMembership: flags.customerMembership,
            skipcash: flags.jobCardPay,
            membershipCard: flags.membershipCard,
            membershipAutoRenew: flags.membershipAutoRenew,
            savedCards: flags.savedCards,
          });
        }
      }
    } catch (_) {
      // Fall through to the server's own switches.
    }
    res.json(launch);
  });

  app.use(sentryErrorMiddleware());
  app.use(errorHandler);

  if (stubNotify) {
    attachStubNotifyHandlers(app);
  }

  return { app };
}

function wireSosNotifyHandlers(app, sosHandlers) {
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
  app.set("socketStats", sosHandlers.socketStats);
}

/**
 * Full HTTP + Socket.IO stack for integration tests (mirrors src/index.js wiring).
 * @returns {Promise<{ app, server, io }>}
 */
async function createTechAppWithSocket(opts = {}) {
  // socketAdapter (tests only): a Socket.IO adapter constructor to use instead
  // of attachSocketAdapter, e.g. an in-process cluster bus for two servers.
  const { socketAdapter, ...appOpts } = opts;
  const { app } = createTechApp({ stubNotify: false, checkRedis: false, ...appOpts });
  const http = require("http");
  const { Server } = require("socket.io");
  const { getCorsOrigins } = require("./utils/requireEnv");
  const server = http.createServer(app);
  const corsOrigins = getCorsOrigins();
  const { buildSocketServerOptions } = require("./utils/socketServerOptions");
  const io = new Server(
    server,
    buildSocketServerOptions({ corsOrigins, getClientsCount: () => io.engine.clientsCount })
  );

  if (socketAdapter) {
    io.adapter(socketAdapter);
  } else {
    const { attachSocketAdapter } = require("./utils/socketAdapter");
    await attachSocketAdapter(io);
  }

  const { initializeSOSSocket } = require("./services/sosSocketService");
  const sosHandlers = initializeSOSSocket(io);
  wireSosNotifyHandlers(app, sosHandlers);
  app.set("io", io);

  return { app, server, io, sosHandlers };
}

module.exports = {
  createTechApp,
  createTechAppWithSocket,
  attachStubNotifyHandlers,
  registerTechHealthRoutes,
  wireSosNotifyHandlers,
};
