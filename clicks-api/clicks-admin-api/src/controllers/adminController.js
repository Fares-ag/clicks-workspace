/**
 * Admin Management (/api/admins): the admin-site logins of the country this
 * request is in.
 *
 * A login may work in several countries, with a role in each
 * (services/staffAccess.js; head office sets the list). Here, inside one
 * country X:
 *   - the list shows the logins that work in X, with their role in X, and
 *     never a Super Admin (head office manages those);
 *   - a country's own admins add people to X only, and not as Super Admin or
 *     Country GM;
 *   - they cannot change a Super Admin or a Country GM;
 *   - a role change changes the X entry only;
 *   - name, email, phone, password and switching off a person who also works
 *     in another country are for head office (403 HEAD_OFFICE_ONLY);
 *   - deleting such a person takes X off their list and leaves the rest.
 * A Super Admin working inside X keeps every power it had here.
 */
const Admin = require("../models/Admin");
const { uploadBufferToAzure } = require("../utils/azureStorage");
const { escapeRegex } = require("../../../clicks-shared/utils/escapeRegex");
const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");
const {
  getCountry,
  countryCodeOf,
  normalizeCode,
  requireCountry,
} = require("../../../clicks-shared/services/countryRegistry");
const staffAccess = require("../../../clicks-shared/services/staffAccess");
const { adminsWithRoleIn } = require("../../../clicks-shared/services/adminCountryStaff");
const { recordAudit } = require("../utils/auditLog");
const { hashPassword } = require("../utils/authUtils");

const KIND = "admin";
const SUPER_ADMIN = "Super Admin";
const COUNTRY_GM = "Country GM";
/** Roles only head office may hand out: they decide who sees which market. */
const HEAD_OFFICE_ROLES = new Set([SUPER_ADMIN, COUNTRY_GM]);

const HEAD_OFFICE_ONLY_MESSAGE =
  "This person also works in another country. Head office changes this.";

function refusal(status, code, message) {
  return { status, body: { code, message } };
}

function send(res, refused) {
  return res.status(refused.status).json(refused.body);
}

const headOfficeOnly = () => refusal(403, "HEAD_OFFICE_ONLY", HEAD_OFFICE_ONLY_MESSAGE);

/** The person making the request is head office (the role from sign-in, middleware/auth.js). */
function bySuperAdmin(req) {
  return req.user?.role === SUPER_ADMIN;
}

function sameId(a, b) {
  return a != null && b != null && String(a) === String(b);
}

function hasList(row) {
  return Array.isArray(row?.access) && row.access.length > 0;
}

/** A role this login may hold: a country role, or Super Admin when head office gives it. */
function roleExists(role, { superActor }) {
  return staffAccess.COUNTRY_ROLES.admin.includes(role) || (superActor && role === SUPER_ADMIN);
}

/** How a login stands in country `code`. */
function standing(row, code) {
  const list = staffAccess.accessOf(KIND, row);
  return {
    global: staffAccess.isGlobal(KIND, row),
    roleHere: staffAccess.roleIn(KIND, row, code),
    multi: list.length > 1,
    list,
  };
}

/**
 * Who a country's own admins may not change: a Super Admin, ever; a Country
 * GM, unless it is themselves. Returns a refusal or null. Not asked for a
 * Super Admin actor.
 */
function protectionOf(row, code, { self = false } = {}) {
  if (staffAccess.isGlobal(KIND, row)) {
    return refusal(403, "HEAD_OFFICE_ONLY", "Head office manages this login.");
  }
  if (!self && staffAccess.roleIn(KIND, row, code) === COUNTRY_GM) {
    return refusal(403, "HEAD_OFFICE_ONLY", "Only head office changes a Country GM.");
  }
  return null;
}

/** What the person making this request may do to `row`, inside country `code`. */
function rightsOver(req, row, code) {
  if (bySuperAdmin(req)) return { edit: true, password: true, remove: true, switch_off: true };
  const s = standing(row, code);
  if (s.global || !s.roleHere || s.roleHere === COUNTRY_GM) {
    // A Country GM may still edit their own details.
    const self = sameId(row._id, req.user?.id) && !s.global && Boolean(s.roleHere);
    return { edit: self, password: self && !s.multi, remove: false, switch_off: false };
  }
  return { edit: true, password: !s.multi, remove: true, switch_off: !s.multi };
}

