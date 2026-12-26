/**
 * Technician app: ask for a salary advance, sign the form on the phone, and
 * see the answer. HR or finance decides. Rules and form:
 * clicks-shared/services/salaryAdvances.js.
 */
const HrAdvance = require("../../../clicks-shared/models/HrAdvance");
const HrIssuedDocument = require("../../../clicks-shared/models/HrIssuedDocument");
const HrSettings = require("../../../clicks-shared/models/HrSettings");
const JobPapersSetting = require("../../../clicks-shared/models/JobPapersSetting");
const Technician = require("../../../clicks-shared/models/Technician");
const advances = require("../../../clicks-shared/services/salaryAdvances");
const { ADVANCE_FORM_WORDING } = require("../../../clicks-shared/constants/advanceForm");
const { papersAllowedHere, isObjectId } = require("../../../clicks-shared/services/jobPapers");
const { currentCurrency } = require("../../../clicks-shared/utils/countryContext");
const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");

/** A signature drawn on a phone is a few kilobytes. */
const MAX_SIGNATURE_CHARS = 90 * 1024;

const handler = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (err) {
    // The error is reported without its message: it can quote staff details.
    const safe = new Error(`Salary advance ${req.method} failed: ${err?.name || "Error"}`);
    safe.stack = String(err?.stack || "").split("\n").slice(1).join("\n");
    captureHandledError(safe, req);
    res.status(500).json({ code: "SERVER_ERROR", message: "Something went wrong. Try again." });
  }
};
const fail = (res, status, code, message, extra = {}) => res.status(status).json({ code, message, error: message, ...extra });

async function switchedOn(req) {
  if (!papersAllowedHere()) return false;
  const [row, technician] = await Promise.all([
    JobPapersSetting.findOne({}).select("salary_advance").lean(),
    Technician.findById(req.user.id).select("partner_vendor_id").lean(),
  ]);
  return Boolean(row?.salary_advance) && !technician?.partner_vendor_id;
}

function answer(situation) {
  const list = situation.advances.map((a) => advances.viewForTechnician(a, situation));
  return {
    enabled: true,
    can_ask: situation.can_ask,
    why: situation.why,
    from: situation.from || null,
    started: situation.started || null,
    three_months_on: situation.three_months_on || null,
    max: situation.can_ask ? Math.floor(situation.pay.basic) : null,
    currency: currentCurrency("QAR"),
    // The newest one is what the card and its page show.
    current: list[0] || null,
    earlier: list.slice(1, 13),
    wording: ADVANCE_FORM_WORDING,
  };
}

const get = handler(async (req, res) => {
  if (!(await switchedOn(req))) return res.json({ enabled: false, can_ask: false, current: null });
  res.json(answer(await advances.situationForTechnician(req.user.id)));
});

const WHY_TEXT = {
  no_file: "HR has not added your staff file yet. Speak to HR.",
  not_ready: "HR has to finish your staff file first. Speak to HR.",
  no_pay: "HR has to add your salary first. Speak to HR.",
  not_yet: "An advance is possible after three months, when probation is over.",
  waiting: "Your last request is still waiting for an answer.",
  paying_back: "You are still paying back the last one.",
};

/** POST salary-advance { amount, signature } : signature is a PNG data URL. */
const create = handler(async (req, res) => {
  if (!(await switchedOn(req))) return fail(res, 409, "OFF", "Salary advances are not available in the app here.");
  const situation = await advances.situationForTechnician(req.user.id);
  if (!situation.can_ask) return fail(res, 409, situation.why.toUpperCase(), WHY_TEXT[situation.why], answer(situation));
  const amount = Number(req.body?.amount);
  const max = Math.floor(situation.pay.basic);
  if (!Number.isFinite(amount) || amount < 1) return fail(res, 400, "BAD_AMOUNT", "Enter how much you need.");
  if (amount > max) {
    return fail(res, 400, "TOO_MUCH", `You can ask for up to ${currentCurrency("QAR")} ${max.toLocaleString("en-US")}.`, { max });
  }
  const signature = String(req.body?.signature || "");
  const png = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(signature);
  if (!png || Buffer.from(png[1], "base64").subarray(1, 4).toString("latin1") !== "PNG") {
    return fail(res, 400, "SIGN_FIRST", "Sign the form first.");
  }
  if (signature.length > MAX_SIGNATURE_CHARS) return fail(res, 413, "SIGNATURE_TOO_LARGE", "Clear the signature and sign again.");
  const settings = await HrSettings.findOne({}).lean();
  try {
    await advances.createRequest({
      employee: situation.employee,
      settings,
      amount,
      requestedOn: advances.today(),
      source: "app",
      technicianId: req.user.id,
      signature,
      by: situation.employee.name,
    });
  } catch (err) {
    // A second tap, or the same request sent again: the first one stands.
    if (err?.code !== 11000) throw err;
  }
  res.status(201).json(answer(await advances.situationForTechnician(req.user.id)));
});

const cancel = handler(async (req, res) => {
  if (!isObjectId(String(req.params.id || ""))) return fail(res, 404, "NOT_FOUND", "Request not found.");
  const done = await HrAdvance.findOneAndUpdate(
    { _id: req.params.id, technician: req.user.id, source: "app", status: "requested" },
    { $set: { status: "cancelled", decisionNote: "Cancelled in the app", decidedBy: "The technician", decidedAt: new Date() } },
    { new: true }
  ).lean();
  if (!done) return fail(res, 409, "DECIDED", "This request already has an answer.");
  res.json(answer(await advances.situationForTechnician(req.user.id)));
});

const form = handler(async (req, res) => {
  const advance = isObjectId(String(req.params.id || ""))
    ? await HrAdvance.findOne({ _id: req.params.id, technician: req.user.id }).select("form refNo").lean()
    : null;
  const letter = advance?.form ? await HrIssuedDocument.findById(advance.form).lean() : null;
  if (!letter) return fail(res, 404, "NOT_FOUND", "Form not found.");
  res.set("Cache-Control", "private, no-store");
  res.json({ form: { ref_no: letter.refNo, data: letter.data } });
});

module.exports = { get, create, cancel, form };
