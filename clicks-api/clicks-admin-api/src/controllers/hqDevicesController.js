/**
 * QTree HQ (head office phone app): the phones that get head office's pushes.
 * Super Admin only (routes/super.js). The work is in services/hqDevices.js.
 */
const devices = require("../services/hqDevices");
const { recordAudit } = require("../utils/auditLog");
const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");

const guard = (message, fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message });
  }
};

const fail = (res, out) => res.status(out.status || 400).json({ message: out.error });

// POST /api/super/devices { token, platform, model, appVersion }
const register = guard("The phone was not registered", async (req, res) => {
  const out = await devices.register(req.body || {}, req.user.id);
  if (out.error) return fail(res, out);
  return res.status(out.created ? 201 : 200).json(out.device);
});

// GET /api/super/devices
const mine = guard("Failed to load your phones", async (req, res) => res.json(await devices.listFor(req.user.id)));

// PATCH /api/super/devices/:id/prefs
const setPrefs = guard("The settings were not saved", async (req, res) => {
  const out = await devices.setPrefs(req.params.id, req.body || {}, req.user.id);
  if (out.error) return fail(res, out);
  return res.json(out.device);
});

// DELETE /api/super/devices/:id
const removeMine = guard("The phone was not taken off", async (req, res) => {
  const out = await devices.remove(req.params.id, req.user.id);
  if (out.error) return fail(res, out);
  return res.json(out);
});

// GET /api/super/people/:id/devices
const ofPerson = guard("Failed to load the phones", async (req, res) => {
  const out = await devices.listForPerson(req.params.id);
  if (out.error) return fail(res, out);
  return res.json(out);
});

// DELETE /api/super/people/:id/devices/:deviceId
const removeOfPerson = guard("The phone was not taken off", async (req, res) => {
  const out = await devices.remove(req.params.deviceId, req.user.id, req.params.id);
  if (out.error) return fail(res, out);
  await recordAudit({
    req,
    action: "hq_device.remove",
    entityType: "HqDevice",
    entityId: out.id,
    changes: { person: out.admin_id },
  });
  return res.json(out);
});

module.exports = { register, mine, setPrefs, removeMine, ofPerson, removeOfPerson };
