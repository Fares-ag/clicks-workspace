/**
 * The office check-in button, for people who sign in to the admin portal or
 * the finance portal.
 *
 * It only exists where the country's HR manager has switched "Office
 * check-in" on (off by default). The person is found by their login: no
 * staff file linked to the login, no button.
 */
const { HrEmployee, HrAttendanceDay, HrSettings } = require("../../../../clicks-shared/models");
const registry = require("../../../../clicks-shared/services/countryRegistry");
const { runUnscoped } = require("../../../../clicks-shared/utils/countryContext");
const { handler, refuse, dayOf } = require("../../services/hr/common");

async function mine(req) {
  const link = req.financeUser ? { financeUser: req.financeUser._id } : req.user?.id ? { admin: req.user.id } : null;
  if (!link) return null;
  // The person's own staff file, whichever country the screen is looking at.
  const employee = await runUnscoped(() => HrEmployee.findOne({ ...link, status: { $in: ["active", "leaving"] } }).lean());
  if (!employee) return null;
  const settings = await runUnscoped(() => HrSettings.findOne({ countryCode: employee.countryCode }).select("switches").lean());
  if (!settings?.switches?.officeCheckIn) return null;
  const country = await registry.getCountry(employee.countryCode);
  return { employee, day: dayOf(new Date(), country?.timezone || "Asia/Qatar") };
}

const out = (row) => ({
  enabled: true,
  checked_in_at: row?.checkIn || null,
  checked_out_at: row?.checkOut || null,
});

/** GET: is there a button for me, and where does today stand? */
const status = handler(async (req, res) => {
  const me = await mine(req);
  if (!me) return res.json({ enabled: false });
  const row = await runUnscoped(() => HrAttendanceDay.findOne({ employee: me.employee._id, day: me.day }).lean());
  res.json(out(row));
});

/** POST { action: "in" | "out" } */
const check = handler(async (req, res) => {
  const me = await mine(req);
  if (!me) throw refuse(404, "NOT_ENABLED", "Office check-in is not switched on for you");
  const action = req.body?.action;
  if (!["in", "out"].includes(action)) throw refuse(400, "BAD_ACTION", "Check in or check out");
  const filter = { employee: me.employee._id, day: me.day };
  const now = new Date();
  let row = await runUnscoped(() => HrAttendanceDay.findOne(filter));
  if (action === "in") {
    // The first check-in of the day stands.
    if (!row) {
      row = await runUnscoped(() =>
        HrAttendanceDay.findOneAndUpdate(
          filter,
          { $setOnInsert: { ...filter, countryCode: me.employee.countryCode, checkIn: now } },
          { upsert: true, new: true }
        )
      );
    } else if (!row.checkIn) {
      row.checkIn = now;
      await row.save();
    }
  } else {
    if (!row?.checkIn) throw refuse(409, "NOT_CHECKED_IN", "Check in first");
    row.checkOut = now;
    await row.save();
  }
  res.json(out(row));
});

module.exports = { status, check };
