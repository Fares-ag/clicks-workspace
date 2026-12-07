/**
 * Packages sold by technicians (clicks-shared/services/packageSales.js), for
 * the finance portal (/api/finance) and, for full admins, the admin website
 * (/api/finance-overview, the same handlers).
 *
 * - GET  .../package-sales?month=YYYY-MM[&technician_id=][&method=][&status=][&q=]
 *        the month's sales, a row per technician, and the Fawran sales
 *        waiting for finance (whatever their month).
 * - GET  .../package-sales/counts  Fawran sales waiting (the menu badge).
 * - POST .../package-sales/:id/confirm-fawran  the money arrived: switch it on.
 * - POST .../package-sales/:id/reject-fawran   it did not arrive: end the offer.
 */
const { CustomerSubscription, Technician } = require("../../../clicks-shared/models");
const Admin = require("../models/Admin");
const {
  SALE_POPULATE,
  SALE_METHODS,
  SaleError,
  serializeSale,
  saleStatus,
  confirmFawran,
  rejectFawran,
  tellTechnician,
} = require("../../../clicks-shared/services/packageSales");
const { roundMoney } = require("../../../clicks-shared/utils/technicianSettlement");
const { objectId, str } = require("../../../clicks-shared/utils/coerce");
const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");
const { recordAudit } = require("../utils/auditLog");

const QATAR_UTC_OFFSET_MS = 3 * 60 * 60 * 1000;
const MONTH_RE = /^(\d{4})-(\d{2})$/;
const MAX_ROWS = 2000;
const STATUSES = ["waiting_finance", "paid", "not_paid", "not_received", "refunding", "cancelled"];

/** The month's bounds in Qatar time; the current month when none is given. */
function monthRange(raw) {
  const match = MONTH_RE.exec(String(raw || ""));
  let year;
  let month;
  if (match) {
    year = Number(match[1]);
    month = Number(match[2]) - 1;
  } else {
    const q = new Date(Date.now() + QATAR_UTC_OFFSET_MS);
    year = q.getUTCFullYear();
    month = q.getUTCMonth();
  }
  if (!(month >= 0 && month <= 11)) return null;
  const from = new Date(Date.UTC(year, month, 1) - QATAR_UTC_OFFSET_MS);
  const to = new Date(Date.UTC(year, month + 1, 1) - QATAR_UTC_OFFSET_MS);
  return { from, to, label: `${year}-${String(month + 1).padStart(2, "0")}` };
}

/**
 * Who is acting: a finance user on the finance portal, or a full admin on
 * the admin website (finance_by stays empty for an admin; the name says who).
 */
async function actorOf(req) {
  const user = req.financeUser;
  if (user?._id) return { id: user._id, name: user.name || "Finance", admin: false };
  const adminId = objectId(req.user?.id || req.user?._id);
  const admin = adminId ? await Admin.findById(adminId).select("firstName lastName").lean() : null;
  const name = `${admin?.firstName || ""} ${admin?.lastName || ""}`.trim() || "Admin";
  return { id: null, name: `${name} (admin)`, admin: true };
}

/** An admin's confirm or refusal goes in the admin audit log too. */
function auditAdmin(req, actor, sale, action, changes) {
  if (!actor.admin) return;
  recordAudit({
    req,
    action: `package_sale.${action}`,
    entityType: "CustomerSubscription",
    entityId: sale.id,
    changes: { label: sale.number, ...changes },
  });
}

const sum = (rows) => roundMoney(rows.reduce((total, sale) => total + sale.price, 0));

/** A row per technician: what they sold and how, and the cash they took. */
function byTechnician(sales) {
  const rows = new Map();
  for (const sale of sales) {
    if (!["paid", "waiting_finance", "refunding"].includes(sale.status)) continue;
    const key = sale.sold_by.id || "unknown";
    if (!rows.has(key)) {
      rows.set(key, {
        technician_id: sale.sold_by.id,
        name: sale.sold_by.name || "Technician",
        sold: 0,
        cash: 0,
        card: 0,
        fawran: 0,
        fawran_waiting: 0,
        total: 0,
        cash_total: 0,
      });
    }
    const row = rows.get(key);
    if (sale.status === "waiting_finance") {
      row.fawran_waiting += 1;
      continue;
    }
    if (sale.status !== "paid") continue;
    row.sold += 1;
    if (Object.prototype.hasOwnProperty.call(row, sale.method)) row[sale.method] += 1;
    row.total = roundMoney(row.total + sale.price);
    if (sale.method === "cash") row.cash_total = roundMoney(row.cash_total + sale.price);
  }
  return [...rows.values()].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
}

/** The month's figures: paid sales by method, and what is still open. */
function monthTotals(sales, waitingRows) {
  const paid = sales.filter((sale) => sale.status === "paid");
  const of = (method) => paid.filter((sale) => sale.method === method);
  return {
    sold: paid.length,
    amount: sum(paid),
    cash: of("cash").length,
    card: of("card").length,
    fawran: of("fawran").length,
    cash_amount: sum(of("cash")),
    card_amount: sum(of("card")),
    fawran_amount: sum(of("fawran")),
    fawran_waiting: waitingRows.length,
    fawran_waiting_amount: sum(waitingRows),
    not_received: sales.filter((sale) => sale.status === "not_received").length,
    refunding: sales.filter((sale) => sale.status === "refunding").length,
    currency: sales[0]?.currency || waitingRows[0]?.currency || "QAR",
  };
}

