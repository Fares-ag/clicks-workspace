const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { BOOKABLE_SERVICES, jobTypeForService } = require("./bookableServices");
const { JOB_TYPES, TECHNICIAN_EXPERTISE } = require("./jobTypes");

describe("bookable services become job types", () => {
  it("every service on the Services tab has a current job type", () => {
    for (const s of BOOKABLE_SERVICES) {
      assert.ok(JOB_TYPES.includes(s.job_type), `${s.type} -> ${s.job_type}`);
      assert.ok(TECHNICIAN_EXPERTISE.includes(s.job_type), `${s.job_type} is a skill`);
      assert.equal(jobTypeForService(s.type), s.job_type);
    }
  });

  it("maps to the closest existing type, or the new one", () => {
    assert.equal(jobTypeForService("Battery Change"), "Battery Replacement");
    assert.equal(jobTypeForService("Tyre Change"), "Tire Change");
    assert.equal(jobTypeForService("Punctured Tyre Repair"), "Flat Tire");
    assert.equal(jobTypeForService("Car Wash - Full Polish"), "Car Wash");
    assert.equal(jobTypeForService("Breakdown Vehicle"), "No Start");
    assert.equal(jobTypeForService("Oil Change"), "Oil Change");
    assert.equal(jobTypeForService("Full Service"), "Full Service");
    assert.equal(jobTypeForService("Car Tinting"), "Car Tinting");
    assert.equal(jobTypeForService("Free Inspection"), "Inspection");
  });

  it("keeps job types, forgives case and spaces, and gives up on the unknown", () => {
    assert.equal(jobTypeForService("Flat Tire"), "Flat Tire");
    assert.equal(jobTypeForService("Jump start"), "Jump start");
    assert.equal(jobTypeForService("  battery change "), "Battery Replacement");
    assert.equal(jobTypeForService("towing"), "Towing");
    assert.equal(jobTypeForService("Free Car"), "");
    assert.equal(jobTypeForService(""), "");
    assert.equal(jobTypeForService(null), "");
  });
});
