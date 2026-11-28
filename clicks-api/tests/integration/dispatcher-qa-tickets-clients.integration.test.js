/**
 * Dispatcher QA 2026-11-28, items 1-4: support tickets and the Clients page.
 *   - the ticket list filters by where a ticket came from (app / website);
 *   - a reply to a website visitor (no app account) goes by email, or comes
 *     back with a warning to call them; the app notifier is never called
 *     for a ticket with no customer;
 *   - staff-only notes, and who a ticket can be given to;
 *   - Clients search by phone in any shape, by surname, email and client id,
 *     and the status filter;
 *   - only a full admin can block or unblock a customer;
 *   - Edit Client works without an email and says why a save was refused.
 */
const request = require("supertest");

jest.mock("../../clicks-admin-api/src/utils/techApiNotify", () => ({
  postToTechApi: jest.fn(async () => true),
}));
jest.mock("../../clicks-admin-api/src/utils/emailService", () => ({
  sendWebsiteContactEmail: jest.fn(async () => null),
  sendPasswordResetEmail: jest.fn(async () => null),
  sendPasswordResetConfirmationEmail: jest.fn(async () => null),
  isEmailConfigured: jest.fn(() => false),
  sendTicketReplyEmail: jest.fn(async () => true),
}));
const { postToTechApi } = require("../../clicks-admin-api/src/utils/techApiNotify");
const emailService = require("../../clicks-admin-api/src/utils/emailService");

const { ContactUs, Customer, Admin } = require("../../clicks-shared/models");
const { connectTestDb, disconnectTestDb, clearCollections } = require("../helpers/db");
const { seedCustomer, seedAdmin } = require("../helpers/seed");
const { adminToken, customerToken, bearer } = require("../helpers/tokens");

const DISPATCHER_ID = "507f1f77bcf86cd799439011";
const ADMIN_ID = "507f1f77bcf86cd799439022";

let adminApp;
let techApp;

beforeAll(async () => {
  await connectTestDb();
  adminApp = require("../../clicks-admin-api/src/createApp").createAdminApp();
  ({ app: techApp } = require("../../clicks-customer-tech-api/src/createApp").createTechApp());
});

afterAll(async () => {
  await disconnectTestDb();
});

beforeEach(async () => {
  await clearCollections();
  postToTechApi.mockClear();
  emailService.isEmailConfigured.mockReset().mockReturnValue(false);
  emailService.sendTicketReplyEmail.mockReset().mockResolvedValue(true);
});

const dispatcher = () => bearer(adminToken("Job Dispatcher", DISPATCHER_ID));
const fullAdmin = () => bearer(adminToken("Admin", ADMIN_ID));

async function seedStaff() {
  await seedAdmin({ _id: DISPATCHER_ID, role: "Job Dispatcher" });
  await seedAdmin({ _id: ADMIN_ID, role: "Admin" });
}

async function guestTicket(overrides = {}) {
  const res = await request(adminApp)
    .post("/api/contact-us/public")
    .send({
      name: "Sara Website",
      email: "sara@example.com",
      phone: "+974 5512 3456",
      topic: "General question",
      message: "Do you cover Lusail at night?",
      source: "website",
      ...overrides,
    });
  expect(res.status).toBe(201);
  return ContactUs.findOne({ ticket_number: res.body.ticket_number }).lean();
}

async function appTicket(customer) {
  return ContactUs.create({
    customer_id: customer._id,
    category: "billing",
    issue: "Billing & Payments",
    description: "I was charged twice for one job.",
  });
}

