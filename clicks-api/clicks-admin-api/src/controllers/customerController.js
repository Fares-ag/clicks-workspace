const Customer = require("../models/Customer");
const { cachedCount } = require("../../../clicks-shared/utils/cachedCount");
const { capAdminLimit } = require("../../../clicks-shared/utils/adminListLimit");
const {
  digitsOnly,
  normalizeSearchName,
} = require("../../../clicks-shared/utils/searchFields");
const { escapeRegex } = require("../../../clicks-shared/utils/escapeRegex");
const { str, normaliseEmail } = require("../../../clicks-shared/utils/coerce");
const { FULL_ACCESS } = require("../middleware/rbac");
const { recordAudit } = require("../utils/auditLog");
const { postToTechApi } = require("../utils/techApiNotify");
const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");
const { publicEmail } = require("../../../clicks-shared/utils/staffAccount");
const {
  customersOfMarket,
  requireCountry,
} = require("../../../clicks-shared/services/countryRegistry");

// A staff-made account without an email carries a placeholder; show it as empty.
function withPublicEmail(customer) {
  if (!customer) return customer;
  const plain = typeof customer.toObject === "function" ? customer.toObject() : customer;
  return { ...plain, email: publicEmail(plain.email) };
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * The search box on the Clients page. Every branch reads an indexed field,
 * so the list stays quick.
 *   A phone number in any shape ("5512 3456", "+974 5512", "00974-5512..."):
 *     its digits against search_phone (the number's last 8 digits), with and
 *     without this market's calling code in front.
 *   A client id ("OC-123").
 *   Anything else: the start of any word of the name (so a surname works
 *   too), or the start of the email.
 */
function customerSearchFilter(term, callingCode) {
  if (/^oc-?\d+$/i.test(term)) {
    return { client_id: new RegExp(`^OC-${escapeRegex(term.replace(/^oc-?/i, ""))}`) };
  }
  let digits = term.replace(/\D/g, "");
  const phoneLike = digits.length >= 4 && /^[\d\s()+.-]+$/.test(term);
  if (phoneLike) {
    if (digits.startsWith("00")) digits = digits.slice(2);
    const prefixes = new Set([digitsOnly(digits)]);
    const code = String(callingCode || "").replace(/\D/g, "");
    if (code && digits.startsWith(code) && digits.length - code.length >= 4) {
      prefixes.add(digitsOnly(digits.slice(code.length)));
    }
    return {
      $or: [...prefixes].map((p) => ({ search_phone: new RegExp(`^${escapeRegex(p)}`) })),
    };
  }
  return {
    $or: [
      { search_name: new RegExp(`(^|\\s)${escapeRegex(normalizeSearchName(term))}`) },
      { email: new RegExp(`^${escapeRegex(term.toLowerCase())}`) },
    ],
  };
}

// GET /api/customers?search=&status=Active|Inactive&page=&limit=
async function getCustomers(req, res) {
  try {
    const { page = 1, limit = 10, search = "" } = req.query;
    const pageNum = Math.max(1, Number.parseInt(page, 10) || 1);
    const limitNum = capAdminLimit(limit, 10, 100);
    const term = str(search, { maxLength: 64 }).trim();
    const status = str(req.query.status, { maxLength: 16 });
    if (status && status !== "all" && !["Active", "Inactive"].includes(status)) {
      return res.status(400).json({ message: "Invalid status", code: "INVALID_STATUS" });
    }
    let query = {};

    if (term) query = customerSearchFilter(term, req.country?.callingCode);
    if (status && status !== "all") query.status = status;

    // This market's customers: signed up here, or last used the service here.
    query = customersOfMarket(query, requireCountry(req).code);

    const customers = await Customer.find(query)
      .select("-password")
      .skip((pageNum - 1) * limitNum)
      .limit(limitNum)
      .sort({ createdAt: -1 })
      .lean();

    const total = await cachedCount(Customer, query, {
      ttlMs: 15000,
      key: `customers:${req.country.code}:${status || "all"}:${term}`,
    });
    res.json({ customers: customers.map(withPublicEmail), total });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to fetch customers", error: err.message });
  }
}

// GET /api/customers/:id
async function getCustomerById(req, res) {
  try {
    const customer = await Customer.findById(req.params.id).select("-password");
    if (!customer) return res.status(404).json({ message: "Customer not found" });
    res.json({ customer: withPublicEmail(customer) });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to fetch customer", error: err.message });
  }
}

/**
 * Tell the customer/tech API to drop this customer's live sockets (scenario
 * 14). Same internal-notify pattern as SOS outcomes; never blocks the admin
 * action — REST calls are already refused by the status check.
 */
function disconnectCustomerSockets(customerId) {
  return postToTechApi("/api/customers/internal/disconnect", {
    customer_id: String(customerId),
  });
}

// PUT /api/customers/:id
async function updateCustomer(req, res) {
  try {
    const first_name = str(req.body.first_name, { maxLength: 80 }).trim();
    const last_name = str(req.body.last_name, { maxLength: 80 }).trim();
    const email = normaliseEmail(req.body.email);
    const status = str(req.body.status, { maxLength: 16 });
    const update = {};

    if (first_name) update.first_name = first_name;
    if (last_name) update.last_name = last_name;
    // Optional: a customer made by staff or from a call may have no email,
    // and leaving the box empty keeps whatever is stored.
    if (email) {
      if (!EMAIL_RE.test(email)) {
        return res.status(400).json({ message: "Invalid email address", code: "INVALID_EMAIL" });
      }
      update.email = email;
    }
    if (status) {
      if (!["Active", "Inactive"].includes(status)) {
        return res.status(400).json({ message: "Invalid status", code: "INVALID_STATUS" });
      }
      // Blocking a customer stops their app, SOS and bookings: full admins only.
      if (!FULL_ACCESS.has(req.user?.role)) {
        return res.status(403).json({
          message: "Only an administrator can block or unblock a customer",
          code: "CUSTOMER_STATUS_FORBIDDEN",
        });
      }
      update.status = status;
    }

    const before = await Customer.findById(req.params.id)
      .select("status first_name last_name name_pending")
      .lean();
    if (!before) return res.status(404).json({ message: "Customer not found" });
    // The list's name search reads search_name, which only a save() refreshes.
    if (update.first_name || update.last_name) {
      update.search_name = normalizeSearchName(
        `${update.first_name || before.first_name || ""} ${update.last_name || before.last_name || ""}`
      );
    }

    // The office entered the real name of someone who signed up with only a
    // number: their app stops asking for it.
    if (
      before.name_pending &&
      ((update.first_name && update.first_name !== before.first_name) ||
        (update.last_name && update.last_name !== before.last_name))
    ) {
      update.name_pending = false;
    }

    const customer = await Customer.findByIdAndUpdate(
      req.params.id,
      update,
      { new: true, runValidators: true }
    ).select("-password");

    if (!customer) return res.status(404).json({ message: "Customer not found" });
    if (update.status && update.status !== before.status) {
      await recordAudit({
        req,
        action: update.status === "Inactive" ? "customer.block" : "customer.unblock",
        entityType: "Customer",
        entityId: customer._id,
        changes: { status: { from: before.status, to: update.status } },
      });
      if (update.status === "Inactive") await disconnectCustomerSockets(customer._id);
    }
    res.json({ customer: withPublicEmail(customer) });
  } catch (err) {
    if (err?.code === 11000) {
      return res
        .status(409)
        // Only the email can change here, so it is the email that is taken.
        .json({ message: "That email is already used by another customer", code: "DUPLICATE_CUSTOMER" });
    }
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to update customer", error: err.message });
  }
}

// DELETE /api/customers/:id
async function deleteCustomer(req, res) {
  try {
    const customer = await Customer.findByIdAndDelete(req.params.id);
    if (!customer) return res.status(404).json({ message: "Customer not found" });
    await disconnectCustomerSockets(customer._id);
    res.json({ message: "Customer deleted" });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to delete customer", error: err.message });
  }
}

module.exports = {
  getCustomers,
  getCustomerById,
  updateCustomer,
  deleteCustomer
};
