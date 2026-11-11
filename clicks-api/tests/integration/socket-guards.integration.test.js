/**
 * P1-h: socket server guards. Defaults must equal what production ran with
 * (Socket.IO 4.8 defaults, no cap, event guard log-only).
 */
const http = require("http");
const path = require("path");
// socket.io is a dependency of the tech API package, not of the test root.
const { Server } = require(
  require.resolve("socket.io", { paths: [path.join(__dirname, "../../clicks-customer-tech-api")] })
);
const { io: ioClient } = require("socket.io-client");
const { buildSocketServerOptions } = require("../../clicks-customer-tech-api/src/utils/socketServerOptions");
const { attachSocketEventGuard } = require("../../clicks-customer-tech-api/src/utils/socketEventGuard");
const { listenServer, closeServer } = require("../helpers/socket");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const servers = [];
const clients = [];

afterAll(async () => {
  for (const c of clients) c.disconnect();
  for (const { io, server } of servers) {
    io.close();
    await closeServer(server);
  }
});

async function startIo(options) {
  const server = http.createServer();
  const io = new Server(server, options);
  servers.push({ io, server });
  const { baseUrl } = await listenServer(server);
  return { io, baseUrl };
}

function connect(baseUrl, namespace = "/") {
  return new Promise((resolve, reject) => {
    const socket = ioClient(`${baseUrl}${namespace}`, {
      transports: ["websocket"],
      forceNew: true,
      reconnection: false,
    });
    clients.push(socket);
    socket.once("connect", () => resolve(socket));
    socket.once("connect_error", (err) => reject(err));
  });
}

describe("buildSocketServerOptions", () => {
  test("defaults are the previous Socket.IO defaults, with no connection cap", () => {
    const opts = buildSocketServerOptions({ corsOrigins: [], env: {} });
    expect(opts).toMatchObject({
      cors: { origin: "*" },
      pingInterval: 25000,
      pingTimeout: 20000,
      maxHttpBufferSize: 1000000,
    });
    expect(opts.allowRequest).toBeUndefined();
  });

  test("SOCKET_MAX_CONNECTIONS refuses new handshakes only; existing sockets stay", async () => {
    let ioRef;
    const options = buildSocketServerOptions({
      corsOrigins: [],
      env: { SOCKET_MAX_CONNECTIONS: "1" },
      getClientsCount: () => ioRef.engine.clientsCount,
    });
    const { io, baseUrl } = await startIo(options);
    ioRef = io;

    const first = await connect(baseUrl);
    await expect(connect(baseUrl)).rejects.toBeTruthy();
    expect(first.connected).toBe(true);

    first.disconnect();
    await sleep(100);
    const again = await connect(baseUrl);
    expect(again.connected).toBe(true);
  });
});

describe("attachSocketEventGuard", () => {
  async function guardedNamespace(mode) {
    const { io, baseUrl } = await startIo(buildSocketServerOptions({ env: {} }));
    const ns = io.of("/g");
    attachSocketEventGuard(ns, { mode, limits: { burst: 2 } });
    let received = 0;
    ns.on("connection", (socket) => {
      socket.on("burst", () => {
        received += 1;
      });
    });
    const client = await connect(baseUrl, "/g");
    return { client, received: () => received };
  }

  test("log mode (default) never drops an event over the limit", async () => {
    const { client, received } = await guardedNamespace("log");
    for (let i = 0; i < 5; i += 1) client.emit("burst");
    await sleep(200);
    expect(received()).toBe(5);
  });

  test("enforce mode drops events over the per-socket limit", async () => {
    const { client, received } = await guardedNamespace("enforce");
    for (let i = 0; i < 5; i += 1) client.emit("burst");
    await sleep(200);
    expect(received()).toBe(2);
  });
});