/**
 * A login as the admin site shows it inside country `code`: its role there,
 * all its countries, the other ones, and what this actor may do.
 */
function staffRow(req, doc, code) {
  const row = doc && typeof doc.toObject === "function" ? doc.toObject() : { ...(doc || {}) };
  delete row.password;
  const list = staffAccess.accessOf(KIND, row);
  const roleHere = staffAccess.roleIn(KIND, row, code);
  const can = rightsOver(req, row, code);
  // `countries` below is the list as the website reads it.
  delete row.access;
  return {
    ...row,
    role: roleHere || row.role,
    countries: list.map((a) => ({ code: a.countryCode, role: a.role })),
    other_countries: list.map((a) => a.countryCode).filter((c) => c !== code),
    can,
  };
}

/**
 * Checks a request to give someone a role or a market.
 * Returns { countryCode } (undefined = leave as it is) or { status, body }.
 *
 * Staff belong to the market of whoever adds them. Only a Super Admin may
 * name another market, or hand out the Super Admin and Country GM roles; a
 * Country GM always needs a market named for them.
 */
async function staffPlacement(req, { role, countryCode, creating }) {
  const superActor = bySuperAdmin(req);
  const wantedRole = role == null ? null : String(role).trim();
  const wantedCountry = normalizeCode(countryCode);
  const refuse = (message, code) => ({ status: 403, body: { message, code } });

  if (wantedRole && HEAD_OFFICE_ROLES.has(wantedRole) && !superActor) {
    return refuse(`Only a Super Admin can give the ${wantedRole} role`, "ROLE_NOT_ALLOWED");
  }
  if (wantedRole === COUNTRY_GM && !wantedCountry) {
    return {
      status: 400,
      body: { message: "A Country GM needs a country", code: "COUNTRY_REQUIRED" },
    };
  }
  if (wantedCountry) {
    if (!superActor && wantedCountry !== requireCountry(req).code) {
      return refuse("Only a Super Admin can place staff in another country", "COUNTRY_FORBIDDEN");
    }
    if (!(await getCountry(wantedCountry))) {
      return { status: 400, body: { message: "No such country", code: "COUNTRY_NOT_FOUND" } };
    }
    return { countryCode: wantedCountry };
  }
  return { countryCode: creating ? requireCountry(req).code : undefined };
}

function auditAccessChange(req, row, before, after) {
  recordAudit({
    req,
    action: "staff_access_change",
    entityType: "Admin",
    entityId: row._id,
    changes: {
      before: before.map((a) => ({ code: a.countryCode, role: a.role })),
      after: after.map((a) => ({ code: a.countryCode, role: a.role })),
    },
  }).catch(() => {});
}

// POST /api/admins/:id/upload-profile
async function uploadProfilePicture(req, res) {
  try {
    const adminId = req.params.id;
    if (!req.file) return res.status(400).json({ message: "No file uploaded" });

    if (!bySuperAdmin(req)) {
      const target = await Admin.findById(adminId).select("role countryCode access").lean();
      if (!target) return res.status(404).json({ message: "Admin not found" });
      const refused = protectionOf(target, requireCountry(req).code, {
        self: sameId(target._id, req.user?.id),
      });
      if (refused) return send(res, refused);
    }

    const ext = req.file.originalname.split(".").pop();
    const blobName = `admin-profile/${adminId}_${Date.now()}.${ext}`;
    const url = await uploadBufferToAzure(req.file.buffer, blobName, req.file.mimetype);

    const admin = await Admin.findByIdAndUpdate(
      adminId,
      { profilePicture: url },
      { new: true }
    );
    if (!admin) return res.status(404).json({ message: "Admin not found" });

    res.json({ profilePicture: url });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Upload failed", error: err.message });
  }
}

