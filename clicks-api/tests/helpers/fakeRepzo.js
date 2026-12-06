/**
 * An in-memory Repzo for tests: the handful of endpoints the sales push uses,
 * behaving the way the real sandbox did when they were tried by hand
 * (2 Dec 2026): a fixed cart discount is spread over the lines, a return
 * takes back quantities, a payment cannot exceed what is due, and the same
 * Idempotency-Key gives the same answer.
 *
 *   const fake = createFakeRepzo();
 *   setRepzoTransport(fake.transport);
 */
const { randomUUID } = require("crypto");

const DEFAULT_METHODS = ["Fawran", "Payment link", "Card machine", "Cash - Test"];

function fixed(n) {
  return (Math.round((Number(n) || 0) * 10000) / 10000).toFixed(4);
}

function error(status, code, message) {
  return { status, body: { error: { code, message } } };
}

function createFakeRepzo({ methods = DEFAULT_METHODS } = {}) {
  const state = {
    properties: new Set(),
    contacts: [],
    products: [],
    methods: methods.map((name) => ({ id: randomUUID(), name, isActive: true, deletedAt: null })),
    invoices: [],
    payments: [],
    idempotent: new Map(),
    calls: [],
    /** (call) => response | undefined: lets a test break one call. */
    intercept: null,
    counters: { invoice: 0, creditNote: 0 },
  };

  function refFilter(query) {
    const key = Object.keys(query).find((k) => k.startsWith("customProperties["));
    if (!key) return null;
    return { field: key.slice("customProperties[".length, -1), value: query[key] };
  }

  function recalc(invoice) {
    const paid = state.payments
      .filter((p) => p.invoiceId === invoice.id)
      .reduce((sum, p) => sum + Number(p.amount), 0);
    invoice.amountPaid = fixed(paid);
    invoice.amountDue = fixed(Number(invoice.total) - paid);
    if (invoice.status !== "voided") {
      invoice.status = Number(invoice.amountDue) <= 0.00005 ? "paid" : "open";
    }
    return invoice;
  }

  function makeInvoice(body) {
    const contact = state.contacts.find((c) => c.id === body.contactId);
    if (!contact) return error(422, "validation_error", "contactId: not found");
    if (!Array.isArray(body.items) || !body.items.length) {
      return error(422, "validation_error", "items: at least one line");
    }
    const subtotal = body.items.reduce((sum, it) => sum + Number(it.quantity) * Number(it.unitPrice), 0);
    const discount = body.cartDiscountType === "fixed" ? Number(body.cartDiscountValue) || 0 : 0;
    if (discount > subtotal) return error(422, "validation_error", "cartDiscountValue: more than the subtotal");
    const share = subtotal > 0 ? (subtotal - discount) / subtotal : 1;
    const invoice = {
      id: randomUUID(),
      invoiceNumber: `INV-${(state.counters.invoice += 1)}`,
      contactId: body.contactId,
      accountId: null,
      currency: body.currency || "QAR",
      status: "open",
      documentType: "invoice",
      isReturn: false,
      originalInvoiceId: null,
      returnReason: null,
      issueDate: body.issueDate,
      dueDate: body.dueDate,
      notes: body.notes || null,
      subtotal: fixed(subtotal),
      discountAmount: fixed(discount),
      total: fixed(subtotal - discount),
      customProperties: body.customProperties || {},
      items: body.items.map((it) => ({
        id: randomUUID(),
        productId: it.productId || null,
        productName: it.productName,
        quantity: fixed(it.quantity),
        unitPrice: fixed(it.unitPrice),
        lineTotal: fixed(Number(it.quantity) * Number(it.unitPrice) * share),
      })),
    };
    state.invoices.push(invoice);
    return { status: 201, body: recalc(invoice) };
  }

  function makeReturn(original, body) {
    if (!body.reason) return error(422, "validation_error", "reason: required");
    const lines = Array.isArray(body.items)
      ? body.items.map((row) => {
          const line = original.items.find((it) => it.id === row.invoiceItemId);
          return line ? { line, quantity: Number(row.quantity) } : null;
        })
      : original.items.map((line) => ({ line, quantity: Number(line.quantity) }));
    if (lines.some((row) => !row)) return error(422, "validation_error", "items: unknown line");
    for (const row of lines) {
      if (Math.abs(row.quantity * 100 - Math.round(row.quantity * 100)) > 1e-6) {
        return error(422, "validation_error", "quantity: at most 2 decimals");
      }
      if (row.quantity > Number(row.line.quantity)) return error(422, "validation_error", "quantity: more than was sold");
    }
    const items = lines.map(({ line, quantity }) => ({
      id: randomUUID(),
      productId: line.productId,
      productName: line.productName,
      quantity: fixed(quantity),
      unitPrice: line.unitPrice,
      lineTotal: fixed((Number(line.lineTotal) / Number(line.quantity)) * quantity),
    }));
    const total = items.reduce((sum, it) => sum + Number(it.lineTotal), 0);
    const note = {
      id: randomUUID(),
      invoiceNumber: `CN-${String((state.counters.creditNote += 1)).padStart(6, "0")}`,
      contactId: original.contactId,
      currency: original.currency,
      status: "open",
      documentType: "credit_note",
      isReturn: true,
      originalInvoiceId: original.id,
      returnReason: body.reason,
      issueDate: new Date().toISOString(),
      total: fixed(total),
      items,
      customProperties: {},
    };
    state.invoices.push(note);
    return { status: 201, body: recalc(note) };
  }

  function route({ method, path, query, body }) {
    let m;
    if ((m = path.match(/^\/properties\/(\w+)\/(\w+)$/)) && method === "GET") {
      return state.properties.has(`${m[1]}.${m[2]}`)
        ? { status: 200, body: { key: m[2] } }
        : error(404, "not_found", "Property not found");
    }
    if ((m = path.match(/^\/properties\/(\w+)$/)) && method === "POST") {
      state.properties.add(`${m[1]}.${body.key}`);
      return { status: 201, body: { key: body.key } };
    }
    if (path === "/contacts" && method === "GET") {
      const ref = refFilter(query);
      const data = state.contacts.filter((c) => !ref || c.customProperties?.[ref.field] === ref.value);
      return { status: 200, body: { data } };
    }
    if (path === "/contacts" && method === "POST") {
      const contact = { id: randomUUID(), ...body };
      state.contacts.push(contact);
      return { status: 201, body: contact };
    }
    if (path === "/products" && method === "GET") {
      const q = String(query.q || "").toLowerCase();
      return { status: 200, body: { data: state.products.filter((p) => p.name.toLowerCase().includes(q)) } };
    }
    if (path === "/products" && method === "POST") {
      const product = { id: randomUUID(), ...body };
      state.products.push(product);
      return { status: 201, body: product };
    }
    if (path === "/payment-methods" && method === "GET") {
      return { status: 200, body: { data: state.methods } };
    }
    if (path === "/invoices" && method === "GET") {
      const ref = refFilter(query);
      let data = state.invoices;
      if (ref) data = data.filter((inv) => inv.customProperties?.[ref.field] === ref.value);
      if (query.isReturn === "true") data = data.filter((inv) => inv.isReturn);
      if (query.originalInvoiceId) data = data.filter((inv) => inv.originalInvoiceId === query.originalInvoiceId);
      return { status: 200, body: { data: data.map(recalc) } };
    }
    if (path === "/invoices" && method === "POST") return makeInvoice(body);
    if ((m = path.match(/^\/invoices\/([\w-]+)$/)) && method === "GET") {
      const invoice = state.invoices.find((inv) => inv.id === m[1]);
      return invoice ? { status: 200, body: recalc(invoice) } : error(404, "not_found", "Invoice not found");
    }
    if ((m = path.match(/^\/invoices\/([\w-]+)\/payments$/))) {
      const invoice = state.invoices.find((inv) => inv.id === m[1]);
      if (!invoice) return error(404, "not_found", "Invoice not found");
      if (method === "GET") {
        return { status: 200, body: { data: state.payments.filter((p) => p.invoiceId === invoice.id) } };
      }
      recalc(invoice);
      if (Number(body.amount) > Number(invoice.amountDue) + 0.00005) {
        return error(422, "validation_error", "amount: more than is due");
      }
      const methodRow = state.methods.find((row) => row.id === body.customPaymentMethodId);
      if (!methodRow) return error(422, "validation_error", "customPaymentMethodId: not found");
      const payment = {
        id: randomUUID(),
        invoiceId: invoice.id,
        amount: fixed(body.amount),
        paymentDate: body.paymentDate,
        customPaymentMethodId: methodRow.id,
        paymentMethodName: methodRow.name,
        referenceNumber: body.referenceNumber || null,
      };
      state.payments.push(payment);
      recalc(invoice);
      return { status: 201, body: payment };
    }
    if ((m = path.match(/^\/invoices\/([\w-]+)\/returns$/)) && method === "POST") {
      const invoice = state.invoices.find((inv) => inv.id === m[1]);
      return invoice ? makeReturn(invoice, body) : error(404, "not_found", "Invoice not found");
    }
    return error(404, "not_found", `No fake for ${method} ${path}`);
  }

  async function transport(call) {
    state.calls.push({ method: call.method, path: call.path, query: call.query, body: call.body });
    if (state.intercept) {
      const forced = state.intercept(call);
      if (forced) return forced;
    }
    const key = call.headers["Idempotency-Key"];
    if (call.method !== "GET" && key && state.idempotent.has(key)) return state.idempotent.get(key);
    const out = route(call);
    if (call.method !== "GET" && key && out.status < 300) state.idempotent.set(key, out);
    return out;
  }

  return {
    transport,
    state,
    addMethod(name) {
      state.methods.push({ id: randomUUID(), name, isActive: true, deletedAt: null });
    },
    /** Invoices (not credit notes), with what was paid on each. */
    invoices() {
      return state.invoices.filter((inv) => !inv.isReturn).map(recalc);
    },
    creditNotes() {
      return state.invoices.filter((inv) => inv.isReturn).map(recalc);
    },
    paymentsFor(invoiceId) {
      return state.payments.filter((p) => p.invoiceId === invoiceId);
    },
    writes() {
      return state.calls.filter((c) => c.method !== "GET");
    },
  };
}

module.exports = { createFakeRepzo };
