/**
 * Staff files: bringing people in from the apps, and the documents list.
 *
 * Documents. A technician's work permit and driving licence dates live on
 * their Technician account, where the admin portal and the technician app
 * already keep them. HR shows those dates and writes its changes back there,
 * so there is one date, not two. A van's Istimara is read from Vehicles and
 * can only be changed there.
 */
const {
  HrEmployee,
  HrDocument,
  Technician,
  Admin,
  FinanceUser,
  Vehicle,
} = require("../../../../clicks-shared/models");
const registry = require("../../../../clicks-shared/services/countryRegistry");
const { nextSequence } = require("../../../../clicks-shared/services/sequence");
const { cc, dayOf, today, expiryState, fromDay } = require("./common");

const APP_DOCUMENTS = {
  work_permit: "workPermitExpiration",
  driving_licence: "drivingLicenseExpiration",
};

const DOCUMENT_LABELS = {
  qid: "QID",
  passport: "Passport",
  work_permit: "Work permit",
  driving_licence: "Driving licence",
  business_visa: "Business visa",
  work_visa: "Work visa",
  visit_visa: "Visit visa",
  residence_permit: "Residence permit",
  national_id: "National ID",
  health_card: "Health card",
  contract: "Employment contract",
  medical: "Medical fitness",
  certificate: "Certificate",
  other: "Other",
  istimara: "Istimara",
};

async function nextStaffNo() {
  const code = cc();
  const seq = await nextSequence(`hr_staff:${code}`);
  return `${code}-${String(seq).padStart(4, "0")}`;
}

const fullName = (person) => [person.firstName, person.lastName].filter(Boolean).join(" ").trim();

/** People with a login in the apps who have no staff file yet. */
async function missingFromHr() {
  const [technicians, admins, financeUsers, linked] = await Promise.all([
    Technician.find({ applicationStatus: "Approved", isActive: { $ne: false } })
      .select("firstName lastName email phone expertise")
      .lean(),
    // Head office accounts are not a country's staff: they are added by hand.
    // Someone who works in several countries has one staff file (one per
    // login, HrEmployee's unique `admin` index), opened by their HOME
    // country's HR: countryMatch is the home only, on purpose. Their other
    // countries would only see them here as "missing" for ever.
    Admin.find({ isActive: { $ne: false }, role: { $ne: "Super Admin" }, ...registry.countryMatch(cc()) })
      .select("firstName lastName email phone role")
      .lean(),
    // A finance login that also keeps another country's books is staff of its
    // home country only: one staff file per person.
    FinanceUser.find({ isActive: { $ne: false }, ...registry.countryMatch(cc()) }).select("name email phone").lean(),
    HrEmployee.find({}).select("technician admin financeUser").lean(),
  ]);
  const has = (field) => new Set(linked.filter((e) => e[field]).map((e) => String(e[field])));
  const techs = has("technician");
  const adm = has("admin");
  const fin = has("financeUser");
  return {
    technicians: technicians.filter((t) => !techs.has(String(t._id))),
    admins: admins.filter((a) => !adm.has(String(a._id))),
    financeUsers: financeUsers.filter((f) => !fin.has(String(f._id))),
  };
}

/** Opens a staff file for everyone in the apps who has none. */
async function bringInFromApps() {
  const missing = await missingFromHr();
  const made = [];
  const open = async (fields) => {
    try {
      made.push(await HrEmployee.create({ ...fields, countryCode: cc(), staffNo: await nextStaffNo() }));
    } catch (err) {
      // Someone else opened the same file a moment ago.
      if (err?.code !== 11000) throw err;
    }
  };
  for (const t of missing.technicians) {
    await open({
      kind: "technician",
      technician: t._id,
      name: fullName(t) || "Technician",
      phone: t.phone || "",
      email: t.email || "",
      jobTitle: "Technician",
      team: "Technicians",
    });
  }
  for (const a of missing.admins) {
    await open({
      kind: "office",
      admin: a._id,
      name: fullName(a) || "Office staff",
      phone: a.phone || "",
      email: a.email || "",
      jobTitle: a.role === "Admin" ? "Administrator" : a.role || "Office staff",
      team: "Operations",
    });
  }
  for (const f of missing.financeUsers) {
    await open({
      kind: "office",
      financeUser: f._id,
      name: f.name || "Finance staff",
      phone: f.phone || "",
      email: f.email || "",
      jobTitle: "Finance",
      team: "Finance",
    });
  }
  return { opened: made.length };
}

// ------------------------------------------------------------- documents --