describe("support tickets", () => {
  test("the list answers {tickets,total,page,limit} and filters by source", async () => {
    await seedStaff();
    const customer = await seedCustomer();
    await appTicket(customer);
    await guestTicket();
    // A row from before the source field existed counts as the app.
    await ContactUs.collection.insertOne({
      countryCode: "QA",
      customer_id: customer._id,
      issue: "Other",
      description: "Old row with no source field.",
      status: "closed",
      replies: [],
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const all = await request(adminApp).get("/api/contact-us?page=1&limit=10").set(dispatcher());
    expect(all.status).toBe(200);
    expect(all.body).toEqual(
      expect.objectContaining({ total: 3, page: 1, limit: 10, tickets: expect.any(Array) })
    );

    const app = await request(adminApp).get("/api/contact-us?source=app").set(dispatcher());
    expect(app.body.total).toBe(2);
    expect(app.body.tickets.every((t) => t.source === "app")).toBe(true);

    const web = await request(adminApp).get("/api/contact-us?source=website").set(dispatcher());
    expect(web.body.total).toBe(1);
    expect(web.body.tickets[0].has_app_account).toBe(false);
    expect(web.body.tickets[0].customer.email).toBe("sara@example.com");

    const closed = await request(adminApp).get("/api/contact-us?status=closed").set(dispatcher());
    expect(closed.body.tickets).toHaveLength(1);

    const bad = await request(adminApp).get("/api/contact-us?source=customer_app").set(dispatcher());
    expect(bad.status).toBe(400);
    expect(bad.body.code).toBe("INVALID_SOURCE");
  });

  test("search finds an app ticket by the customer's name and a guest by phone digits", async () => {
    await seedStaff();
    const customer = await seedCustomer({ first_name: "Khalid", last_name: "Mansour" });
    await appTicket(customer);
    await guestTicket();

    const byName = await request(adminApp).get("/api/contact-us?search=khal").set(dispatcher());
    expect(byName.body.total).toBe(1);
    expect(byName.body.tickets[0].customer.name).toBe("Khalid Mansour");

    const byGuestPhone = await request(adminApp).get("/api/contact-us?search=55123456").set(dispatcher());
    expect(byGuestPhone.body.total).toBe(1);
    expect(byGuestPhone.body.tickets[0].guest_name).toBe("Sara Website");
  });

  test("a reply to a website visitor with email not set up is saved with a warning, and the app notifier is not called", async () => {
    await seedStaff();
    const ticket = await guestTicket();
    postToTechApi.mockClear();

    const res = await request(adminApp)
      .post(`/api/contact-us/${ticket._id}/replies`)
      .set(dispatcher())
      .send({ message: "Yes, we cover Lusail 24/7." });
    expect(res.status).toBe(201);
    expect(res.body.ticket.reply_count).toBe(1);
    expect(res.body.ticket.status).toBe("in_progress");
    expect(res.body.delivery).toEqual({
      channel: "none",
      warning: "Saved, but this customer has no app account and email is not set up, so call them",
    });
    expect(res.body.warning).toBe(res.body.delivery.warning);
    expect(emailService.sendTicketReplyEmail).not.toHaveBeenCalled();
    expect(postToTechApi).not.toHaveBeenCalled();
    expect((await ContactUs.findById(ticket._id).lean()).replies).toHaveLength(1);
  });

  test("a reply to a website visitor goes by email when email is set up", async () => {
    await seedStaff();
    const ticket = await guestTicket();
    emailService.isEmailConfigured.mockReturnValue(true);

    const res = await request(adminApp)
      .post(`/api/contact-us/${ticket._id}/replies`)
      .set(dispatcher())
      .send({ message: "Yes, we cover Lusail 24/7." });
    expect(res.status).toBe(201);
    expect(res.body.delivery).toEqual({ channel: "email" });
    expect(res.body.warning).toBeUndefined();
    expect(emailService.sendTicketReplyEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "sara@example.com",
        name: "Sara Website",
        ticketNumber: ticket.ticket_number,
        message: "Yes, we cover Lusail 24/7.",
      })
    );
    expect(postToTechApi).not.toHaveBeenCalled();
  });

  test("a failed email still saves the reply and says to call", async () => {
    await seedStaff();
    const ticket = await guestTicket();
    emailService.isEmailConfigured.mockReturnValue(true);
    emailService.sendTicketReplyEmail.mockRejectedValue(new Error("Azure said no"));

    const res = await request(adminApp)
      .post(`/api/contact-us/${ticket._id}/replies`)
      .set(dispatcher())
      .send({ message: "We will call you." });
    expect(res.status).toBe(201);
    expect(res.body.warning).toBe("Saved, but the email to this customer could not be sent, so call them");
    expect(res.body.ticket.reply_count).toBe(1);
  });

  test("closing a website visitor's ticket does not call the app notifier; an app customer's does", async () => {
    await seedStaff();
    const guest = await guestTicket();
    const customer = await seedCustomer();
    const mine = await appTicket(customer);
    postToTechApi.mockClear();

    const closeGuest = await request(adminApp)
      .patch(`/api/contact-us/${guest._id}`)
      .set(dispatcher())
      .send({ status: "closed" });
    expect(closeGuest.status).toBe(200);
    expect(closeGuest.body.ticket.status).toBe("closed");
    expect(postToTechApi).not.toHaveBeenCalled();

    const reply = await request(adminApp)
      .post(`/api/contact-us/${mine._id}/replies`)
      .set(dispatcher())
      .send({ message: "Refund on its way.", status: "resolved" });
    expect(reply.body.delivery).toEqual({ channel: "app" });
    expect(postToTechApi).toHaveBeenCalledWith(
      "/api/contact-us/internal/notify",
      expect.objectContaining({ ticket_id: String(mine._id), kind: "reply" })
    );
  });

  test("staff notes are saved and never reach the customer", async () => {
    await seedStaff();
    const customer = await seedCustomer();
    const ticket = await appTicket(customer);

    const empty = await request(adminApp)
      .post(`/api/contact-us/${ticket._id}/notes`)
      .set(dispatcher())
      .send({ message: "  " });
    expect(empty.status).toBe(400);

    const res = await request(adminApp)
      .post(`/api/contact-us/${ticket._id}/notes`)
      .set(dispatcher())
      .send({ message: "Called him, he wants a refund to the card." });
    expect(res.status).toBe(201);
    expect(res.body.ticket.internal_notes).toHaveLength(1);
    expect(res.body.ticket.internal_notes[0].message).toMatch(/refund to the card/);
    expect(res.body.ticket.internal_notes[0].author_name).toBe("Admin Tester");
    expect(postToTechApi).not.toHaveBeenCalled();

    const asCustomer = await request(techApp)
      .get(`/api/contact-us/${ticket._id}`)
      .set(bearer(customerToken(customer._id)));
    expect(asCustomer.status).toBe(200);
    expect(JSON.stringify(asCustomer.body)).not.toMatch(/refund to the card/);
  });

  test("assignees are this market's active ticket staff; a ticket can be given to me or one of them", async () => {
    await seedStaff();
    const specialist = await seedAdmin({ _id: "507f1f77bcf86cd799439033", role: "Mobile Support Specialist" });
    const away = await seedAdmin({ _id: "507f1f77bcf86cd799439044", role: "Job Dispatcher" });
    await Admin.updateOne({ _id: away._id }, { $set: { isActive: false } });
    const abroad = await seedAdmin({ _id: "507f1f77bcf86cd799439055", role: "Job Dispatcher" });
    await Admin.updateOne({ _id: abroad._id }, { $set: { countryCode: "EG" } });
    const customer = await seedCustomer();
    const ticket = await appTicket(customer);

    const list = await request(adminApp).get("/api/contact-us/assignees").set(dispatcher());
    expect(list.status).toBe(200);
    const ids = list.body.assignees.map((a) => String(a.id)).sort();
    expect(ids).toEqual([DISPATCHER_ID, ADMIN_ID, String(specialist._id)].sort());
    expect(list.body.assignees[0]).toEqual(
      expect.objectContaining({ name: "Admin Tester", role: expect.any(String) })
    );

    const toMe = await request(adminApp)
      .patch(`/api/contact-us/${ticket._id}`)
      .set(dispatcher())
      .send({ assigned_to: DISPATCHER_ID });
    expect(toMe.status).toBe(200);
    expect(String(toMe.body.ticket.assigned_to)).toBe(DISPATCHER_ID);
    expect(toMe.body.ticket.assigned_to_name).toBe("Admin Tester");

    for (const who of [away._id, abroad._id]) {
      const refused = await request(adminApp)
        .patch(`/api/contact-us/${ticket._id}`)
        .set(dispatcher())
        .send({ assigned_to: String(who) });
      expect(refused.status).toBe(400);
      expect(refused.body.code).toBe("INVALID_ASSIGNEE");
    }

    const cleared = await request(adminApp)
      .patch(`/api/contact-us/${ticket._id}`)
      .set(dispatcher())
      .send({ assigned_to: null });
    expect(cleared.status).toBe(200);
    expect(cleared.body.ticket.assigned_to).toBeNull();

    const detail = await request(adminApp).get(`/api/contact-us/${ticket._id}`).set(dispatcher());
    expect(detail.body.ticket.assigned_to_name).toBe("");
  });
});

