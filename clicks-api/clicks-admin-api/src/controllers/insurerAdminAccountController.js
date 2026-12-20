/**
 * Sanad's office on an insurer's logins and history (admin portal, full admins).
 *
 *   GET  /api/insurers/:id/activity?person=&kind=&from=&to=&q=&page=
 *   GET  /api/insurers/:id/activity/export
 *   POST /api/insurers/:id/users/:userId/reset-two-step   lost phone
 *   POST /api/insurers/:id/users/:userId/resend           the invitation again
 *   PUT  /api/insurers/:id/two-step-required { required }
 *
 * Adding, changing and switching off logins stay in insurerAdminController.js.
 */
const mongoose = require("mongoose");
const { Insurer, InsurerUser } = require("../../../clicks-shared/models");
const { str } = require("../../../clicks-shared/utils/coerce");
const { currentTimezone } = require("../../../clicks-shared/utils/countryContext");
const activity = require("../../../clicks-shared/services/insurerActivity");
const { recordAudit } = require("../utils/auditLog");
const logins = require("../services/insurerLogins");
const { handler, refuse } = require("./insurerPortalController");
const account = require("./insurerAccountController");

const zone = () => currentTimezone("Asia/Qatar");

async function own(req) {
  const id = str(req.params.id, { maxLength: 40 });
  if (!mongoose.isValidObjectId(id)) throw refuse(404, "NOT_FOUND", "That insurer was not found");
  const insurer = await Insurer.findById(id);
  if (!insurer) throw refuse(404, "NOT_FOUND", "That insurer was not found");
  return insurer;
}

async function ownUser(req, insurer) {
  const id = str(req.params.userId, { maxLength: 40 });
  if (!mongoose.isValidObjectId(id)) throw refuse(404, "NOT_FOUND", "That login was not found");
  const user = await InsurerUser.findOne({ _id: id, insurer_id: insurer._id });
  if (!user) throw refuse(404, "NOT_FOUND", "That login was not found");
  return user;
}

const listActivity = handler(async (req, res) => {
  const insurer = await own(req);
  res.json(await activity.listActivity(insurer._id, req.query, { timezone: zone(), audience: "sanad" }));
});

const exportActivity = handler(async (req, res) => {
  const insurer = await own(req);
  const rows = await activity.activityForExport(insurer._id, req.query, { timezone: zone(), audience: "sanad" });
  const today = account.timeText(new Date()).slice(0, 10);
  account.sendSheet(res, `activity-${account.slug(insurer.name)}-${today}.xlsx`, "Activity", account.activitySheetRows(rows), [17, 24, 70, 14, 16, 20]);
});

const resetTwoStep = handler(async (req, res) => {
  const insurer = await own(req);
  const user = await ownUser(req, insurer);
  await logins.resetTwoStep(req, insurer, user);
  await recordAudit({ req, action: "insurer_user.updated", entityType: "InsurerUser", entityId: user._id, changes: { email: user.email, two_step: "reset" } });
  res.json({ user: logins.shownLogin(user, insurer) });
});

const resendInvitation = handler(async (req, res) => {
  const insurer = await own(req);
  const user = await ownUser(req, insurer);
  const invitation = await logins.resendInvitation(req, insurer, user, { inviter: "Sanad RSA" });
  res.json({ user: logins.shownLogin(user, insurer), invitation: logins.invitationAnswer(invitation, user, { showLink: true }) });
});

const setTwoStepRequired = handler(async (req, res) => {
  const insurer = await own(req);
  const required = req.body?.required === true;
  if (Boolean(insurer.twoStepRequired) !== required) {
    insurer.twoStepRequired = required;
    await insurer.save();
    await recordAudit({ req, action: "insurer.updated", entityType: "Insurer", entityId: insurer._id, changes: { twoStepRequired: required } });
    await recordInsurerActivity(req, insurer, required);
  }
  res.json({ two_step_required: required });
});

const recordInsurerActivity = (req, insurer, required) =>
  activity.recordInsurerActivity(req, { insurerId: insurer._id, action: required ? "two_step.required_on" : "two_step.required_off" });

module.exports = { listActivity, exportActivity, resetTwoStep, resendInvitation, setTwoStepRequired };