function documentRow(doc, employee, settings, { expires, fromApp = false } = {}) {
  const expiresAt = expires === undefined ? doc.expiresAt : expires;
  const expiry = expiryState(expiresAt, settings.reminderDays);
  const overrideUntil = dayOf(doc.override?.until);
  const overridden = expiry.state === "expired" && overrideUntil && overrideUntil >= today();
  return {
    id: doc._id ? String(doc._id) : null,
    employee_id: employee ? String(employee._id) : null,
    employee_name: employee?.name || "",
    job_title: employee?.jobTitle || "",
    kind: employee?.kind || "",
    type: doc.type,
    label: doc.title || DOCUMENT_LABELS[doc.type] || doc.type,
    number: doc.number || "",
    issued: dayOf(doc.issuedAt),
    expires: expiry.day,
    days_left: expiry.daysLeft,
    state: overridden ? "override" : expiry.state,
    override_until: overridden ? overrideUntil : null,
    override_reason: overridden ? doc.override.reason : "",
    from_app: fromApp,
    has_front: Boolean(doc.front),
    has_back: Boolean(doc.back),
    both_sides: Boolean(doc.bothSides && doc.front),
    front: doc.front ? String(doc.front) : null,
    back: doc.back ? String(doc.back) : null,
    note: doc.note || "",
  };
}

/**
 * Every document of the given staff, with the technician app's dates laid
 * over the work permit and driving licence. With `vans`, Istimaras too.
 */
async function documentsOf(employees, settings, { vans = false } = {}) {
  const ids = employees.map((e) => e._id);
  const technicianIds = employees.filter((e) => e.technician).map((e) => e.technician);
  const [docs, technicians, vehicles] = await Promise.all([
    HrDocument.find({ employee: { $in: ids } }).sort({ createdAt: 1 }).lean(),
    technicianIds.length
      ? Technician.find({ _id: { $in: technicianIds } })
          .select("workPermitExpiration drivingLicenseExpiration")
          .lean()
      : [],
    vans
      ? Vehicle.find({ isActive: { $ne: false }, estimaraExpiration: { $ne: null } })
          .select("plateNumber estimaraExpiration assignedTechnician")
          .lean()
      : [],
  ]);
  const employeeOf = new Map(employees.map((e) => [String(e._id), e]));
  const technicianOf = new Map(technicians.map((t) => [String(t._id), t]));
  const rows = [];
  const seen = new Set();

  for (const doc of docs) {
    const employee = employeeOf.get(String(doc.employee));
    const field = APP_DOCUMENTS[doc.type];
    const technician = employee?.technician ? technicianOf.get(String(employee.technician)) : null;
    if (field && technician) {
      seen.add(`${employee._id}:${doc.type}`);
      rows.push(documentRow(doc, employee, settings, { expires: technician[field] || doc.expiresAt, fromApp: true }));
    } else {
      rows.push(documentRow(doc, employee, settings));
    }
  }
  // A technician's permit and licence show even before HR has added a row.
  for (const employee of employees) {
    const technician = employee.technician ? technicianOf.get(String(employee.technician)) : null;
    if (!technician) continue;
    for (const [type, field] of Object.entries(APP_DOCUMENTS)) {
      if (seen.has(`${employee._id}:${type}`) || !technician[field]) continue;
      rows.push(documentRow({ type }, employee, settings, { expires: technician[field], fromApp: true }));
    }
  }
  if (vans) {
    const byTechnician = new Map(employees.filter((e) => e.technician).map((e) => [String(e.technician), e]));
    for (const van of vehicles) {
      const driver = van.assignedTechnician ? byTechnician.get(String(van.assignedTechnician)) : null;
      const row = documentRow({ type: "istimara", number: van.plateNumber }, driver || null, settings, {
        expires: van.estimaraExpiration,
        fromApp: true,
      });
      row.employee_name = `Van · plate ${van.plateNumber}`;
      row.job_title = driver ? `Driven by ${driver.name}` : "No driver";
      row.van = true;
      rows.push(row);
    }
  }
  return rows;
}

/** The worst thing about a person's documents, for the staff list. */
function documentSummary(rows) {
  const expired = rows.filter((r) => r.state === "expired");
  const due = rows.filter((r) => r.state === "due" || r.state === "override");
  if (expired.length) return { tone: "red", text: `${expired[0].label} expired`, count: expired.length };
  if (due.length) {
    const first = due.sort((a, b) => a.days_left - b.days_left)[0];
    const text = first.state === "override" ? `${first.label} expired, allowed for now` : `${first.label} in ${first.days_left} days`;
    return { tone: "amber", text, count: due.length };
  }
  return rows.length ? { tone: "green", text: "All valid", count: 0 } : { tone: "grey", text: "None on file", count: 0 };
}

/** Writes an expiry HR changed back to the technician's account. */
async function writeExpiryToApp(employee, type, day) {
  const field = APP_DOCUMENTS[type];
  if (!field || !employee.technician) return false;
  await Technician.updateOne({ _id: employee.technician }, { $set: { [field]: day ? fromDay(day) : null } });
  return true;
}

module.exports = {
  APP_DOCUMENTS,
  DOCUMENT_LABELS,
  nextStaffNo,
  missingFromHr,
  bringInFromApps,
  documentsOf,
  documentRow,
  documentSummary,
  writeExpiryToApp,
};
