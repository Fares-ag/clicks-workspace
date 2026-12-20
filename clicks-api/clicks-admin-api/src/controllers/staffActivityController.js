/**
 * Dispatcher Logs (owner, 12 Dec 2026: "job dispatcher logs in admin so I can
 * track everything they do"). Reads the office audit trail (AdminAuditLog)
 * and says each step in words: who, when, which job or lead, which
 * technicians, from which device.
 *
 * Full admins only. Rows are narrowed to the request's market by the model's
 * country plugin; the staff list is narrowed here (admins have no plugin).
 */
const mongoose = require("mongoose");
const AdminAuditLog = require("../../../clicks-shared/models/AdminAuditLog");
const Admin = require("../../../clicks-shared/models/Admin");
const Job = require("../../../clicks-shared/models/Job");
const Lead = require("../../../clicks-shared/models/Lead");
const Technician = require("../../../clicks-shared/models/Technician");
const { JOB_REASSIGN_REASON_LABELS } = require("../../../clicks-shared/constants/jobReassignReasons");
const { requireCountry } = require("../../../clicks-shared/services/countryRegistry");
const { inCountryFilter } = require("../../../clicks-shared/services/staffAccess");
const { adminRoleHere } = require("../../../clicks-shared/services/adminCountryStaff");
const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");

/** What each step is called. Anything not listed reads as its code, spaced. */
const ACTION_LABELS = {
  "admin.login": "Signed in",
  "admin.login_failed": "Sign-in failed",
  admin_country_enter: "Opened a country",
  admin_country_switch: "Switched country",
  "job.create": "Created a job",
  "job.dispatch": "Gave a job to a technician",
  "job.reassign": "Moved a job to another technician",
  "job.update": "Edited a job",
  "job.cancel": "Cancelled a job",
  "job.delete": "Deleted a job",
  "job.hold": "Put a job on hold",
  "job.resume": "Resumed a job",
  "job.complete": "Completed a job",
  "job.garage": "Sent a job to the garage",
  "job.garage_ready": "Marked a garage job ready",
  "job.hold_request.approve": "Approved a technician's hold request",
  "job.hold_request.reject": "Refused a technician's hold request",
  "job.inspection_fee.waive": "Waived an inspection fee",
  "job.close_stale": "Closed an old open job",
  "lead.create": "Created a lead",
  "lead.update": "Edited a lead",
  "lead.convert": "Turned a lead into a job",
  "lead.lost": "Marked a lead lost",
  "sos.claim": "Took an SOS",
  "sos.release": "Let go of an SOS",
  "sos.takeover": "Took over an SOS",
  "sos.not_a_job": "Closed an SOS as not a job",
  "sos.schedule": "Scheduled an SOS",
  "service_request.decline": "Declined a service request",
  "technician.create": "Added a technician",
  "technician.update": "Edited a technician",
  "technician.delete": "Removed a technician",
  "onboarding.customer_create": "Added a customer",
  "onboarding.update": "Edited a customer",
  "onboarding.invite": "Invited a customer",
  "onboarding.vehicle_add": "Added a customer's car",
  "onboarding.vehicle_remove": "Removed a customer's car",
  "onboarding.inspection_offer": "Offered a free inspection",
  "onboarding.inspection_withdraw": "Withdrew a free inspection",
  "contact_us.reply": "Replied to a support message",
  "contact_us.note": "Noted a support message",
  "contact_us.update": "Updated a support message",
  "membership.grant": "Gave a membership",
  "membership.extend": "Extended a membership",
  "membership.usage_adjust": "Adjusted a membership's use",
  "membership.refund_request": "Asked for a membership refund",
  "refund.request": "Asked for a refund",
  "refund.approve": "Approved a refund",
  "refund.reject": "Refused a refund",
  "ops_settings.update": "Changed App Settings",
};

/** Filter groups: which actions each one holds. */
const GROUPS = [
  { value: "jobs", label: "Jobs", match: /^job\./ },
  { value: "reassign", label: "Moves to another technician", match: /^job\.reassign$/ },
  { value: "leads", label: "Leads", match: /^lead\./ },
  { value: "sos", label: "SOS and service requests", match: /^(sos\.|service_request\.)/ },
  { value: "technicians", label: "Technicians", match: /^technician\./ },
  { value: "customers", label: "Customers and support", match: /^(onboarding\.|contact_us\.|membership\.|refund\.)/ },
  { value: "signins", label: "Sign-ins", match: /^admin\.login/ },
  { value: "settings", label: "Settings and countries", match: /^(ops_settings\.|zone\.|admin_country|country\.|membership_plan\.|data_analysis\.)/ },
];

