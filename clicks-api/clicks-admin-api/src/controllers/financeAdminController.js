const FinanceUser = require("../models/FinanceUser");
const { hashPassword } = require("../utils/authUtils");
const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");

async function listFinanceUsers(req, res) {
  try {
    const users = await FinanceUser.find()
      .select("-password")
      .sort({ createdAt: -1 })
      .lean();
    res.json({ users });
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
      return res.status(409).json({ message: "Email already in use" });
    }

    // The finance user keeps the books of the country they are made in:
    // the admin's own. Head office may name the country instead.
    let placed = {};
    if (req.body.countryCode != null && req.body.countryCode !== "") {
      const registry = require("../../../clicks-shared/services/countryRegistry");
      const code = registry.normalizeCode(req.body.countryCode);
      if (req.user?.role !== "Super Admin" && code !== req.country?.code) {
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
    const user = await FinanceUser.findById(req.params.id);
    if (!user) {
      return res.status(404).json({ message: "Finance user not found" });
    }

    if (name != null) user.name = String(name).trim();
    if (phone != null) user.phone = phone;
    if (role === "admin" || role === "operator") user.role = role;
    if (typeof isActive === "boolean") user.isActive = isActive;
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
    if (!user) {
      return res.status(404).json({ message: "Finance user not found" });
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