// GET /api/admins
async function getAdmins(req, res) {
  try {
    const { page = 1, limit = 10, search = "", role, status } = req.query;
    const code = requireCountry(req).code;

    // The logins that work in this country (home here, or on their list).
    // Super Admins are head office's: never listed here, for anyone.
    const and = [{ role: { $ne: SUPER_ADMIN } }, staffAccess.inCountryFilter(code)];

    if (search) {
      const pattern = { $regex: escapeRegex(String(search)), $options: "i" };
      and.push({ $or: [{ firstName: pattern }, { lastName: pattern }, { email: pattern }] });
    }

    // The role they hold in this country.
    if (role) and.push(adminsWithRoleIn(code, [String(role)]));

    // Add status filter (convert string to boolean)
    if (status !== undefined) {
      and.push({ isActive: status === "true" || status === true });
    }

    const query = { $and: and };
    const pageNo = Math.max(1, Number(page) || 1);
    const size = Math.max(0, Number(limit) || 0);
    const admins = await Admin.find(query)
      .skip((pageNo - 1) * size)
      .limit(size);
    const total = await Admin.countDocuments(query);
    res.json({ admins: admins.map((a) => staffRow(req, a, code)), total });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to fetch admins", error: err.message });
  }
}

// POST /api/admins
async function createAdmin(req, res) {
  try {
    const { firstName, lastName, role, email, phone, password } = req.body;

    // Check for missing required fields
    const requiredFields = ['firstName', 'lastName', 'role', 'email', 'phone', 'password'];
    const missingFields = [];

    requiredFields.forEach(field => {
      if (!req.body[field] || String(req.body[field]).trim() === '') {
        missingFields.push(field);
      }
    });

    if (missingFields.length > 0) {
      return res.status(400).json({
        message: `Missing required fields: ${missingFields.join(', ')}`,
        missingFields: missingFields,
        receivedFields: Object.keys(req.body)
      });
    }

    const superActor = bySuperAdmin(req);
    const wantedRole = String(role).trim();
    const placement = await staffPlacement(req, {
      role: wantedRole,
      countryCode: req.body.countryCode,
      creating: true,
    });
    if (placement.status) return res.status(placement.status).json(placement.body);
    if (!roleExists(wantedRole, { superActor })) {
      return res.status(400).json({ message: `"${wantedRole}" is not a role`, code: "ROLE_INVALID" });
    }

    // The row is stored lower-cased (below), so normalise once here and match
    // the duplicate check case-insensitively — otherwise "Ahmed@clicks.qa" and
    // "ahmed@clicks.qa" both get created and only one of them can ever sign in.
    const normalisedEmail = String(email).trim().toLowerCase();
    const exists = await Admin.findOne({
      email: new RegExp(`^${escapeRegex(normalisedEmail)}$`, "i"),
    });
    if (exists) {
      // Someone with a login already: putting them in another country as
      // well is done by head office, not by adding a second account.
      return res.status(409).json({
        code: "EMAIL_TAKEN",
        message:
          "This email already has a login. Adding an existing person to another country is done by head office.",
      });
    }

    const hashedPassword = hashPassword(String(password));

    // Create admin data
    const adminData = {
      firstName: String(firstName).trim(),
      lastName: String(lastName).trim(),
      role: wantedRole,
      email: normalisedEmail,
      phone: String(phone).trim(),
      password: hashedPassword,
      // The market of the admin who adds them, unless head office named one.
      countryCode: placement.countryCode
    };

    // Handle profile image if uploaded
    if (req.file) {
      try {
        const ext = req.file.originalname.split(".").pop();
        const blobName = `admin-profile/${Date.now()}_${firstName}_${lastName}.${ext}`;
        const profileImageUrl = await uploadBufferToAzure(req.file.buffer, blobName, req.file.mimetype);
        adminData.profilePicture = profileImageUrl;
      } catch (uploadError) {
        console.error('Profile image upload failed:', uploadError);
        // Continue without profile image - it's optional
      }
    }

    const admin = await Admin.create(adminData);

    // Remove password from response
    const adminResponse = admin.toObject();
    delete adminResponse.password;

    res.status(201).json({ admin: adminResponse });
  } catch (err) {
    if (err?.code === 11000) {
      return res.status(409).json({
        code: "EMAIL_TAKEN",
        message:
          "This email already has a login. Adding an existing person to another country is done by head office.",
      });
    }
    console.error('Create admin error:', err.message);
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to create admin", error: err.message });
  }
}