/** Roles that work the office, for the role filter. */
const ROLE_OPTIONS = ["Job Dispatcher", "Coordinator", "Mobile Support Specialist", "Admin", "Country GM", "Super Admin"];

const MAX_PAGE = 100;
const MAX_EXPORT = 5000;
const MAX_MATCHED_ENTITIES = 500;

function labelOf(action) {
  return ACTION_LABELS[action] || String(action || "").replace(/[._]/g, " ");
}

function groupOf(action) {
  const hit = GROUPS.find((g) => g.value !== "reassign" && g.match.test(action || ""));
  return hit ? hit.value : "other";
}

function parseDate(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function escapeRegex(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** "Website · Chrome on Windows", "Sanad Admin app", … from the stored user agent. */
function deviceOf(row) {
  if (row.source === "qtree-hq") return "QTree HQ app";
  const ua = String(row.user_agent || "");
  if (!ua) return "";
  if (/dart|okhttp|flutter/i.test(ua)) return "Phone app";
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /Chrome\//.test(ua)
      ? "Chrome"
      : /Firefox\//.test(ua)
        ? "Firefox"
        : /Safari\//.test(ua)
          ? "Safari"
          : "Browser";
  const os = /Windows/.test(ua)
    ? "Windows"
    : /Android/.test(ua)
      ? "Android"
      : /iPhone|iPad/.test(ua)
        ? "iPhone"
        : /Mac OS/.test(ua)
          ? "Mac"
          : "";
  return `Website · ${browser}${os ? ` on ${os}` : ""}`;
}

async function buildFilter(req) {
  const q = req.query || {};
  const filter = {};
  const from = parseDate(q.from);
  const to = parseDate(q.to);
  if (from || to) {
    filter.at = {};
    if (from) filter.at.$gte = from;
    if (to) filter.at.$lte = to;
  }
  // An ObjectId, not a string: the summary's aggregation does not cast.
  if (q.admin_id && /^[a-f0-9]{24}$/i.test(String(q.admin_id))) {
    filter.admin_id = new mongoose.Types.ObjectId(String(q.admin_id));
  }
  if (q.role && q.role !== "all") filter.admin_role = String(q.role).slice(0, 64);
  if (q.group) {
    const group = GROUPS.find((g) => g.value === q.group);
    if (group) filter.action = { $regex: group.match };
    else if (q.group === "other") {
      filter.action = { $not: new RegExp(GROUPS.map((g) => g.match.source).join("|")) };
    }
  }
  if (q.action) filter.action = String(q.action).slice(0, 64);

  // A Job ID, a customer's name or phone: the rows about those jobs and leads.
  const search = String(q.search || "").trim().slice(0, 64);
  if (search) {
    const digits = search.replace(/\D/g, "");
    const jobOr = [{ job_reference: search }, { clientName: { $regex: escapeRegex(search), $options: "i" } }];
    if (digits.length >= 5) jobOr.push({ clientMobileNumber: { $regex: escapeRegex(digits) } });
    const leadOr = [{ clientName: { $regex: escapeRegex(search), $options: "i" } }];
    if (digits.length >= 5) leadOr.push({ clientMobileNumber: { $regex: escapeRegex(digits) } });
    const [jobs, leads] = await Promise.all([
      Job.find({ $or: jobOr }).select("_id").sort({ createdAt: -1 }).limit(MAX_MATCHED_ENTITIES).lean(),
      Lead.find({ $or: leadOr }).select("_id").sort({ createdAt: -1 }).limit(MAX_MATCHED_ENTITIES).lean(),
    ]);
    const jobIds = jobs.map((j) => j._id);
    const ids = [...jobIds, ...leads.map((l) => l._id)];
    filter.$or = [
      { entity_id: { $in: ids } },
      // A lead turned into one of these jobs.
      { action: "lead.convert", "changes.job_id.to": { $in: jobIds.map(String) } },
    ];
  }
  return filter;
}

function technicianIdsIn(changes) {
  if (!changes || typeof changes !== "object") return [];
  const out = [changes.from_technician, changes.to_technician];
  if (changes.assignedTechnician && typeof changes.assignedTechnician === "object") {
    out.push(changes.assignedTechnician.from, changes.assignedTechnician.to);
  }
  return out.filter((id) => typeof id === "string" && /^[a-f0-9]{24}$/i.test(id));
}

async function loadContext(rows) {
  const jobIds = new Set();
  const leadIds = new Set();
  const techIds = new Set();
  const adminIds = new Set();
  for (const row of rows) {
    adminIds.add(String(row.admin_id));
    if (row.entity_type === "job") jobIds.add(String(row.entity_id));
    if (row.entity_type === "lead") leadIds.add(String(row.entity_id));
    if (row.entity_type === "technician") techIds.add(String(row.entity_id));
    const convertedJob = row.changes?.job_id?.to;
    if (typeof convertedJob === "string" && /^[a-f0-9]{24}$/i.test(convertedJob)) jobIds.add(convertedJob);
    technicianIdsIn(row.changes).forEach((id) => techIds.add(id));
  }
  const [jobs, leads, techs, admins] = await Promise.all([
    jobIds.size
      ? Job.find({ _id: { $in: [...jobIds] } })
          .select("job_reference jobType clientName subSource job_status")
          .lean()
      : [],
    leadIds.size ? Lead.find({ _id: { $in: [...leadIds] } }).select("clientName serviceType").lean() : [],
    techIds.size ? Technician.find({ _id: { $in: [...techIds] } }).select("firstName lastName").lean() : [],
    Admin.find({ _id: { $in: [...adminIds] } }).select("firstName lastName name email role").lean(),
  ]);
  return {
    jobs: new Map(jobs.map((j) => [String(j._id), j])),
    leads: new Map(leads.map((l) => [String(l._id), l])),
    techs: new Map(
      techs.map((t) => [String(t._id), `${t.firstName || ""} ${t.lastName || ""}`.trim() || "a technician"])
    ),
    admins: new Map(admins.map((a) => [String(a._id), a])),
  };
}

function personName(admin) {
  if (!admin) return "Unknown account";
  return (admin.name || `${admin.firstName || ""} ${admin.lastName || ""}`).trim() || admin.email || "Unknown account";
}

function jobLabel(job) {
  if (!job) return "a job";
  const what = job.jobType ? `the ${job.jobType} job` : "the job";
  const who = job.clientName ? ` for ${String(job.clientName).trim()}` : "";
  const ref = job.job_reference ? ` (Job ID ${job.job_reference})` : "";
  return `${what}${who}${ref}`;
}

const FIELD_WORDS = {
  clientName: "customer name",
  clientMobileNumber: "customer phone",
  issue: "issue",
  location: "location",
  locationCoordinates: "map pin",
  dateTime: "date and time",
  price: "price",
  source: "source",
  subSource: "sub source",
  jobType: "service",
  vehicleMake: "car make",
  vehicleModel: "car model",
  licensePlate: "plate",
  job_status: "status",
  assignedTechnician: "technician",
};

/** One line in words for a row. */
function describe(row, ctx) {
  const c = row.changes || {};
  const tech = (id) => ctx.techs.get(String(id)) || "a technician";
  const job = row.entity_type === "job" ? ctx.jobs.get(String(row.entity_id)) : null;
  switch (row.action) {
    case "job.reassign": {
      const reason = JOB_REASSIGN_REASON_LABELS[c.reason] || c.reason || "";
      const step =
        c.from_status === "en_route"
          ? " — they were already on the way"
          : c.from_status === "arrived"
            ? " — they were already at the customer"
            : "";
      return `Moved ${jobLabel(job)} from ${tech(c.from_technician)} to ${tech(c.to_technician)}${step}${
        reason ? `. Reason: ${reason}` : ""
      }${c.reason_note ? ` (“${c.reason_note}”)` : ""}`;
    }
    case "job.dispatch":
      return `Gave ${jobLabel(job)} to ${tech(c.assignedTechnician?.to)}`;
    case "job.create":
      return `Created ${jobLabel(job)}${c.assignedTechnician?.to ? ` for ${tech(c.assignedTechnician.to)}` : ""}`;
    case "job.update": {
      const fields = Object.keys(c)
        .filter((k) => !k.startsWith("_"))
        .map((k) => FIELD_WORDS[k] || k.replace(/_/g, " "));
      return `Edited ${jobLabel(job)}${fields.length ? `: ${fields.slice(0, 6).join(", ")}` : ""}`;
    }
    case "job.cancel": {
      const why = c.cancellation_reason?.to || c.cancellation_reason || "";
      return `Cancelled ${jobLabel(job)}${typeof why === "string" && why ? `. Reason: ${why}` : ""}`;
    }
    case "lead.convert": {
      const lead = ctx.leads.get(String(row.entity_id));
      const made = ctx.jobs.get(String(c.job_id?.to || ""));
      const to = c.assignedTechnician?.to ? ` and gave it to ${tech(c.assignedTechnician.to)}` : "";
      return `Turned the lead${lead?.clientName ? ` for ${lead.clientName}` : ""} into ${jobLabel(made)}${to}`;
    }
    case "lead.create":
      return `Created a lead for ${c.clientName || ctx.leads.get(String(row.entity_id))?.clientName || "a customer"}${
        c.serviceType ? ` (${c.serviceType})` : ""
      }`;
    case "lead.lost": {
      const lead = ctx.leads.get(String(row.entity_id));
      const why = c.lost_reason?.to || "";
      return `Marked the lead${lead?.clientName ? ` for ${lead.clientName}` : ""} lost${why ? `. Reason: ${why}` : ""}`;
    }
    case "lead.update": {
      const lead = ctx.leads.get(String(row.entity_id));
      const fields = Object.keys(c).map((k) => FIELD_WORDS[k] || k.replace(/_/g, " "));
      return `Edited the lead${lead?.clientName ? ` for ${lead.clientName}` : ""}${fields.length ? `: ${fields.slice(0, 6).join(", ")}` : ""}`;
    }
    case "admin.login":
      return "Signed in";
    case "admin.login_failed":
      return `Sign-in failed${c.detail ? ` (${c.detail})` : ""}`;
    default: {
      if (row.entity_type === "job") return `${labelOf(row.action)}: ${jobLabel(job)}`;
      if (row.entity_type === "technician") return `${labelOf(row.action)}: ${tech(row.entity_id)}`;
      if (row.entity_type === "lead") {
        const lead = ctx.leads.get(String(row.entity_id));
        return `${labelOf(row.action)}${lead?.clientName ? `: ${lead.clientName}` : ""}`;
      }
      return labelOf(row.action);
    }
  }
}

/** Steps a full admin should look at twice. */
function flagOf(row) {
  const c = row.changes || {};
  if (row.action === "job.reassign" && (c.from_status === "en_route" || c.from_status === "arrived")) return "on_the_way";
  if (row.action === "admin.login_failed") return "failed_sign_in";
  if (row.action === "job.delete") return "deleted";
  return null;
}

function shape(row, ctx) {
  const admin = ctx.admins.get(String(row.admin_id));
  const jobId =
    row.entity_type === "job"
      ? String(row.entity_id)
      : row.action === "lead.convert" && row.changes?.job_id?.to
        ? String(row.changes.job_id.to)
        : null;
  const job = jobId ? ctx.jobs.get(jobId) : null;
  return {
    id: String(row._id),
    at: row.at,
    admin: { id: String(row.admin_id), name: personName(admin), role: row.admin_role || admin?.role || "" },
    action: row.action,
    action_label: labelOf(row.action),
    group: groupOf(row.action),
    text: describe(row, ctx),
    flag: flagOf(row),
    entity_type: row.entity_type,
    entity_id: String(row.entity_id),
    job: job
      ? { id: jobId, reference: job.job_reference || "", status: job.job_status, sub_source: job.subSource || "" }
      : jobId
        ? { id: jobId }
        : null,
    lead_id: row.entity_type === "lead" ? String(row.entity_id) : null,
    device: deviceOf(row),
    ip: row.ip || "",
    changes: row.changes || null,
  };
}

async function summaryOf(filter) {
  const [byAction, byPerson] = await Promise.all([
    AdminAuditLog.aggregate([{ $match: filter }, { $group: { _id: "$action", n: { $sum: 1 } } }]),
    AdminAuditLog.aggregate([
      { $match: filter },
      { $group: { _id: "$admin_id", n: { $sum: 1 }, role: { $last: "$admin_role" } } },
      { $sort: { n: -1 } },
      { $limit: 12 },
    ]),
  ]);
  const count = (pred) => byAction.filter((a) => pred(a._id)).reduce((sum, a) => sum + a.n, 0);
  const onTheWay = await AdminAuditLog.countDocuments({
    ...filter,
    action: "job.reassign",
    "changes.from_status": { $in: ["en_route", "arrived"] },
  });
  const people = await Admin.find({ _id: { $in: byPerson.map((p) => p._id) } })
    .select("firstName lastName name email role")
    .lean();
  const peopleMap = new Map(people.map((p) => [String(p._id), p]));
  return {
    total: count(() => true),
    jobs_made: count((a) => a === "job.create" || a === "lead.convert"),
    reassigns: count((a) => a === "job.reassign"),
    reassigns_on_the_way: onTheWay,
    cancels: count((a) => a === "job.cancel"),
    sign_ins: count((a) => a === "admin.login"),
    failed_sign_ins: count((a) => a === "admin.login_failed"),
    people: byPerson.map((p) => ({
      id: String(p._id),
      name: personName(peopleMap.get(String(p._id))),
      role: p.role || peopleMap.get(String(p._id))?.role || "",
      count: p.n,
    })),
  };
}

function csvCell(value) {
  const text = value == null ? "" : String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

// GET /api/admins/staff-activity
async function listStaffActivity(req, res) {
  try {
    const page = Math.max(1, parseInt(req.query.page || "1", 10) || 1);
    const limit = Math.min(MAX_PAGE, Math.max(1, parseInt(req.query.limit || "50", 10) || 50));
    const filter = await buildFilter(req);

    if (req.query.format === "csv") {
      const rows = await AdminAuditLog.find(filter).sort({ at: -1 }).limit(MAX_EXPORT).lean();
      const ctx = await loadContext(rows);
      const timeZone = req.query.tz && /^[A-Za-z_/+-]{3,40}$/.test(req.query.tz) ? req.query.tz : "Asia/Qatar";
      const lines = [["When", "Person", "Role", "What", "Details", "Job ID", "Device", "IP"].join(",")];
      for (const row of rows) {
        const s = shape(row, ctx);
        lines.push(
          [
            new Date(s.at).toLocaleString("en-GB", { timeZone, hour12: false }),
            s.admin.name,
            s.admin.role,
            s.action_label,
            s.text,
            s.job?.reference || "",
            s.device,
            s.ip,
          ]
            .map(csvCell)
            .join(",")
        );
      }
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      return res.send(lines.join("\n"));
    }

    const [rows, total, summary] = await Promise.all([
      AdminAuditLog.find(filter).sort({ at: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      AdminAuditLog.countDocuments(filter),
      summaryOf(filter),
    ]);
    const ctx = await loadContext(rows);
    res.json({
      entries: rows.map((row) => shape(row, ctx)),
      summary,
      pagination: { page, limit, total, pages: Math.ceil(total / limit) || 1 },
    });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to load the staff activity" });
  }
}

// GET /api/admins/staff-activity/filters
async function staffActivityFilters(req, res) {
  try {
    // Everyone who works in this country, those who also work elsewhere
    // included, each with their role here.
    const code = requireCountry(req).code;
    const staff = await Admin.find(inCountryFilter(code))
      .select("firstName lastName name email role isActive countryCode access")
      .sort({ firstName: 1 })
      .lean();
    res.json({
      staff: staff.map((a) => ({
        id: String(a._id),
        name: personName(a),
        role: adminRoleHere(a, code) || a.role || "",
        active: a.isActive !== false,
      })),
      roles: ROLE_OPTIONS,
      groups: [...GROUPS.map(({ value, label }) => ({ value, label })), { value: "other", label: "Everything else" }],
    });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to load the filters" });
  }
}

module.exports = {
  listStaffActivity,
  staffActivityFilters,
  // For tests.
  describe,
  deviceOf,
  labelOf,
};
