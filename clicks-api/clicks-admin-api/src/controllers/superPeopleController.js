/**
 * Head office (Super Admin only): search in every country, who can sign in
 * where, and the running costs kept per country. The work is in
 * services/superPeople.js.
 */
const people = require("../services/superPeople");
const { Admin } = require("../../../clicks-shared/models");
const { recordAudit } = require("../utils/auditLog");
const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");
const { clearInsightsCache } = require("./superInsightsController");

const failed = (res, req, err, message) => {
  captureHandledError(err, req);
  res.status(500).json({ message });
};

// GET /api/super/search?q=
async function search(req, res) {
  try {
    res.json(await people.search(req.query || {}));
  } catch (err) {
    failed(res, req, err, "The search failed");
  }
}

// GET /api/super/access
async function access(req, res) {
  try {
    res.json(await people.access());
  } catch (err) {
    failed(res, req, err, "Failed to load who can sign in");
  }
}

// GET /api/super/costs?month=2026-11
async function costs(req, res) {
  try {
    res.json(await people.costs(req.query || {}));
  } catch (err) {
    failed(res, req, err, "Failed to load the running costs");
  }
}

// POST /api/super/countries/:code/costs  { month, category, amount, note }
async function addCost(req, res) {
  try {
    const self = await Admin.findById(req.user.id).select("firstName lastName").lean();
    const name = self ? `${self.firstName || ""} ${self.lastName || ""}`.trim() : "";
    const made = await people.addCost(req.params.code, req.body || {}, { id: req.user.id, name });
    if (made.error) return res.status(made.status || 400).json({ message: made.error });
    clearInsightsCache();
    await recordAudit({
      req,
      action: "country.cost.add",
      entityType: "CountryCost",
      entityId: made.id,
      changes: { month: made.month, category: req.body.category, amount: Number(req.body.amount) },
      countryCode: made.country,
    });
    res.status(201).json(made);
  } catch (err) {
    failed(res, req, err, "The cost was not added");
  }
}

// DELETE /api/super/costs/:id
async function removeCost(req, res) {
  try {
    const gone = await people.removeCost(req.params.id);
    if (gone.error) return res.status(gone.status || 400).json({ message: gone.error });
    clearInsightsCache();
    await recordAudit({
      req,
      action: "country.cost.remove",
      entityType: "CountryCost",
      entityId: gone.id,
      changes: { month: gone.month, category: gone.category, amount: gone.amount },
      countryCode: gone.country,
    });
    res.json(gone);
  } catch (err) {
    failed(res, req, err, "The cost was not removed");
  }
}

module.exports = { search, access, costs, addCost, removeCost };
