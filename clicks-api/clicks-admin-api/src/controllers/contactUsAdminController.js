/**
 * Contact Us / support tickets for ops (scenario 100).
 *
 * Before this the admin API had no contact-us endpoint at all: customer
 * complaints were saved and nobody at Clicks could read them.
 */
const { postToTechApi } = require("../utils/techApiNotify");
const ContactUs = require("../../../clicks-shared/models/ContactUs");
const Customer = require("../../../clicks-shared/models/Customer");
const Admin = require("../../../clicks-shared/models/Admin");
const {
  CONTACT_US_CATEGORIES,
  CONTACT_US_CATEGORY_CODES,
  CONTACT_US_STATUSES,
  categoryCodeFor,
} = require("../../../clicks-shared/constants/contactUsCategories");
const { publicEmail } = require("../../../clicks-shared/utils/staffAccount");
const { str, objectId } = require("../../../clicks-shared/utils/coerce");
const { capAdminLimit } = require("../../../clicks-shared/utils/adminListLimit");
const { escapeRegex } = require("../../../clicks-shared/utils/escapeRegex");
const { recordAudit } = require("../utils/auditLog");
const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");
const emailService = require("../utils/emailService");
const { SUPPORT_TICKET_ACCESS } = require("../middleware/rbac");
const { requireCountry } = require("../../../clicks-shared/services/countryRegistry");
const {
  ADMIN_ACCESS_FIELDS,
  adminsWithRoleIn,
  adminRoleHere,
} = require("../../../clicks-shared/services/adminCountryStaff");

function adminName(admin) {
  return admin ? `${admin.firstName || ""} ${admin.lastName || ""}`.trim() : "";
}

