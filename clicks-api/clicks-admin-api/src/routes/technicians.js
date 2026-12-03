const express = require("express");
const router = express.Router();
const { guardCountry } = require("../middleware/countryGuard");
// A row of another market named in the address is refused (403).
router.param("id", guardCountry(require("../../../clicks-shared/models/Technician")));
const authenticateToken = require("../middleware/auth");
const { requireOps, requireFullAdmin } = require("../middleware/rbac");
const technicianController = require("../controllers/technicianController");
const upload = require("../middleware/upload");

/**
 * Who may do what (owner's rule, 28 Nov): every ops role may look up
 * technicians, edit their name, phone and expertise, use the activation
 * switch and assign vehicles. Adding a technician, their documents and expiry
 * dates, password, email and approving an application are for Admin, Super
 * Admin and Country GM; the edit route checks those fields itself.
 */
const technicianFiles = upload.fields(technicianController.TECHNICIAN_UPLOAD_FIELDS);

// GET /api/technicians
router.get("/", authenticateToken, requireOps, technicianController.getTechnicians);

// GET /api/technicians/assignment-roster — MUST be before /:id
router.get(
  "/assignment-roster",
  authenticateToken,
  requireOps,
  technicianController.getAssignmentRoster
);

// GET /api/technicians/avatars: technician photos by id. MUST be before /:id
router.get("/avatars", authenticateToken, requireOps, technicianController.getAvatars);

// GET /api/technicians/live-map — MUST be before /:id
router.get(
  "/live-map",
  authenticateToken,
  requireOps,
  technicianController.getLiveMapTechnicians
);

// POST /api/technicians (full admin only)
router.post(
  "/",
  authenticateToken,
  requireFullAdmin,
  technicianFiles,
  technicianController.createTechnician
);

// GET /api/technicians/:id (documents to full admins only)
router.get("/:id", authenticateToken, requireOps, technicianController.getTechnicianById);

// GET /api/technicians/:id/files: photo, home picture, and scans for full admins
router.get("/:id/files", authenticateToken, requireOps, technicianController.getTechnicianFiles);

// PUT /api/technicians/:id (email, password, files, expiry dates, approval: full admin only)
router.put(
  "/:id",
  authenticateToken,
  requireOps,
  technicianFiles,
  technicianController.updateTechnician
);

// DELETE /api/technicians/:id
router.delete("/:id", authenticateToken, requireFullAdmin, technicianController.deleteTechnician);

router.patch(
  "/:id/toggle-active",
  authenticateToken,
  requireOps,
  technicianController.toggleActiveStatus
);

// POST /api/technicians/:id/upload-documents (full admin only)
router.post(
  "/:id/upload-documents",
  authenticateToken,
  requireFullAdmin,
  technicianFiles,
  technicianController.uploadDocuments
);

// GET /api/technicians/:id/performance (money fields to full admins only)
router.get(
  "/:id/performance",
  authenticateToken,
  requireOps,
  technicianController.getPerformance
);

// GET /api/technicians/:id/stats - Job statistics (money fields to full admins only)
router.get(
  "/:id/stats",
  authenticateToken,
  requireOps,
  technicianController.getTechnicianStats
);

// GET /api/technicians/:id/recent-jobs - Recent jobs (cost and profit to full admins only)
router.get(
  "/:id/recent-jobs",
  authenticateToken,
  requireOps,
  technicianController.getRecentJobs
);

// GET /api/technicians/:id/settlements - Balance settlements (full admin only)
router.get(
  "/:id/settlements",
  authenticateToken,
  requireFullAdmin,
  technicianController.getSettlements
);

// POST /api/technicians/:id/settle-balance - Create settlement (full admin only)
router.post(
  "/:id/settle-balance",
  authenticateToken,
  requireFullAdmin,
  technicianController.settleBalance
);

// PATCH /api/technicians/:id/assign-vehicle - Assign vehicle to technician
router.patch(
  "/:id/assign-vehicle",
  authenticateToken,
  requireOps,
  technicianController.assignVehicle
);

module.exports = router;
