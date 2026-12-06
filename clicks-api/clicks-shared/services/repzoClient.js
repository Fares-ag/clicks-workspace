/**
 * Calls to Repzo Workstation's public API (https://workstation.repzo.com/api/v1),
 * the accounting system behind the finance portal.
 *
 * Only what the sales push needs: contacts, products, payment methods,
 * invoices, payments on an invoice, and returns (credit notes). Repzo posts
 * the ledger entries itself when an invoice is opened or paid.
 *
 * Signed with a Developer App key (REPZO_API_KEY). Repzo allows 120 calls a
 * minute and remembers an Idempotency-Key for 24 hours, so every write here
 * sends one and a retry of the same write cannot make a second document.
 */
const crypto = require("crypto");

const DEFAULT_BASE_URL = "https://workstation.repzo.com/api/v1";
const TIMEOUT_MS = 20000;

class RepzoError extends Error {
  constructor(message, { status = 0, code = "", details = null, retryAfterMs = null } = {}) {
    super(message);
    this.name = "RepzoError";
    this.status = status;
    this.code = code;
    this.details = details;
    this.retryAfterMs = retryAfterMs;
  }

  /** Worth trying again by itself: Repzo was busy, down, or unreachable. */
  get temporary() {
    return this.status === 0 || this.status === 408 || this.status === 429 || this.status >= 500;
  }
}

function getRepzoConfig(env = process.env) {
  const apiKey = String(env.REPZO_API_KEY || "").trim();
  const baseUrl = String(env.REPZO_BASE_URL || DEFAULT_BASE_URL).trim().replace(/\/+$/, "");
  return { apiKey, baseUrl, configured: Boolean(apiKey) };
}

/** Calls made since the process started; the sweeper paces itself with it. */
let callCount = 0;
function repzoCallCount() {
  return callCount;
}

/** Tests swap the network for an in-memory Repzo. */
let transport = null;
function setRepzoTransport(fn) {
  transport = fn;
}

function idempotencyKey(scope, body) {
  const hash = crypto
    .createHash("sha256")
    .update(JSON.stringify(body ?? null))
    .digest("hex")
    .slice(0, 24);
  return `sanad-${scope}-${hash}`;
}

function describe(payload, status) {
  const err = payload && payload.error;
  if (err && typeof err === "object") {
    const details = Array.isArray(err.details)
      ? err.details
          .map((d) => [d.path, d.message].filter(Boolean).join(": "))
          .filter(Boolean)
          .slice(0, 4)
          .join("; ")
      : "";
    const message = err.message || err.code || `Repzo answered ${status}`;
    return details ? `${message} (${details})` : message;
  }
  if (payload && typeof payload.message === "string") return payload.message;
  return `Repzo answered ${status}`;
}

/**
 * @param {"GET"|"POST"|"PATCH"|"DELETE"} method
 * @param {string} path  starts with "/"
 * @param {{ query?: Record<string, string|number|boolean|undefined>, body?: object, scope?: string }} [options]
 *        scope: names this write for its Idempotency-Key (item id + step)
 */
async function repzoRequest(method, path, { query, body, scope } = {}) {
  const cfg = getRepzoConfig();
  if (!cfg.configured && !transport) {
    throw new RepzoError("Repzo is not set up: its key is missing", { status: 503, code: "not_configured" });
  }
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query || {})) {
    if (value === undefined || value === null || value === "") continue;
    params.append(key, String(value));
  }
  const qs = params.toString();
  const url = `${cfg.baseUrl}${path}${qs ? `?${qs}` : ""}`;
  const headers = { Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (method !== "GET" && scope) headers["Idempotency-Key"] = idempotencyKey(scope, body);

  callCount += 1;
  if (transport) {
    const out = await transport({ method, path, query: Object.fromEntries(params), body, headers });
    if (out.status >= 300) {
      throw new RepzoError(describe(out.body, out.status), {
        status: out.status,
        code: out.body?.error?.code || "",
        details: out.body?.error?.details || null,
      });
    }
    return out.body;
  }

  headers.Authorization = `Bearer ${cfg.apiKey}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let res;
  try {
    res = await fetch(url, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
  } catch (err) {
    throw new RepzoError(
      err && err.name === "AbortError" ? "Repzo did not answer in time" : "Repzo could not be reached",
      { status: 0, code: "network" }
    );
  } finally {
    clearTimeout(timer);
  }
  const text = await res.text();
  let payload = null;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    payload = null;
  }
  if (!res.ok) {
    const retryAfter = Number(res.headers.get("retry-after"));
    throw new RepzoError(describe(payload, res.status), {
      status: res.status,
      code: payload?.error?.code || "",
      details: payload?.error?.details || null,
      retryAfterMs: Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : null,
    });
  }
  return payload;
}

function rows(payload) {
  if (Array.isArray(payload)) return payload;
  if (payload && Array.isArray(payload.data)) return payload.data;
  return [];
}

/** Records whose custom field `key` is exactly `value`. */
function byCustomField(key, value) {
  return { [`customProperties[${key}]`]: value };
}

const repzo = {
  // Custom fields ("properties") on an object: invoice, contact.
  async getProperty(entity, key) {
    try {
      return await repzoRequest("GET", `/properties/${entity}/${key}`);
    } catch (err) {
      if (err.status === 404) return null;
      throw err;
    }
  },
  createProperty(entity, body) {
    return repzoRequest("POST", `/properties/${entity}`, { body, scope: `prop-${entity}-${body.key}` });
  },

  async findContactByRef(key, value) {
    return rows(await repzoRequest("GET", "/contacts", { query: { limit: 2, ...byCustomField(key, value) } }))[0] || null;
  },
  createContact(body, scope) {
    return repzoRequest("POST", "/contacts", { body, scope });
  },

  async findProductByName(name) {
    const wanted = String(name).trim().toLowerCase();
    const found = rows(await repzoRequest("GET", "/products", { query: { q: name, limit: 50 } }));
    return found.find((p) => String(p.name || "").trim().toLowerCase() === wanted) || null;
  },
  createProduct(body, scope) {
    return repzoRequest("POST", "/products", { body, scope });
  },

  async listPaymentMethods() {
    // Repzo refuses a page of more than 100 here.
    return rows(await repzoRequest("GET", "/payment-methods", { query: { limit: 100 } }));
  },

  async findInvoiceByRef(key, value) {
    return rows(await repzoRequest("GET", "/invoices", { query: { limit: 2, ...byCustomField(key, value) } }))[0] || null;
  },
  getInvoice(id) {
    return repzoRequest("GET", `/invoices/${id}`);
  },
  createInvoice(body, scope) {
    return repzoRequest("POST", "/invoices", { body, scope });
  },
  async listInvoicePayments(id) {
    return rows(await repzoRequest("GET", `/invoices/${id}/payments`));
  },
  addInvoicePayment(id, body, scope) {
    return repzoRequest("POST", `/invoices/${id}/payments`, { body, scope });
  },
  async listReturns(invoiceId) {
    return rows(
      await repzoRequest("GET", "/invoices", {
        query: { isReturn: "true", originalInvoiceId: invoiceId, limit: 100 },
      })
    );
  },
  createReturn(invoiceId, body, scope) {
    return repzoRequest("POST", `/invoices/${invoiceId}/returns`, { body, scope });
  },
};

module.exports = {
  repzo,
  repzoRequest,
  RepzoError,
  getRepzoConfig,
  setRepzoTransport,
  repzoCallCount,
  DEFAULT_BASE_URL,
};