// GET /api/admins/:id
async function getAdminById(req, res) {
  try {
    const code = requireCountry(req).code;
    const admin = await Admin.findById(req.params.id);
    if (!admin) return res.status(404).json({ message: "Admin not found" });
    // Super Admins are not shown to a country's own staff (except themselves).
    if (
      !bySuperAdmin(req) &&
      !sameId(admin._id, req.user?.id) &&
      staffAccess.isGlobal(KIND, admin)
    ) {
      return res.status(404).json({ message: "Admin not found" });
    }
    res.json({ admin: staffRow(req, admin, code) });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to fetch admin", error: err.message });
  }
}

// PUT /api/admins/:id
async function updateAdmin(req, res) {
  try {
    const code = requireCountry(req).code;
    const superActor = bySuperAdmin(req);
    const target = await Admin.findById(req.params.id)
      .select("firstName lastName email phone role countryCode access isActive")
      .lean();
    if (!target) return res.status(404).json({ message: "Admin not found" });
    const self = sameId(target._id, req.user?.id);
    const s = standing(target, code);
    if (!superActor) {
      const refused = protectionOf(target, code, { self });
      if (refused) return send(res, refused);
    }

    const body = req.body || {};
    const $set = {};
    const $unset = {};
    const bad = (message, errCode = "FIELD_INVALID") =>
      res.status(400).json({ message, code: errCode });

    // Who they are: name, email, phone, password. Only what really changes
    // counts (the edit form sends every field back).
    let identityChanges = false;
    for (const key of ["firstName", "lastName"]) {
      if (body[key] === undefined) continue;
      const value = String(body[key] ?? "").trim();
      if (!value) return bad(`${key} cannot be empty`, "FIELD_REQUIRED");
      if (value !== String(target[key] || "")) {
        $set[key] = value;
        identityChanges = true;
      }
    }
    if (body.email !== undefined) {
      const email = String(body.email ?? "").trim().toLowerCase();
      if (!email) return bad("email cannot be empty", "FIELD_REQUIRED");
      if (email !== String(target.email || "").toLowerCase()) {
        $set.email = email;
        identityChanges = true;
      }
    }
    if (body.phone !== undefined) {
      const phone = String(body.phone ?? "").trim();
      if (!phone) return bad("phone cannot be empty", "FIELD_REQUIRED");
      if (phone.replace(/\s+/g, "") !== String(target.phone || "").replace(/\s+/g, "")) {
        $set.phone = phone;
        identityChanges = true;
      }
    }
    if (body.password) {
      $set.password = hashPassword(String(body.password));
      identityChanges = true;
    }
    if (typeof body.profilePicture === "string") $set.profilePicture = body.profilePicture;

    let statusChanges = false;
    if (body.isActive !== undefined) {
      if (typeof body.isActive !== "boolean") return bad("isActive must be true or false");
      if (body.isActive !== (target.isActive !== false)) {
        $set.isActive = body.isActive;
        statusChanges = true;
      }
    }

    if ((identityChanges || statusChanges) && s.multi && !superActor) {
      return send(res, headOfficeOnly());
    }

    // Role and country.
    const askedRole =
      body.role === undefined || body.role === null || body.role === ""
        ? null
        : String(body.role).trim();
    const roleChanging = askedRole !== null && askedRole !== s.roleHere;
    const askedCountry = body.countryCode === undefined ? null : normalizeCode(body.countryCode);
    const home = s.list[0]?.countryCode || countryCodeOf(target);
    if (!superActor && askedCountry && askedCountry !== code) {
      return res.status(403).json({
        message: "Only a Super Admin can place staff in another country",
        code: "COUNTRY_FORBIDDEN",
      });
    }
    // Only head office moves someone, and someone with several countries is
    // moved from head office's People page, where the whole list is set.
    const moving = superActor && Boolean(askedCountry) && askedCountry !== home;
    if (moving && s.multi) {
      return res.status(400).json({
        message: "This person works in several countries. Change their countries in head office.",
        code: "ACCESS_IN_HEAD_OFFICE",
      });
    }

    let accessBefore = null;
    let accessAfter = null;
    if (roleChanging || moving) {
      const placement = await staffPlacement(req, {
        // An unchanged role is not being "given": only a new one is checked.
        role: roleChanging ? askedRole : null,
        countryCode: moving
          ? askedCountry
          : roleChanging && askedRole === COUNTRY_GM
            ? home
            : undefined,
        creating: false,
      });
      if (placement.status) return res.status(placement.status).json(placement.body);
      if (roleChanging && !roleExists(askedRole, { superActor })) {
        return bad(`"${askedRole}" is not a role`, "ROLE_INVALID");
      }

      const nextRole = roleChanging ? askedRole : s.roleHere;
      if (nextRole === SUPER_ADMIN) {
        // Head office: above countries, no list.
        $set.role = SUPER_ADMIN;
        if (moving) $set.countryCode = askedCountry;
        if (hasList(target)) $unset.access = 1;
      } else if (s.global || !hasList(target)) {
        // One country and no list (every older row): the row's own fields.
        $set.role = nextRole;
        if (moving) $set.countryCode = askedCountry;
      } else {
        // A list: only this country's entry changes; countryCode and role
        // follow its first entry.
        accessBefore = s.list;
        accessAfter = s.list.map((a) =>
          a.countryCode === code
            ? { countryCode: moving ? askedCountry : a.countryCode, role: nextRole }
            : a
        );
        staffAccess.applyAccess(KIND, $set, accessAfter);
      }
    }

    if (!Object.keys($set).length && !Object.keys($unset).length) {
      const unchanged = await Admin.findById(target._id);
      return res.json({ admin: staffRow(req, unchanged, code) });
    }
    const ops = {};
    if (Object.keys($set).length) ops.$set = $set;
    if (Object.keys($unset).length) ops.$unset = $unset;
    const admin = await Admin.findByIdAndUpdate(target._id, ops, { new: true });
    if (!admin) return res.status(404).json({ message: "Admin not found" });
    if (accessAfter) auditAccessChange(req, admin, accessBefore, accessAfter);
    res.json({ admin: staffRow(req, admin, code) });
  } catch (err) {
    if (err?.code === 11000) {
      return res.status(409).json({ code: "EMAIL_TAKEN", message: "Another login already uses this email" });
    }
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to update admin", error: err.message });
  }
}

