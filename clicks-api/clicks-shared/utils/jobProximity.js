/**
 * How near the technician's phone must be to the customer's pin for a step
 * of the job to count (owner, 6 Dec 2026):
 *
 *  - Arrived is set by the phone's position, never by the technician's word:
 *    within JOB_ARRIVE_MAX_METERS of the pin;
 *  - Start Job is allowed within JOB_START_MAX_METERS of the pin.
 *
 * Both are 500 m unless the environment says otherwise.
 */
const DEFAULT_METERS = 500;

function metersFrom(raw) {
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? value : DEFAULT_METERS;
}

const jobStartMaxMeters = () => metersFrom(process.env.JOB_START_MAX_METERS);
const jobArriveMaxMeters = () => metersFrom(process.env.JOB_ARRIVE_MAX_METERS);

module.exports = { DEFAULT_METERS, jobStartMaxMeters, jobArriveMaxMeters };