describe("clients", () => {
  async function seedClients() {
    const khalid = await seedCustomer({
      first_name: "Khalid",
      last_name: "Al-Mansouri",
      phone_number: "+97455123456",
      email: "khalid@example.com",
    });
    const mariam = await seedCustomer({
      first_name: "Mariam",
      last_name: "Saleh",
      phone_number: "+97466778899",
      email: "mariam@example.com",
      status: "Inactive",
    });
    return { khalid, mariam };
  }

  async function search(term, extra = "") {
    const res = await request(adminApp)
      .get(`/api/customers?search=${encodeURIComponent(term)}${extra}`)
      .set(dispatcher());
    expect(res.status).toBe(200);
    return res.body.customers.map((c) => c.first_name);
  }

  test("search finds a phone number however it is typed", async () => {
    await seedStaff();
    await seedClients();
    for (const term of ["55123456", "5512", "5512 3456", "+974 5512 3456", "974 5512", "00974 5512 3456", "+97455123456"]) {
      expect(await search(term)).toEqual(["Khalid"]);
    }
    expect(await search("6677")).toEqual(["Mariam"]);
  });

  test("search finds a first name, a surname, an email and a client id", async () => {
    await seedStaff();
    const { khalid } = await seedClients();
    expect(await search("khal")).toEqual(["Khalid"]);
    expect(await search("Saleh")).toEqual(["Mariam"]);
    expect(await search("al-mans")).toEqual(["Khalid"]);
    expect(await search("mariam@")).toEqual(["Mariam"]);
    const fresh = await Customer.findById(khalid._id).lean();
    expect(await search(fresh.client_id)).toEqual(["Khalid"]);
    expect(await search(fresh.client_id.toLowerCase())).toEqual(["Khalid"]);
  });

  test("the status filter narrows the list", async () => {
    await seedStaff();
    await seedClients();
    expect(await search("", "&status=Inactive")).toEqual(["Mariam"]);
    expect(await search("", "&status=Active")).toEqual(["Khalid"]);
    expect((await search("", "&status=all")).sort()).toEqual(["Khalid", "Mariam"]);
    const bad = await request(adminApp).get("/api/customers?status=Banned").set(dispatcher());
    expect(bad.status).toBe(400);
  });

  test("only a full admin can block or unblock a customer", async () => {
    await seedStaff();
    const { khalid } = await seedClients();

    const asDispatcher = await request(adminApp)
      .put(`/api/customers/${khalid._id}`)
      .set(dispatcher())
      .send({ status: "Inactive" });
    expect(asDispatcher.status).toBe(403);
    expect(asDispatcher.body.code).toBe("CUSTOMER_STATUS_FORBIDDEN");
    expect((await Customer.findById(khalid._id).lean()).status).toBe("Active");
    expect(postToTechApi).not.toHaveBeenCalled();

    const asAdmin = await request(adminApp)
      .put(`/api/customers/${khalid._id}`)
      .set(fullAdmin())
      .send({ status: "Inactive" });
    expect(asAdmin.status).toBe(200);
    expect((await Customer.findById(khalid._id).lean()).status).toBe("Inactive");
  });

  test("a dispatcher can fix a name without an email, and the new name is searchable", async () => {
    await seedStaff();
    const { khalid } = await seedClients();

    const res = await request(adminApp)
      .put(`/api/customers/${khalid._id}`)
      .set(dispatcher())
      .send({ first_name: "Khaled", last_name: "Mansour", email: "" });
    expect(res.status).toBe(200);
    expect(res.body.customer.first_name).toBe("Khaled");
    expect(res.body.customer.email).toBe("khalid@example.com");
    expect(await search("khaled mans")).toEqual(["Khaled"]);
  });

  test("a taken or malformed email is refused with a message the form can show", async () => {
    await seedStaff();
    const { khalid } = await seedClients();

    const taken = await request(adminApp)
      .put(`/api/customers/${khalid._id}`)
      .set(dispatcher())
      .send({ first_name: "Khalid", email: "MARIAM@example.com" });
    expect(taken.status).toBe(409);
    expect(taken.body.message).toBe("That email is already used by another customer");

    const malformed = await request(adminApp)
      .put(`/api/customers/${khalid._id}`)
      .set(dispatcher())
      .send({ email: "not-an-email" });
    expect(malformed.status).toBe(400);
    expect(malformed.body.code).toBe("INVALID_EMAIL");
  });
});