/** Typed search: the PKG number, the customer's name or phone, or the plate. */
function matchesSearch(sale, raw) {
  const q = String(raw || "").trim().toLowerCase();
  if (!q) return true;
  const digits = q.replace(/\D/g, "");
  const text = [sale.number, sale.customer.name, sale.vehicle.plate, sale.vehicle.label, sale.sold_by.name, sale.reference]
    .join(" ")
    .toLowerCase();
  if (text.includes(q)) return true;
  if (digits.length >= 3) {
    const phone = String(sale.customer.phone || "").replace(/\D/g, "");
    const plate = String(sale.vehicle.plate || "").replace(/\D/g, "");
    return phone.includes(digits) || plate.includes(digits) || sale.number.replace(/\D/g, "").endsWith(digits);
  }
  return false;
}

async function listPackageSales(req, res) {
  try {
    const range = monthRange(req.query.month);
    if (!range) return res.status(400).json({ message: "Invalid month" });
    const filter = {
      source: "technician",
      createdAt: { $gte: range.from, $lt: range.to },
    };
    const technicianId = objectId(req.query.technician_id);
    if (technicianId) filter["sale.sold_by"] = technicianId;
    const method = str(req.query.method).trim();
    if (method && SALE_METHODS.includes(method)) filter["sale.method"] = method;

    const [rows, waitingDocs, technicians] = await Promise.all([
      CustomerSubscription.find(filter).sort({ createdAt: -1 }).limit(MAX_ROWS).populate(SALE_POPULATE),
      CustomerSubscription.find({
        source: "technician",
        status: "pending_payment",
        "sale.method": "fawran",
        "sale.finance_status": "waiting",
      })
        .sort({ createdAt: 1 })
        .populate(SALE_POPULATE),
      Technician.find({}).select("firstName lastName").sort({ firstName: 1 }).lean(),
    ]);
    const now = new Date();
    const all = rows.map((row) => serializeSale(row, { now }));
    const waiting = waitingDocs.map((row) => serializeSale(row, { now }));
    const status = str(req.query.status).trim();
    const sales = all.filter(
      (sale) => (!STATUSES.includes(status) || sale.status === status) && matchesSearch(sale, req.query.q)
    );

    res.json({
      month: range.label,
      sales,
      truncated: rows.length === MAX_ROWS,
      waiting_fawran: waiting,
      by_technician: byTechnician(all),
      totals: monthTotals(all, waiting),
      technicians: technicians.map((t) => ({
        _id: String(t._id),
        name: `${t.firstName || ""} ${t.lastName || ""}`.trim(),
      })),
    });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to load package sales", error: err.message });
  }
}

/** For the menu badge: Fawran sales waiting for finance, and the newest. */
async function packageSaleCounts(req, res) {
  try {
    const waiting = {
      source: "technician",
      status: "pending_payment",
      "sale.method": "fawran",
      "sale.finance_status": "waiting",
    };
    const [count, latest] = await Promise.all([
      CustomerSubscription.countDocuments(waiting),
      CustomerSubscription.findOne(waiting).sort({ createdAt: -1 }).select("createdAt").lean(),
    ]);
    res.json({ fawran_waiting: count, latest_waiting_at: latest?.createdAt || null });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to count package sales" });
  }
}

function saleErrorResponse(res, req, err, fallback) {
  if (err instanceof SaleError) {
    return res.status(err.status).json({ message: err.message, code: err.code });
  }
  captureHandledError(err, req);
  return res.status(500).json({ message: fallback, error: err.message });
}

async function confirmFawranSale(req, res) {
  try {
    const id = objectId(req.params.id);
    if (!id) return res.status(404).json({ message: "Sale not found" });
    const note = str(req.body?.note, { maxLength: 500 }).trim();
    const reference = str(req.body?.reference, { maxLength: 80 }).trim();
    if (reference) {
      await CustomerSubscription.updateOne(
        {
          _id: id,
          source: "technician",
          status: "pending_payment",
          "sale.method": "fawran",
          "sale.finance_status": "waiting",
        },
        { $set: { "sale.reference": reference } }
      );
    }
    const actor = await actorOf(req);
    const { outcome } = await confirmFawran(id, actor, note);
    // "paid_duplicate": the car got a package of this kind while the
    // transfer was on its way. The money is real, so the row keeps it and
    // finance refunds it like any other duplicate payment.
    await tellTechnician(id, outcome === "activated" ? "fawran_confirmed" : "refunding");
    const fresh = await CustomerSubscription.findById(id).populate(SALE_POPULATE);
    const sale = serializeSale(fresh);
    auditAdmin(req, actor, sale, "fawran_confirmed", { outcome, reference, note });
    res.json({ sale, outcome });
  } catch (err) {
    saleErrorResponse(res, req, err, "Failed to confirm the transfer");
  }
}

async function rejectFawranSale(req, res) {
  try {
    const id = objectId(req.params.id);
    if (!id) return res.status(404).json({ message: "Sale not found" });
    const note = str(req.body?.note, { maxLength: 500 }).trim();
    if (note.length < 3) {
      return res.status(400).json({ message: "Say why, so the technician can tell the customer" });
    }
    const actor = await actorOf(req);
    await rejectFawran(id, actor, note);
    await tellTechnician(id, "fawran_rejected");
    const fresh = await CustomerSubscription.findById(id).populate(SALE_POPULATE);
    const sale = serializeSale(fresh);
    auditAdmin(req, actor, sale, "fawran_not_received", { note });
    res.json({ sale });
  } catch (err) {
    saleErrorResponse(res, req, err, "Failed to record the transfer as not received");
  }
}

module.exports = {
  listPackageSales,
  packageSaleCounts,
  confirmFawranSale,
  rejectFawranSale,
  monthRange,
  byTechnician,
  matchesSearch,
  saleStatus,
};
