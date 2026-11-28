const VehicleInsurance = require("../models/VehicleInsurance");
const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");
const { capAdminLimit } = require("../../../clicks-shared/utils/adminListLimit");
const { escapeRegex } = require("../../../clicks-shared/utils/escapeRegex");

// GET /api/vehicle-insurance — full admins (routes/vehicleInsurance.js)
async function getVehicleInsurances(req, res) {
  try {
    const { page = 1, limit = 10 } = req.query;
    // limit=0 used to return every row: each client's name and phone at once.
    const limitNum = capAdminLimit(limit, 10, 100);
    const pageNum = Math.max(1, Math.floor(Number(page)) || 1);
    const search = typeof req.query.search === "string" ? req.query.search.trim().slice(0, 64) : "";

    // Escaped: the search text was used as a regular expression as typed.
    const rx = search ? new RegExp(escapeRegex(search), "i") : null;
    const query = rx
      ? { $or: [{ clientName: rx }, { plateNumber: rx }, { vinNumber: rx }] }
      : {};
    
    const insurances = await VehicleInsurance.find(query)
      .populate("make", "makeName")
      .populate("model", "modelName")
      .skip((pageNum - 1) * limitNum)
      .limit(limitNum)
      .sort({ createdAt: -1 });
    
    const total = await VehicleInsurance.countDocuments(query);
    res.json({ insurances, total });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to fetch vehicle insurances", error: err.message });
  }
}

// POST /api/vehicle-insurance
async function createVehicleInsurance(req, res) {
  try {
    const {
      make,
      model,
      year,
      color,
      plateNumber,
      vinNumber,
      clientName,
      phoneNumber,
      subscriptionType,
      startDate,
      endDate
    } = req.body;
    
    // Check if plate number or VIN already exists
    const existing = await VehicleInsurance.findOne({
      $or: [{ plateNumber }, { vinNumber }]
    });
    
    if (existing) {
      return res.status(400).json({
        message: "Vehicle with this plate number or VIN already exists"
      });
    }
    
    const insurance = new VehicleInsurance({
      countryCode: require("../../../clicks-shared/services/countryRegistry").requireCountry(req).code,
      make,
      model,
      year,
      color,
      plateNumber,
      vinNumber,
      clientName,
      phoneNumber,
      subscriptionType,
      startDate,
      endDate,
      status: "Active"
    });
    
    await insurance.save();
    await insurance.populate("make", "makeName");
    await insurance.populate("model", "modelName");
    
    res.status(201).json({ insurance });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to create vehicle insurance", error: err.message });
  }
}

// GET /api/vehicle-insurance/:id
async function getVehicleInsuranceById(req, res) {
  try {
    const insurance = await VehicleInsurance.findById(req.params.id)
      .populate("make", "makeName")
      .populate("model", "modelName");
    
    if (!insurance) {
      return res.status(404).json({ message: "Vehicle insurance not found" });
    }
    
    res.json({ insurance });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to fetch vehicle insurance", error: err.message });
  }
}

// PUT /api/vehicle-insurance/:id
async function updateVehicleInsurance(req, res) {
  try {
    const updates = req.body;
    
    const insurance = await VehicleInsurance.findByIdAndUpdate(
      req.params.id,
      updates,
      { new: true }
    )
      .populate("make", "makeName")
      .populate("model", "modelName");
    
    if (!insurance) {
      return res.status(404).json({ message: "Vehicle insurance not found" });
    }
    
    res.json({ insurance });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to update vehicle insurance", error: err.message });
  }
}

// DELETE /api/vehicle-insurance/:id
async function deleteVehicleInsurance(req, res) {
  try {
    const insurance = await VehicleInsurance.findByIdAndDelete(req.params.id);
    
    if (!insurance) {
      return res.status(404).json({ message: "Vehicle insurance not found" });
    }
    
    res.json({ message: "Vehicle insurance deleted successfully" });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to delete vehicle insurance", error: err.message });
  }
}

module.exports = {
  getVehicleInsurances,
  createVehicleInsurance,
  getVehicleInsuranceById,
  updateVehicleInsurance,
  deleteVehicleInsurance
};
