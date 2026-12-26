/**
 * The insurance portal's monthly report (22 Dec 2026): the list of months,
 * one month's report, its cases as Excel, and the owner's settings for
 * sending it by email and for the logo on it.
 *
 * Figures: clicks-shared/services/insurerMonthlyReport.js. Every answer is
 * the signed-in account's own, in its own market. Never in it: the
 * technician's name, phone or photo, a customer's price, or Sanad's costs.
 */
const { Insurer } = require("../../../clicks-shared/models");
const { currentTimezone } = require("../../../clicks-shared/utils/countryContext");
const { runUnscoped } = require("../../../clicks-shared/utils/countryContext");
const { recordInsurerActivity } = require("../../../clicks-shared/services/insurerActivity");
const { can } = require("../../../clicks-shared/services/insurerRights");
const monthly = require("../../../clicks-shared/services/insurerMonthlyReport");
const cases = require("../../../clicks-shared/services/insurerCases");
const { wallClock } = require("../../../clicks-shared/utils/businessClock");
const { handler, refuse } = require("./insurerPortalController");

const zone = () => currentTimezone("Asia/Qatar");

function monthOf(req) {
  const month = monthly.cleanMonth(req.params.month);
  if (!month) throw refuse(400, "BAD_MONTH", "A month is written as 2026-11");
  return month;
}

/** A settings or logo refusal from the service, as the portal's answer. */
function asRefusal(err) {
  if (err && err.status === 400 && err.code) return refuse(400, err.code, err.message);
  return err;
}

/** The account as it is now (req.insurer was read at sign-in, before this request's change). */
const fresh = (req) => runUnscoped(() => Insurer.findById(req.insurer._id).lean());

/** GET /reports/monthly : every month with its headline, and the sending settings. */
const listMonths = handler(async (req, res) => {
  const insurer = await fresh(req);
  const months = await monthly.listMonths(insurer, { timezone: zone() });
  const s = monthly.settingsOf(insurer);
  res.json({
    months,
    settings: { enabled: s.enabled, recipients: s.recipients, language: s.language, lastSentMonth: s.lastSentMonth },
    promiseMinutes: Number(insurer.responseTargetMinutes) || 60,
    logo: insurer.reportLogo || "",
    can_change: can(req.insurerUser.role, "team.manage"),
  });
});

/** GET /reports/monthly/:month : the report of one month. */
const getMonth = handler(async (req, res) => {
  const month = monthOf(req);
  const insurer = await fresh(req);
  res.json(await monthly.buildMonthlyReport(insurer, month, { timezone: zone() }));
});

// ---------------------------------------------------------------- Excel

const cell = (v) => {
  const text = v == null ? "" : String(v);
  return /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
};
const pad = (n) => String(n).padStart(2, "0");
const timeText = (d) => {
  if (!d) return "";
  const w = wallClock(zone(), new Date(d));
  return `${cases.dayKey(zone(), d)} ${pad(w.hour)}:${pad(w.minute)}`;
};
const slug = (name) => String(name).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "insurer";

/** GET /reports/monthly/:month/cases.xlsx : the month's cases, one row each. No technician, price or cost. */
const exportMonth = handler(async (req, res) => {
  const month = monthOf(req);
  const insurer = await fresh(req);
  const promise = Number(insurer.responseTargetMinutes) || 60;
  const list = await monthly.monthJobs(insurer, month, { timezone: zone() });
  const rows = [[
    "Case", "Asked for", "Plate", "Policy number", "Your claim", "Service", "Status", "Covered", "Area",
    "Arrived", "Minutes to arrive", `On time (within ${promise} min)`, "Reason it ran late",
  ]];
  for (const { job, c, area } of list) {
    const measured = c.arrival_minutes != null;
    const late = measured && c.arrival_minutes > promise;
    rows.push([
      cell(c.caseNumber), timeText(c.requested_at), cell(c.plate), cell(c.policyNumber), cell(c.claimNumber),
      cell(c.service), c.status_text, c.covered ? "Yes" : "No", cell(area), timeText(c.arrived_at),
      measured ? c.arrival_minutes : "", measured ? (late ? "No" : "Yes") : "",
      late ? cell(String(job.insurer?.late_reason || "").trim() || monthly.NO_REASON) : "",
    ]);
  }
  await recordInsurerActivity(req, { action: "export.monthly_cases", details: { month, rows: list.length } });
  const XLSX = require("xlsx");
  const book = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet(rows);
  sheet["!cols"] = [12, 17, 12, 20, 16, 20, 20, 9, 18, 17, 16, 18, 40].map((wch) => ({ wch }));
  XLSX.utils.book_append_sheet(book, sheet, `Cases ${month}`);
  res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  res.setHeader("Content-Disposition", `attachment; filename="cases-${slug(insurer.name)}-${month}.xlsx"`);
  res.send(XLSX.write(book, { type: "buffer", bookType: "xlsx" }));
});

// ---------------------------------------------------------------- settings (owner)

const LANGUAGE_TEXT = { en: "English", ar: "Arabic", both: "English and Arabic" };

/** PUT /reports/settings { enabled, recipients: [{ user_id } | { email, name }], language } */
const saveSettings = handler(async (req, res) => {
  const insurer = await fresh(req);
  let clean;
  try {
    clean = await monthly.cleanSettings(insurer, req.body || {});
  } catch (err) {
    throw asRefusal(err);
  }
  await runUnscoped(() =>
    Insurer.updateOne(
      { _id: insurer._id },
      {
        $set: {
          "reportSettings.enabled": clean.enabled,
          "reportSettings.language": clean.language,
          "reportSettings.recipients": clean.recipients,
        },
      }
    )
  );
  await recordInsurerActivity(req, {
    action: "account.report_settings",
    details: {
      enabled: clean.enabled,
      language: clean.language,
      language_text: LANGUAGE_TEXT[clean.language],
      recipients: clean.recipients.length,
    },
  });
  const after = await fresh(req);
  const s = monthly.settingsOf(after);
  res.json({ settings: { enabled: s.enabled, recipients: s.recipients, language: s.language, lastSentMonth: s.lastSentMonth } });
});

/** PUT /reports/logo { dataUrl } : PNG, JPEG or WebP, at most 150 KB, checked by its bytes. */
const saveLogo = handler(async (req, res) => {
  let logo;
  try {
    logo = monthly.cleanLogo(req.body?.dataUrl);
  } catch (err) {
    throw asRefusal(err);
  }
  await runUnscoped(() => Insurer.updateOne({ _id: req.insurer._id }, { $set: { reportLogo: logo.dataUrl } }));
  await recordInsurerActivity(req, { action: "account.report_logo", details: { type: logo.type, bytes: logo.bytes } });
  res.json({ logo: logo.dataUrl });
});

/** DELETE /reports/logo */
const removeLogo = handler(async (req, res) => {
  const insurer = await fresh(req);
  if (insurer.reportLogo) {
    await runUnscoped(() => Insurer.updateOne({ _id: insurer._id }, { $set: { reportLogo: "" } }));
    await recordInsurerActivity(req, { action: "account.report_logo", details: { removed: true } });
  }
  res.json({ logo: "" });
});

module.exports = { listMonths, getMonth, exportMonth, saveSettings, saveLogo, removeLogo };
