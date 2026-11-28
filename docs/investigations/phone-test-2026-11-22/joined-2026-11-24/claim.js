// A dispatcher answers the newest pending SOS over the admin socket (local test stack only).
//   node claim.js <customerId> [delaySeconds]
const A = "C:/Users/TS/Downloads/clicks-workspace/.claude/worktrees/packages-swipe/clicks-api";
require(A + "/tests/setupEnv.js");
const { adminToken } = require(A + "/tests/helpers/tokens");
const { io } = require(A + "/node_modules/socket.io-client");
const [customerId, delay = "0"] = process.argv.slice(2);

(async () => {
  await new Promise((r) => setTimeout(r, Number(delay) * 1000));
  const state = await (await fetch("http://127.0.0.1:5094/state")).json();
  const sos = state.sos.find((s) => s.status === "pending");
  if (!sos) { console.log("no pending SOS", JSON.stringify(state.sos)); process.exit(1); }
  const socket = io("http://127.0.0.1:5098/admin", { transports: ["websocket"], auth: { token: adminToken("Job Dispatcher", "507f1f77bcf86cd799439021") }, forceNew: true, reconnection: false });
  socket.on("connect_error", (e) => { console.log("connect_error", e.message); process.exit(1); });
  socket.on("connect", () => {
    socket.emit("register");
    setTimeout(() => {
      socket.emit("sosAccepted", { sos_id: sos.id, customer_id: customerId });
      console.log("answered", sos.id);
      setTimeout(() => { socket.disconnect(); process.exit(0); }, 1500);
    }, 500);
  });
})();
