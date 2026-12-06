/**
 * An in-process Socket.IO cluster for tests: two (or more) `io` servers in
 * one jest process that share rooms, broadcasts, fetchSockets and
 * serverSideEmit exactly as replicas behind the Redis adapter do, without a
 * Redis. Built on socket.io-adapter's ClusterAdapterWithHeartbeat (the same
 * base class the official cluster adapters use).
 *
 *   const bus = createClusterBus();
 *   await createTechAppWithSocket({ socketAdapter: bus.Adapter });  // x2
 *
 * Fault switches:
 *   bus.dropResponses = true   requests reach the other servers, answers never
 *                              come back (a slow/broken Redis: fetchSockets
 *                              times out -> presence "unknown")
 *   bus.dropTypes.add(MessageType.SERVER_SIDE_EMIT)   lose one message kind
 */
const path = require("path");

const techApiDir = path.join(__dirname, "../../clicks-customer-tech-api");
const socketIoDir = path.dirname(require.resolve("socket.io", { paths: [techApiDir] }));
const { ClusterAdapterWithHeartbeat, MessageType } = require(
  require.resolve("socket.io-adapter", { paths: [socketIoDir] })
);

function createClusterBus({ heartbeatInterval = 200, heartbeatTimeout = 2000 } = {}) {
  const adapters = new Set();
  const bus = {
    adapters,
    dropResponses: false,
    dropTypes: new Set(),
    MessageType,
    heal() {
      bus.dropResponses = false;
      bus.dropTypes.clear();
    },
  };

  class BusAdapter extends ClusterAdapterWithHeartbeat {
    constructor(nsp) {
      super(nsp, { heartbeatInterval, heartbeatTimeout });
      adapters.add(this);
    }

    doPublish(message) {
      setImmediate(() => {
        if (bus.dropTypes.has(message.type)) return;
        for (const other of adapters) {
          if (other !== this && other.nsp.name === message.nsp) other.onMessage(message);
        }
      });
      return Promise.resolve("");
    }

    doPublishResponse(requesterUid, response) {
      setImmediate(() => {
        if (bus.dropResponses) return;
        for (const other of adapters) {
          if (other.uid === requesterUid && other.nsp.name === response.nsp) {
            other.onResponse(response);
          }
        }
      });
      return Promise.resolve();
    }

    close() {
      adapters.delete(this);
      return super.close();
    }
  }

  bus.Adapter = BusAdapter;
  return bus;
}

module.exports = { createClusterBus, MessageType };
