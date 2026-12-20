/**
 * Finance logins, managed from the admin site's Finance Users page by full
 * admins (/api/finance-users).
 *
 * A country's admins add, edit and switch off the finance logins of the
 * country they are working in, and only that country. A login may keep the
 * books of several countries (head office sets that): here its role is
 * changed for this country alone, and its name, phone, password and switching
 * it off are head office's (services/staffLoginRules.js). A Super Admin
 * working inside a country may do all of it.
 */
const FinanceUser = require("../models/FinanceUser");
const { hashPassword } = require("../utils/authUtils");
const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");
const rules = require("../services/staffLoginRules");

const KIND = "finance";

/** What this admin may do to a finance login, in the country they work in. */
function canFor(req, user) {
  const boss = rules.isSuperAdmin(req);
  const sole = rules.onlyHere(KIND, user, rules.hereOf(req));
  return { edit: true, password: boss || sole, remove: false, switch_off: boss || sole };
}

/** A finance login as the page shows it: its role is the one in this country. */
function shown(req, user) {
  return rules.countryFields(KIND, user, rules.hereOf(req), canFor(req, user));
}

function answerRefusal(res, err) {
  return res.status(err.status).json({ code: err.code, message: err.message });
}

async function listFinanceUsers(req, res) {
  try {
    // The request is inside its country: the logins that work there, home
    // there or with the country on their list.
    const users = await FinanceUser.find()
      .select("-password")
      .sort({ createdAt: -1 })
      .lean();
    res.json({
      users: users.map((user) => {
        const row = { ...user, ...shown(req, user) };
        // `countries` says the same, in the pages' words.
        delete row.access;
        return row;
      }),
    });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to list finance users", error: err.message });
  }
}

async function createFinanceUser(req, res) {
  try {
    const { name, email, phone, password, role } = req.body;
    if (!name || !email || !password) {
      return res.status(400).json({ message: "name, email, and password are required" });
    }

    // An email signs in to one finance account, in whichever market it is.
    const exists = await require("../../../clicks-shared/utils/countryContext").runUnscoped(() =>
      FinanceUser.findOne({ email: String(email).trim().toLowerCase() })
    );
    if (exists) {
      return res.status(409).json({
        code: "EMAIL_TAKEN",
        message:
          "A finance login with that email already exists. Adding an existing person to another country is done by head office.",
      });
    }

    // The finance user keeps the books of the country they are made in:
    // the admin's own. Head office may name the country instead.
    let placed = {};
    if (req.body.countryCode != null && req.body.countryCode !== "") {
      const registry = require("../../../clicks-shared/services/countryRegistry");
      const code = registry.normalizeCode(req.body.countryCode);
      if (!rules.isSuperAdmin(req) && code !== req.country?.code) {
        return res.status(403).json({
          message: "Only a Super Admin can place finance users in another country",
          code: "COUNTRY_FORBIDDEN",
        });
      }
      if (!code || !(await registry.getCountry(code))) {
        return res.status(400).json({ message: "No such country", code: "COUNTRY_NOT_FOUND" });
      }
      placed = { countryCode: code };
    }

    const user = await FinanceUser.create({
      ...placed,
      name: String(name).trim(),
      email: String(email).trim().toLowerCase(),
      phone: phone || "",
      password: hashPassword(password),
      role: role === "admin" ? "admin" : "operator",
      isActive: true,
    });

    res.status(201).json({
      message: "Finance user created",
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        role: user.role,
        isActive: user.isActive,
        ...shown(req, user),
      },
    });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to create finance user", error: err.message });
  }
}

async function updateFinanceUser(req, res) {
  try {
    const { name, phone, role, isActive } = req.body;
    // Found only when the login works in this request's country.
    const user = await FinanceUser.findById(req.params.id);
    const here = rules.hereOf(req);
    if (!user || !rules.worksIn(KIND, user, here)) {
      return res.status(404).json({ message: "Finance user not found" });
    }

    const nextName = name != null ? String(name).trim() : null;
    const nextPhone = phone != null ? String(phone).trim() : null;
    const renames = nextName !== null && nextName !== user.name;
    const rephones = nextPhone !== null && nextPhone !== (user.phone || "");
    const switches = typeof isActive === "boolean" && isActive !== user.isActive;
    // Who the person is, and whether they can sign in at all, is head
    // office's when they also keep another country's books.
    if ((renames || rephones || switches) && !rules.isSuperAdmin(req) && !rules.onlyHere(KIND, user, here)) {
      return answerRefusal(res, rules.headOfficeOnly());
    }

    if (renames) user.name = nextName;
    if (rephones) user.phone = nextPhone;
    // The role in this country only; the person's other countries keep theirs.
    if (role === "admin" || role === "operator") rules.setRoleIn(KIND, user, here, role);
    if (switches) user.isActive = isActive;
    await user.save();

    res.json({
      message: "Finance user updated",
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        role: user.role,
        isActive: user.isActive,
        ...shown(req, user),
      },
    });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to update finance user", error: err.message });
  }
}

async function resetFinanceUserPassword(req, res) {
  try {
    const { password } = req.body;
    if (!password || String(password).length < 6) {
      return res.status(400).json({ message: "Password must be at least 6 characters" });
    }

    const user = await FinanceUser.findById(req.params.id);
    const here = rules.hereOf(req);
    if (!user || !rules.worksIn(KIND, user, here)) {
      return res.status(404).json({ message: "Finance user not found" });
    }
    if (!rules.isSuperAdmin(req) && !rules.onlyHere(KIND, user, here)) {
      return answerRefusal(res, rules.headOfficeOnly());
    }

    user.password = hashPassword(password);
    // Ends every sign-in made with the old password, on the website and on phones.
    user.sessionVersion = (Number(user.sessionVersion) || 0) + 1;
    await user.save();

    res.json({ message: "Password reset successfully" });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to reset password", error: err.message });
  }
}

module.exports = {
  listFinanceUsers,
  createFinanceUser,
  updateFinanceUser,
  resetFinanceUserPassword,
};
