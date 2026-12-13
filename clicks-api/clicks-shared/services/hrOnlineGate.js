/**
 * Whether HR lets a technician go online.
 *
 * Two rules, each a switch in the country's HR settings, both OFF until an
 * HR manager turns them on:
 *   - on approved leave today: cannot go online;
 *   - work permit or driving licence expired for longer than the days of
 *     warning (7 by default): cannot go online, unless HR has allowed more
 *     time on that document.
 *
 * With both switches off this reads one small cached setting and nothing
 * else. Any fault here lets the technician through: HR rules never stop the
 * service by accident.
 */
const { runUnscoped } = require("../utils/countryContext");

const CACHE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const cache = new Map();

function clearCache() {
  cache.clear();
}

async function switchesFor(code) {
  const hit = cache.get(code);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.switches;
  const HrSettings = require("../models/HrSettings");
  const row = await runUnscoped(() => HrSettings.findOne({ countryCode: code }).select("switches").lean());
  const switches = row?.switches || null;
  cache.set(code, { at: Date.now(), switches });
  return switches;
}

function dayIn(timezone, at = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
}

const DOCUMENTS = [
  ["work_permit", "workPermitExpiration", "work permit"],
  ["driving_licence", "drivingLicenseExpiration", "driving licence"],
];

/**
 * @param {{ _id: any, countryCode?: string, workPermitExpiration?: Date, drivingLicenseExpiration?: Date }} technician
 * @returns {Promise<null | { code: string, message: string }>}
 */
async function onlineBlock(technician) {
  try {
    if (!technician?._id) return null;
    const registry = require("./countryRegistry");
    const code = registry.countryCodeOf(technician);
    const switches = await switchesFor(code);
    if (!switches || (!switches.blockOnLeave && !switches.blockExpiredDocuments)) return null;

    const country = await registry.getCountry(code);
    const today = dayIn(country?.timezone || "Asia/Qatar");
    const HrEmployee = require("../models/HrEmployee");
    const employee = await runUnscoped(() => HrEmployee.findOne({ technician: technician._id }).select("_id status").lean());

    if (switches.blockOnLeave && employee) {
      const HrLeave = require("../models/HrLeave");
      const leave = await runUnscoped(() =>
        HrLeave.findOne({ employee: employee._id, status: "approved", from: { $lte: today }, to: { $gte: today } })
          .select("to")
          .lean()
      );
      if (leave) {
        return {
          code: "HR_ON_LEAVE",
          message: `You are on approved leave until ${leave.to}. Call HR if this is not right.`,
        };
      }
    }

    if (switches.blockExpiredDocuments) {
      const grace = Number(switches.expiredGraceDays ?? 7);
      for (const [type, field, name] of DOCUMENTS) {
        const expires = technician[field];
        if (!expires) continue;
        const lastAllowed = dayIn(country?.timezone || "Asia/Qatar", new Date(new Date(expires).getTime() + grace * DAY_MS));
        if (today <= lastAllowed) continue;
        if (employee) {
          const HrDocument = require("../models/HrDocument");
          const doc = await runUnscoped(() =>
            HrDocument.findOne({ employee: employee._id, type }).select("override.until").lean()
          );
          if (doc?.override?.until && dayIn(country?.timezone || "Asia/Qatar", doc.override.until) >= today) continue;
        }
        return {
          code: "HR_DOCUMENT_EXPIRED",
          message: `Your ${name} has expired. Send HR the renewed one to go online again.`,
        };
      }
    }
    return null;
  } catch (err) {
    console.error("hrOnlineGate failed, letting the technician through:", err?.message || err);
    // A rule that silently stops working must be seen.
    try {
      require("../middleware/sentry").captureException(err, { handled_in: "hrOnlineGate" });
    } catch (_) {
      // Reporting must never stop a technician going online.
    }
    return null;
  }
}

module.exports = { onlineBlock, clearCache };
