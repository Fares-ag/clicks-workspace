/**
 * Sanad Finance (the finance team's phone app): the phones that get finance
 * alerts. Any finance user, their own phones only (routes/financePortal.js).
 * The work is in services/financeDevices.js.
 */
const devices = require("../services/financeDevices");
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

// POST /api/finance/devices { token, platform, model, appVersion, language }
const register = guard("The phone was not registered", async (req, res) => {
  const out = await devices.register(req.body || {}, req.financeUser);
  if (out.error) return fail(res, out);
  return res.status(out.created ? 201 : 200).json(out.device);
});

// GET /api/finance/devices
const mine = guard("Failed to load your phones", async (req, res) => res.json(await devices.listFor(req.financeUser)));

// PATCH /api/finance/devices/:id/prefs { money_requests, package_sales, refunds, language }
const setPrefs = guard("The settings were not saved", async (req, res) => {
  const out = await devices.setPrefs(req.params.id, req.body || {}, req.financeUser);
  if (out.error) return fail(res, out);
  return res.json(out.device);
});

// DELETE /api/finance/devices/:id
const removeMine = guard("The phone was not taken off", async (req, res) => {
  const out = await devices.remove(req.params.id, req.financeUser);
  if (out.error) return fail(res, out);
  return res.json(out);
});

module.exports = { register, mine, setPrefs, removeMine };
