const test = require("node:test");
const assert = require("node:assert/strict");
const { buildAdminLeadListFilters } = require("./adminLeadListFilters");

test("status=open and open=1 both match live lead statuses", () => {
  const byStatus = buildAdminLeadListFilters({ status: "open" });
  assert.deepEqual(byStatus.query.status.$in, ["new", "contacted", "qualified"]);
  const byFlag = buildAdminLeadListFilters({ open: "1" });
  assert.deepEqual(byFlag.query.status.$in, ["new", "contacted", "qualified"]);
});

test("status=converted is an exact match", () => {
  const { query, filterKeyParts } = buildAdminLeadListFilters({ status: "converted" });
  assert.equal(query.status, "converted");
  assert.ok(filterKeyParts.includes("status:converted"));
});

test("leadOrigin=business matches business portal leads", () => {
  const { query, filterKeyParts } = buildAdminLeadListFilters({ leadOrigin: "business" });
  assert.deepEqual(query.business_id, { $exists: true, $ne: null });
  assert.ok(filterKeyParts.includes("origin:business"));
});

test("legacy businessPortal=1 still filters business leads", () => {
  const { query } = buildAdminLeadListFilters({ businessPortal: "1" });
  assert.deepEqual(query.business_id, { $exists: true, $ne: null });
});

test("leadOrigin=app matches customer-app inquiries", () => {
  const { query } = buildAdminLeadListFilters({ leadOrigin: "app" });
  assert.deepEqual(query.service_request_id, { $exists: true, $ne: null });
});

test("leadOrigin=admin excludes business and app leads", () => {
  const { query } = buildAdminLeadListFilters({ leadOrigin: "admin" });
  const clause = query.$nor || (query.$and && query.$and[0].$nor);
  assert.ok(Array.isArray(clause));
});

test("serviceType and source are allow-listed", () => {
  const { query, filterKeyParts } = buildAdminLeadListFilters({
    serviceType: "Towing",
    source: "507f1f77bcf86cd799439011",
  });
  assert.equal(query.serviceType, "Towing");
  assert.equal(query.source, "507f1f77bcf86cd799439011");
  assert.ok(filterKeyParts.includes("type:Towing"));
});

test("unknown serviceType is ignored", () => {
  const { query } = buildAdminLeadListFilters({ serviceType: { $gt: "" } });
  assert.equal(query.serviceType, undefined);
});

test("Qatar date range filters createdAt", () => {
  const { query, filterKeyParts } = buildAdminLeadListFilters({
    dateFrom: "2026-11-01",
    dateTo: "2026-11-11",
  });
  assert.ok(query.createdAt.$gte instanceof Date);
  assert.ok(query.createdAt.$lte instanceof Date);
  assert.ok(filterKeyParts.includes("df:2026-11-01"));
  assert.ok(filterKeyParts.includes("dt:2026-11-11"));
});

test("timing=scheduled is exact", () => {
  const { query } = buildAdminLeadListFilters({ timing: "scheduled" });
  assert.equal(query.timing, "scheduled");
});

test("kpi=createdToday filters createdAt and ignores status", () => {
  const { query, filterKeyParts } = buildAdminLeadListFilters({
    kpi: "createdToday",
    status: "lost",
  });
  assert.ok(query.createdAt.$gte instanceof Date);
  assert.equal(query.status, undefined);
  assert.ok(filterKeyParts.includes("kpi:createdToday"));
});

test("kpi=convertedToday matches converted_at, not createdAt", () => {
  const { query, sort } = buildAdminLeadListFilters({ kpi: "convertedToday" });
  const hold = query.$and ? query.$and.find((c) => c.status) || query.$and[0] : query;
  assert.equal(JSON.stringify(query).includes("converted_at"), true);
  assert.equal(sort.converted_at, -1);
  assert.equal(hold.status || query.status, "converted");
});

test("kpi=open matches live lead statuses", () => {
  const { query } = buildAdminLeadListFilters({ kpi: "open" });
  const hold = query.status || (query.$and && query.$and.find((c) => c.status)?.status);
  assert.deepEqual(hold.$in, ["new", "contacted", "qualified"]);
});