function serialize(row) {
  const customer = row.customer_id && typeof row.customer_id === "object" ? row.customer_id : null;
  const category = row.category || categoryCodeFor(row.issue);
  // assigned_to is populated with the admin's name on the staff screens.
  const assignee =
    row.assigned_to && typeof row.assigned_to === "object" && row.assigned_to.firstName !== undefined
      ? row.assigned_to
      : null;
  return {
    _id: row._id,
    id: row._id,
    ticket_number: row.ticket_number || null,
    category,
    category_label: CONTACT_US_CATEGORIES[category]?.en || row.issue,
    issue: row.issue,
    description: row.description,
    status: row.status,
    job_id: row.job_id || null,
    assigned_to: assignee ? assignee._id : row.assigned_to || null,
    assigned_to_name: assignee ? adminName(assignee) : "",
    // A website visitor has no app account: app replies and pushes cannot reach them.
    has_app_account: Boolean(row.customer_id),
    customer: customer
      ? {
          id: customer._id,
          name: `${customer.first_name || ""} ${customer.last_name || ""}`.trim(),
          phone_number: customer.phone_number,
          email: publicEmail(customer.email),
          client_id: customer.client_id,
        }
      : row.guest_email
        ? {
            id: null,
            name: row.guest_name || "",
            phone_number: row.guest_phone || "",
            email: row.guest_email,
            client_id: null,
          }
        : null,
    customer_id: customer ? customer._id : row.customer_id,
    guest_name: row.guest_name || "",
    guest_email: row.guest_email || "",
    guest_phone: row.guest_phone || "",
    source: row.source || "app",
    replies: row.replies || [],
    reply_count: (row.replies || []).length,
    internal_notes: row.internal_notes || [],
    last_reply_at: row.last_reply_at || null,
    resolved_at: row.resolved_at || null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

const CUSTOMER_FIELDS = "first_name last_name phone_number email client_id";
const ASSIGNEE_FIELDS = "firstName lastName";

/** One ticket as the staff screens show it, or null. */
function loadTicket(id) {
  return ContactUs.findById(id)
    .populate("customer_id", CUSTOMER_FIELDS)
    .populate("assigned_to", ASSIGNEE_FIELDS)
    .lean();
}

/**
 * Tell the customer app about a reply or status change. Only for a ticket
 * that belongs to an app account: a website visitor has none, and the
 * notifier must never be called for a null customer.
 */
function notifyCustomer(ticket, kind, message) {
  if (!ticket.customer_id) return Promise.resolve(false);
  return postToTechApi("/api/contact-us/internal/notify", {
    ticket_id: String(ticket._id),
    kind,
    message,
  });
}

/**
 * Where the stored values come from: the customer app saves "app" (or, on
 * old rows, nothing); the website forms save "website".
 */
const SOURCE_FILTERS = {
  app: { $or: [{ source: "app" }, { source: { $in: [null, ""] } }] },
  website: { source: { $nin: ["app", null, ""] } },
};

const NO_EMAIL_WARNING =
  "Saved, but this customer has no app account and email is not set up, so call them";
const EMAIL_FAILED_WARNING =
  "Saved, but the email to this customer could not be sent, so call them";
const NO_CONTACT_WARNING =
  "Saved, but this customer has no app account and no email, so call them";

/**
 * Send a staff reply to a website visitor (no app account) by email.
 * Returns how it went: { channel: "email" } or { channel: "none", warning }.
 * Never throws: the reply is already saved.
 */
async function deliverGuestReply(ticket, message) {
  if (!ticket.guest_email) return { channel: "none", warning: NO_CONTACT_WARNING };
  if (!emailService.isEmailConfigured()) return { channel: "none", warning: NO_EMAIL_WARNING };
  try {
    await emailService.sendTicketReplyEmail({
      to: ticket.guest_email,
      name: ticket.guest_name,
      ticketNumber: ticket.ticket_number,
      issue: ticket.issue,
      message,
    });
    return { channel: "email" };
  } catch (err) {
    console.error("[contact-us] reply email failed:", err.message);
    return { channel: "none", warning: EMAIL_FAILED_WARNING };
  }
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// POST /api/contact-us/public  { name, email, phone?, issue|topic, description|message }
async function createPublicContact(req, res) {
  try {
    // Honeypot: bots fill hidden "company". Accept and drop.
    if (str(req.body?.company, { maxLength: 200 }).trim()) {
      return res.status(201).json({ message: "Message sent" });
    }

    const name = str(req.body?.name, { maxLength: 120 }).trim();
    const email = str(req.body?.email, { maxLength: 200 }).trim().toLowerCase();
    const phone = str(req.body?.phone, { maxLength: 32 }).trim();
    const issue = (
      str(req.body?.issue, { maxLength: 200 }) ||
      str(req.body?.topic, { maxLength: 200 })
    ).trim();
    const description = (
      str(req.body?.description, { maxLength: 4000 }) ||
      str(req.body?.message, { maxLength: 4000 })
    ).trim();

    if (!name || !email || !description) {
      return res.status(400).json({
        error: "Name, email and message are required",
        code: "CONTACT_US_FIELDS_REQUIRED",
      });
    }
    if (!EMAIL_RE.test(email)) {
      return res.status(400).json({ error: "Invalid email address", code: "INVALID_EMAIL" });
    }
    if (description.length < 10) {
      return res.status(400).json({
        error: "Please add at least 10 characters",
        code: "CONTACT_US_MESSAGE_SHORT",
      });
    }

    const category = categoryCodeFor(issue);
    const contactUs = await ContactUs.create({
      // A message from the website has no pin: it goes to the default market.
      countryCode: require("../../../clicks-shared/services/countryRegistry").requireCountry(req).code,
      customer_id: null,
      guest_name: name,
      guest_email: email,
      guest_phone: phone,
      source: str(req.body?.source, { maxLength: 32 }).trim() || "website",
      category,
      issue: issue || CONTACT_US_CATEGORIES[category]?.en || "General Inquiry",
      description,
    });

    emailService.sendWebsiteContactEmail({
      name,
      email,
      phone,
      issue: contactUs.issue,
      description,
      ticketNumber: contactUs.ticket_number,
    }).catch((err) => console.error("[contact-us/public] email failed:", err.message));

    return res.status(201).json({
      message: "Message sent",
      ticket_number: contactUs.ticket_number,
    });
  } catch (err) {
    console.error("createPublicContact failed:", err.message);
    captureHandledError(err, req);
    return res.status(500).json({ error: "Failed to send message" });
  }
}

// GET /api/contact-us?status=&category=&source=&search=&page=&limit=
async function listTickets(req, res) {
  try {
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = capAdminLimit(req.query.limit, 20, 100);
    const filter = {};
    const source = str(req.query.source, { maxLength: 32 });
    if (source && source !== "all") {
      if (!SOURCE_FILTERS[source]) {
        return res.status(400).json({ message: "Invalid source", code: "INVALID_SOURCE" });
      }
      // In $and, so it cannot clash with the search's own $or.
      filter.$and = [SOURCE_FILTERS[source]];
    }
    const status = str(req.query.status, { maxLength: 32 });
    if (status && status !== "all") {
      if (!CONTACT_US_STATUSES.includes(status)) {
        return res.status(400).json({ message: "Invalid status", code: "INVALID_STATUS" });
      }
      filter.status = status;
    }
    const category = str(req.query.category, { maxLength: 64 });
    if (category && category !== "all") {
      if (!CONTACT_US_CATEGORY_CODES.includes(category)) {
        return res.status(400).json({ message: "Invalid category", code: "INVALID_CATEGORY" });
      }
      filter.category = category;
    }
    const search = str(req.query.search, { maxLength: 64 }).trim();
    if (search) {
      const escaped = escapeRegex(search);
      const or = [
        { ticket_number: new RegExp(`^${escapeRegex(search.toUpperCase())}`) },
        { guest_email: new RegExp(escaped, "i") },
        { guest_name: new RegExp(escaped, "i") },
      ];
      const digits = search.replace(/\D/g, "");
      if (digits.length >= 4) {
        const customers = await Customer.find({ search_phone: new RegExp(`^${digits}|${digits}$`) })
          .select("_id")
          .limit(50)
          .lean();
        if (customers.length) or.push({ customer_id: { $in: customers.map((c) => c._id) } });
        // A website visitor's number is kept as typed, spaces and all.
        or.push({ guest_phone: new RegExp(digits.split("").join("\\D*")) });
      } else {
        // An app customer's name (the ticket itself only holds the account id).
        const customers = await Customer.find({
          search_name: new RegExp(`^${escapeRegex(search.toLowerCase())}`),
        })
          .select("_id")
          .limit(50)
          .lean();
        if (customers.length) or.push({ customer_id: { $in: customers.map((c) => c._id) } });
      }
      filter.$or = or;
    }

    const [rows, total] = await Promise.all([
      ContactUs.find(filter)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .populate("customer_id", CUSTOMER_FIELDS)
        .populate("assigned_to", ASSIGNEE_FIELDS)
        .lean(),
      ContactUs.countDocuments(filter),
    ]);
    res.json({ tickets: rows.map(serialize), total, page, limit });
  } catch (err) {
    console.error("listTickets failed:", err.message);
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to fetch support tickets" });
  }
}

// GET /api/contact-us/:id
async function getTicket(req, res) {
  try {
    const id = objectId(req.params.id);
    if (!id) return res.status(404).json({ message: "Ticket not found" });
    const row = await loadTicket(id);
    if (!row) return res.status(404).json({ message: "Ticket not found" });
    res.json({ ticket: serialize(row) });
  } catch (err) {
    console.error("getTicket failed:", err.message);
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to fetch support ticket" });
  }
}

// PATCH /api/contact-us/:id  { status?, assigned_to? }
async function updateTicket(req, res) {
  try {
    const id = objectId(req.params.id);
    if (!id) return res.status(404).json({ message: "Ticket not found" });
    const ticket = await ContactUs.findById(id);
    if (!ticket) return res.status(404).json({ message: "Ticket not found" });

    const changes = {};
    if (req.body?.status !== undefined) {
      const status = str(req.body.status, { maxLength: 32 });
      if (!CONTACT_US_STATUSES.includes(status)) {
        return res.status(400).json({ message: "Invalid status", code: "INVALID_STATUS" });
      }
      if (status !== ticket.status) {
        changes.status = { from: ticket.status, to: status };
        ticket.status = status;
        ticket.resolved_at = ["resolved", "closed"].includes(status) ? new Date() : null;
      }
    }
    if (req.body?.assigned_to !== undefined) {
      const raw = req.body.assigned_to;
      const assignee = raw === null || raw === "" ? null : objectId(raw);
      if (raw !== null && raw !== "" && !assignee) {
        return res.status(400).json({ message: "Invalid assignee", code: "INVALID_ASSIGNEE" });
      }
      // Someone who can work tickets: yourself, or active staff of this market
      // (with a ticket role in this market: someone in several countries may
      // hold another role elsewhere).
      if (assignee) {
        const isMe = String(assignee) === String(req.user.id);
        const person = await Admin.findOne({ _id: assignee, isActive: true })
          .select(ADMIN_ACCESS_FIELDS)
          .lean();
        const roleHere = isMe
          ? req.user.role
          : adminRoleHere(person, requireCountry(req).code);
        const allowed = Boolean(person) && SUPPORT_TICKET_ACCESS.has(roleHere);
        if (!allowed) {
          return res.status(400).json({
            message: "That person cannot be given support tickets",
            code: "INVALID_ASSIGNEE",
          });
        }
      }
      if (String(ticket.assigned_to || "") !== String(assignee || "")) {
        changes.assigned_to = { from: ticket.assigned_to, to: assignee };
        ticket.assigned_to = assignee;
      }
    }
    if (!Object.keys(changes).length) {
      return res.status(400).json({ message: "Nothing to update", code: "NOTHING_TO_UPDATE" });
    }
    await ticket.save();
    await recordAudit({
      req,
      action: "contact_us.update",
      entityType: "ContactUs",
      entityId: ticket._id,
      changes,
    });
    if (changes.status) await notifyCustomer(ticket, "status");
    const row = await loadTicket(id);
    res.json({ ticket: serialize(row) });
  } catch (err) {
    console.error("updateTicket failed:", err.message);
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to update support ticket" });
  }
}

// POST /api/contact-us/:id/replies  { message, status? }
async function addReply(req, res) {
  try {
    const id = objectId(req.params.id);
    if (!id) return res.status(404).json({ message: "Ticket not found" });
    const message = str(req.body?.message, { maxLength: 4000 }).trim();
    if (!message) {
      return res.status(400).json({ message: "Reply message is required", code: "REPLY_REQUIRED" });
    }
    const ticket = await ContactUs.findById(id);
    if (!ticket) return res.status(404).json({ message: "Ticket not found" });

    const admin = await Admin.findById(req.user.id).select("firstName lastName").lean();
    const now = new Date();
    ticket.replies.push({
      author_type: "admin",
      author_id: req.user.id,
      author_name: adminName(admin),
      message,
      created_at: now,
    });
    ticket.last_reply_at = now;
    if (ticket.status === "pending") ticket.status = "in_progress";
    const status = str(req.body?.status, { maxLength: 32 });
    if (status && CONTACT_US_STATUSES.includes(status)) {
      ticket.status = status;
      ticket.resolved_at = ["resolved", "closed"].includes(status) ? now : null;
    }
    await ticket.save();
    await recordAudit({
      req,
      action: "contact_us.reply",
      entityType: "ContactUs",
      entityId: ticket._id,
      changes: { reply: { to: message.slice(0, 500) }, status: { to: ticket.status } },
    });
    // An app customer hears it in the app; a website visitor only by email.
    let delivery;
    if (ticket.customer_id) {
      await notifyCustomer(ticket, "reply", message);
      delivery = { channel: "app" };
    } else {
      delivery = await deliverGuestReply(ticket, message);
    }
    const row = await loadTicket(id);
    res.status(201).json({
      ticket: serialize(row),
      delivery,
      ...(delivery.warning ? { warning: delivery.warning } : {}),
    });
  } catch (err) {
    console.error("addReply failed:", err.message);
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to add reply" });
  }
}

// POST /api/contact-us/:id/notes  { message }  (staff only, never sent to the customer)
async function addNote(req, res) {
  try {
    const id = objectId(req.params.id);
    if (!id) return res.status(404).json({ message: "Ticket not found" });
    const message = str(req.body?.message, { maxLength: 4000 }).trim();
    if (!message) {
      return res.status(400).json({ message: "Write the note first", code: "NOTE_REQUIRED" });
    }
    const ticket = await ContactUs.findById(id);
    if (!ticket) return res.status(404).json({ message: "Ticket not found" });
    const admin = await Admin.findById(req.user.id).select("firstName lastName").lean();
    ticket.internal_notes.push({
      author_id: req.user.id,
      author_name: adminName(admin),
      message,
      created_at: new Date(),
    });
    await ticket.save();
    await recordAudit({
      req,
      action: "contact_us.note",
      entityType: "ContactUs",
      entityId: ticket._id,
      changes: { note: { to: message.slice(0, 500) } },
    });
    const row = await loadTicket(id);
    res.status(201).json({ ticket: serialize(row) });
  } catch (err) {
    console.error("addNote failed:", err.message);
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to save the note" });
  }
}

// GET /api/contact-us/assignees  The staff of this market who can be given a ticket.
async function listAssignees(req, res) {
  try {
    const code = requireCountry(req).code;
    const rows = await Admin.find({
      isActive: true,
      // Working here with a ticket role here (also those who work elsewhere too).
      ...adminsWithRoleIn(code, [...SUPPORT_TICKET_ACCESS]),
    })
      .select(`firstName lastName ${ADMIN_ACCESS_FIELDS}`)
      .sort({ firstName: 1, lastName: 1 })
      .limit(200)
      .lean();
    res.json({
      assignees: rows.map((a) => ({ id: a._id, name: adminName(a), role: adminRoleHere(a, code) })),
    });
  } catch (err) {
    console.error("listAssignees failed:", err.message);
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to load staff" });
  }
}

module.exports = {
  createPublicContact,
  listTickets,
  getTicket,
  updateTicket,
  addReply,
  addNote,
  listAssignees,
  serialize,
};