// DELETE /api/admins/:id
async function deleteAdmin(req, res) {
  try {
    const code = requireCountry(req).code;
    const target = await Admin.findById(req.params.id).select("role countryCode access").lean();
    if (!target) return res.status(404).json({ message: "Admin not found" });
    if (!bySuperAdmin(req)) {
      const refused = protectionOf(target, code);
      if (refused) return send(res, refused);
    }
    const s = standing(target, code);
    if (s.multi) {
      // They also work elsewhere: this country is taken off their list, and
      // the other countries keep them. Their next request here is refused.
      const after = s.list.filter((a) => a.countryCode !== code);
      const $set = staffAccess.applyAccess(KIND, {}, after);
      await Admin.updateOne({ _id: target._id }, { $set });
      auditAccessChange(req, target, s.list, after);
      return res.json({ message: `Removed from ${code}`, removed_from: code });
    }
    const admin = await Admin.findByIdAndDelete(target._id);
    if (!admin) return res.status(404).json({ message: "Admin not found" });
    res.json({ message: "Admin deleted" });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to delete admin", error: err.message });
  }
}

// PUT /api/admins/:id/status
async function toggleAdminStatus(req, res) {
  try {
    const { isActive } = req.body;
    if (typeof isActive !== 'boolean') {
      return res.status(400).json({ message: "isActive must be a boolean value" });
    }

    const code = requireCountry(req).code;
    const target = await Admin.findById(req.params.id).select("role countryCode access").lean();
    if (!target) return res.status(404).json({ message: "Admin not found" });
    if (!bySuperAdmin(req)) {
      const refused = protectionOf(target, code);
      if (refused) return send(res, refused);
      // Switching off a login switches it off in every country it works in.
      if (standing(target, code).multi) return send(res, headOfficeOnly());
    }

    const admin = await Admin.findByIdAndUpdate(
      target._id,
      { isActive },
      { new: true }
    );

    if (!admin) return res.status(404).json({ message: "Admin not found" });

    res.json({
      message: `Admin ${isActive ? 'activated' : 'deactivated'} successfully`,
      admin: staffRow(req, admin, code)
    });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to toggle admin status", error: err.message });
  }
}

module.exports = {
  uploadProfilePicture,
  getAdmins,
  createAdmin,
  getAdminById,
  updateAdmin,
  deleteAdmin,
  toggleAdminStatus
};
