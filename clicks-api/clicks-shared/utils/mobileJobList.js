/** Fields returned by tech-api paginated job history lists (Flutter list UIs). */
const MOBILE_JOB_LIST_SELECT =
  "_id job_reference clientName clientMobileNumber issue location dateTime jobType job_status price payment_status payment_method rating rejection_reasons started_at completed_at businessName businessCutType businessCutPercent vehicleMake vehicleModel vehicleYear licensePlate createdAt assignedTechnician customer_vehicle_id countryCode currency";

const MOBILE_JOB_LIST_POPULATE = [
  {
    path: "assignedTechnician",
    select: "firstName lastName phone profilePicture",
  },
];

/**
 * The technician's own list (GET /api/technicians/jobs). The app reads the
 * technician's id from a row and never their photo, which is an inline image
 * of 0.3-3 MB and was sent on every one of the 20 rows.
 */
const TECHNICIAN_JOB_LIST_POPULATE = [
  {
    path: "assignedTechnician",
    select: "firstName lastName phone",
  },
];

function paginateQuery(pageRaw, limitRaw) {
  const { num } = require("./coerce");
  const page = Math.max(1, num(pageRaw, { min: 1, integer: true }) || 1);
  const limit = Math.min(50, Math.max(1, num(limitRaw, { min: 1, integer: true }) || 20));
  return { page, limit, skip: (page - 1) * limit };
}

module.exports = {
  MOBILE_JOB_LIST_SELECT,
  MOBILE_JOB_LIST_POPULATE,
  TECHNICIAN_JOB_LIST_POPULATE,
  paginateQuery,
};
