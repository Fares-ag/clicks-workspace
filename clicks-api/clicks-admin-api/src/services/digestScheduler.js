/**
 * Sends head office's daily summary at the hour it is set for. It only looks
 * every few minutes whether one is due; the sending, and making sure only one
 * server instance sends it, is in superExtras.sendDigestIfDue.
 *
 * Off until head office switches the summary on and names who gets it.
 */
const CHECK_EVERY_MS = 5 * 60 * 1000;

function startDigestScheduler() {
  const tick = () => {
    require("./superExtras")
      .sendDigestIfDue()
      .then((out) => {
        if (out.due) console.log(out.sent ? `daily summary sent to ${out.sent}` : `daily summary not sent: ${out.error}`);
      })
      .catch((err) => console.error("daily summary check failed:", err.message));
    // Urgent alerts go to the same people as soon as they appear.
    require("./superExtras")
      .sendUrgentIfNew()
      .then((out) => {
        if (out.sent) console.log(`urgent alerts emailed: ${out.alerts.join(", ")}`);
      })
      .catch((err) => console.error("urgent alert check failed:", err.message));
  };
  const handle = setInterval(tick, CHECK_EVERY_MS);
  // Never keeps the process alive on its own.
  if (typeof handle.unref === "function") handle.unref();
  return handle;
}

module.exports = { startDigestScheduler, CHECK_EVERY_MS };
