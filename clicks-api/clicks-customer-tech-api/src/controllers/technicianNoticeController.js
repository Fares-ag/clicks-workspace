/**
 * Admin API → here (outbox): a message for one technician about their papers
 * or their salary advance. The live event for an open app, and a push in the
 * language the app is in. The inbox row was written by the admin API.
 */
const Technician = require("../../../clicks-shared/models/Technician");
const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");

const EVENTS = new Set(["jobPapersUpdated", "salaryAdvanceUpdated"]);

async function notifyTechnicianNotice(req, res) {
  try {
    const { technician_id: id, event, type, title, body, title_ar: titleAr, body_ar: bodyAr, data } = req.body || {};
    if (!/^[0-9a-f]{24}$/i.test(String(id || "")) || !EVENTS.has(event)) {
      return res.status(400).json({ message: "technician_id and a known event are required" });
    }
    const send = req.app.get("notifyTechnicianJobEvent");
    if (send) await send(String(id), event, { ...(data || {}), type });
    const technician = await Technician.findById(id).select("fcm_token app_language").lean();
    if (technician?.fcm_token && title) {
      const { sendTechnicianNoticePush } = require("../services/fcmService");
      const arabic = technician.app_language === "ar" && titleAr;
      sendTechnicianNoticePush(technician, {
        type: String(type || "notice"),
        title: String(arabic ? titleAr : title).slice(0, 120),
        body: String((arabic ? bodyAr : body) || "").slice(0, 300),
        data: data || {},
      }).catch(() => {});
    }
    res.json({ message: "Technician told" });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to tell the technician" });
  }
}

module.exports = { notifyTechnicianNotice };
