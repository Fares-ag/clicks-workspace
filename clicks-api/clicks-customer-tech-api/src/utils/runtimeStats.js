/**
 * Process-level numbers for /api/health/sockets and the socket_stats log line:
 * event-loop delay (the first thing that degrades when one Node process is
 * doing too much socket work), memory and uptime.
 */
const { monitorEventLoopDelay } = require("perf_hooks");

let histogram = null;

function ensureHistogram() {
  if (!histogram) {
    histogram = monitorEventLoopDelay({ resolution: 20 });
    histogram.enable();
  }
  return histogram;
}

const nsToMs = (ns) => Math.round((Number(ns) / 1e6) * 10) / 10;

/**
 * @param {{ reset?: boolean }} [opts] reset the delay histogram after reading
 *   (the periodic log does, so each line covers its own window)
 */
function runtimeStats({ reset = false } = {}) {
  const h = ensureHistogram();
  const mem = process.memoryUsage();
  const stats = {
    eventLoopDelayMs: {
      p50: nsToMs(h.percentile(50)),
      p99: nsToMs(h.percentile(99)),
      max: nsToMs(h.max),
    },
    memoryMb: {
      rss: Math.round(mem.rss / 1048576),
      heapUsed: Math.round(mem.heapUsed / 1048576),
    },
    uptimeSec: Math.round(process.uptime()),
  };
  if (reset) h.reset();
  return stats;
}

module.exports = { runtimeStats, ensureEventLoopMonitor: ensureHistogram };
