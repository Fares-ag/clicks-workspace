/**
 * Head office (Super Admin only): the lists to keep an eye on
 * (services/superWatch.js) and the things head office can do
 * (services/superActions.js).
 */
const watch = require("../services/superWatch");
const actions = require("../services/superActions");
const { Admin } = require("../../../clicks-shared/models");
const { recordAudit } = require("../utils/auditLog");
const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");
const { clearInsightsCache } = require("./superInsightsController");

const guard = (message, fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message });
  }
};

/** A read: answers what the service gives for the query. */
const read = (message, fn) => guard(message, async (req, res) => res.json(await fn(req.query || {})));

async function who(req) {
  const self = await Admin.findById(req.user.id).select("firstName lastName").lean();
  return { id: req.user.id, name: self ? `${self.firstName || ""} ${self.lastName || ""}`.trim() : "" };
}

/** A write: 4xx with the service's own words when it refuses, an audit line when it worked. */
const write = (message, run, audit) =>
  guard(message, async (req, res) => {
    const out = await run(req, await who(req));
    if (out.error) return res.status(out.status || 400).json({ message: out.error });
    clearInsightsCache();
    if (audit) {
      const line = audit(out, req);
      if (line) await recordAudit({ req, entityType: "HeadOffice", entityId: req.user.id, ...line });
    }
    return res.json(out);
  });

module.exports = {
  care: read("Failed to load complaints and refunds", watch.careAnswer),
  health: read("Failed to load the system health", watch.healthAnswer),
  oddities: read("Failed to load the odd patterns", watch.odditiesAnswer),
  zones: read("Failed to load the zones", watch.zonesAnswer),
  workforce: read("Failed to load hiring and skills", watch.workforceAnswer),
  dispatchers: read("Failed to load the dispatchers", watch.dispatchersAnswer),
  business: read("Failed to load the business accounts", watch.businessAnswer),
  winBack: read("Failed to load the customers going quiet", watch.winBackAnswer),

  setAccountActive: write(
    "The account was not changed",
    (req) => actions.setAccountActive(req.params.id, req.body?.on === true, req.user.id),
    (out) => ({ action: out.active ? "admin.switch_on" : "admin.switch_off", entityType: "Admin", entityId: out.id, changes: { name: out.name }, countryCode: out.country })
  ),
  repeatCosts: write(
    "The costs were not copied",
    (req, admin) => actions.repeatCosts(req.body || {}, admin),
    (out) => (out.copied ? { action: "country.cost.repeat", changes: { month: out.month, asked: out.copied } } : null)
  ),
  staleCount: guard("Failed to count the jobs", async (req, res) => {
    const out = await actions.staleCount(req.params.code, req.query.days);
    if (out.error) return res.status(out.status || 400).json({ message: out.error });
    return res.json(out);
  }),
  closeStaleJobs: write(
    "The jobs were not closed",
    (req, admin) => actions.closeStaleJobs(req.params.code, req.body || {}, admin),
    (out) => (out.closed ? { action: "job.close_stale", changes: { asked: out.closed, status: `untouched ${out.days} days` }, countryCode: out.country } : null)
  ),

  listTasks: read("Failed to load the tasks", actions.listTasks),
  createTask: write("The task was not added", (req, admin) => actions.createTask(req.body || {}, admin)),
  updateTask: write("The task was not changed", (req, admin) => actions.updateTask(req.params.id, req.body || {}, admin)),
  removeTask: write("The task was not removed", (req) => actions.removeTask(req.params.id)),

  listNotes: read("Failed to load the notes", actions.listNotes),
  createNote: write("The note was not added", (req, admin) => actions.createNote(req.body || {}, admin)),
  removeNote: write("The note was not removed", (req) => actions.removeNote(req.params.id)),
};
