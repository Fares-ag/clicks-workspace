/**
 * Ops settings (full admin): on-call phones for SOS escalation and the
 * customer support number. Admin values override env ONCALL_PHONE /
 * SUPPORT_PHONE; clearing a value falls back to env.
 */
const OpsSetting = require("../../../clicks-shared/models/OpsSetting");
const {
  getEffectiveOpsSettings,
  validatePhoneList,
  normalizePhone,
  clearOpsSettingsCache,
  validatePhoneCountries,
  validateServiceAreas,
  envPhonePolicy,
  defaultServiceAreas,
  validateServiceBooking,
  defaultServiceBooking,
} = require("../../../clicks-shared/services/opsSettings");
const { DIAL_CODES, SERVICE_AREA_PRESETS } = require("../../../clicks-shared/utils/countries");
const { JOB_TYPES } = require("../../../clicks-shared/constants/jobTypes");
const { SERVICE_GROUPS } = require("../../../clicks-shared/constants/bookableServices");
const {
  MAX_PHOTO_BYTES,
  saveServicePhoto,
  removeUnusedServicePhotos,
} = require("../../../clicks-shared/services/servicePhotos");
const { recordAudit } = require("../utils/auditLog");
const { captureHandledError } = require("../../../clicks-shared/middleware/sentry");

function envDefaults() {
  return {
    oncall_phones: validatePhoneList(process.env.ONCALL_PHONE || "").phones,
    support_phone: normalizePhone(process.env.SUPPORT_PHONE || ""),
    phone_countries: envPhonePolicy(),
    service_areas: defaultServiceAreas(),
    service_booking: defaultServiceBooking(),
  };
}

/** GET /api/ops-settings/meta: what the settings screen can choose from. */
function getOpsSettingsMeta(_req, res) {
  res.json({
    dial_codes: DIAL_CODES,
    service_area_presets: SERVICE_AREA_PRESETS,
    // For the service editor: what a booking can become, and the app's groups.
    job_types: JOB_TYPES,
    service_groups: SERVICE_GROUPS,
    max_photo_bytes: MAX_PHOTO_BYTES,
  });
}

/**
 * POST /api/ops-settings/service-photos  body: { data: "data:image/jpeg;base64,..." }
 * Stores a photo for a service; it is used once the service list is saved
 * with its id.
 */
async function uploadServicePhoto(req, res) {
  try {
    const adminId = req.user?.id || req.user?._id || null;
    const saved = await saveServicePhoto(req.body?.data, adminId);
    res.status(201).json({ ...saved, url: `/api/ops-settings/service-photos/${saved.id}` });
  } catch (err) {
    // The photo's own problems (servicePhotos.js): the admin can fix them.
    if (err.code === "PHOTO_TOO_LARGE") {
      return res.status(413).json({ message: err.message, code: err.code });
    }
    if (typeof err.code === "string" && err.code.startsWith("PHOTO_")) {
      return res.status(400).json({ message: err.message, code: err.code });
    }
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to save the photo", error: err.message });
  }
}

async function getOpsSettings(_req, res) {
  try {
    const effective = await getEffectiveOpsSettings();
    res.json({ settings: effective, env_defaults: envDefaults() });
  } catch (err) {
    captureHandledError(err, _req);
    res.status(500).json({ message: "Failed to load ops settings", error: err.message });
  }
}

/**
 * PUT /api/ops-settings
 * body: { oncall_phones?: string[] | "csv" | null, support_phone?: string | null,
 *         phone_countries?: { mode: "all" } | { mode: "list", codes: string[] } | null,
 *         service_areas?: Array<{ id, name, country, bounds, sos, services }> | null }
 * null / "" / [] clears the admin value (falls back to env).
 */
async function updateOpsSettings(req, res) {
  try {
    const body = req.body || {};
    const writes = [];

    if (Object.prototype.hasOwnProperty.call(body, "oncall_phones")) {
      const raw = body.oncall_phones;
      const { phones, invalid } = validatePhoneList(raw == null ? "" : raw);
      if (invalid.length) {
        return res.status(400).json({
          message: `Not valid E.164 numbers: ${invalid.join(", ")}`,
          code: "INVALID_PHONE",
        });
      }
      if (phones.length > 10) {
        return res.status(400).json({
          message: "At most 10 on-call numbers",
          code: "TOO_MANY_PHONES",
        });
      }
      writes.push({ key: "oncall_phones", value: phones.length ? phones : null });
    }

    if (Object.prototype.hasOwnProperty.call(body, "support_phone")) {
      const raw = body.support_phone;
      const blank = raw == null || String(raw).trim() === "";
      const phone = blank ? null : normalizePhone(raw);
      if (!blank && !phone) {
        return res.status(400).json({
          message: `Not a valid E.164 number: ${raw}`,
          code: "INVALID_PHONE",
        });
      }
      writes.push({ key: "support_phone", value: phone });
    }

    if (Object.prototype.hasOwnProperty.call(body, "phone_countries")) {
      const checked = validatePhoneCountries(body.phone_countries);
      if (!checked.ok) {
        return res.status(400).json({ message: checked.error, code: "INVALID_PHONE_COUNTRIES" });
      }
      writes.push({ key: "phone_countries", value: checked.value });
    }

    if (Object.prototype.hasOwnProperty.call(body, "service_areas")) {
      const checked = validateServiceAreas(body.service_areas);
      if (!checked.ok) {
        return res.status(400).json({ message: checked.error, code: "INVALID_SERVICE_AREAS" });
      }
      writes.push({ key: "service_areas", value: checked.value });
    }

    if (Object.prototype.hasOwnProperty.call(body, "service_booking")) {
      const checked = validateServiceBooking(body.service_booking);
      if (!checked.ok) {
        return res.status(400).json({ message: checked.error, code: "INVALID_SERVICE_BOOKING" });
      }
      writes.push({ key: "service_booking", value: checked.value });
    }

    if (!writes.length) {
      return res.status(400).json({
        message:
          "Nothing to update (oncall_phones, support_phone, phone_countries, service_areas, service_booking)",
        code: "NO_CHANGES",
      });
    }

    const adminId = req.user?.id || req.user?._id || null;
    for (const { key, value } of writes) {
      const before = await OpsSetting.findOne({ key }).lean();
      let row;
      if (value == null) {
        row = before;
        if (before) await OpsSetting.deleteOne({ _id: before._id });
      } else {
        row = await OpsSetting.findOneAndUpdate(
          { key },
          { $set: { value, updatedBy: adminId } },
          { new: true, upsert: true, setDefaultsOnInsert: true }
        );
      }
      if (row) {
        await recordAudit({
          req,
          action: "ops_settings.update",
          entityType: "ops_setting",
          entityId: row._id,
          changes: {
            key,
            value: { from: before ? before.value : null, to: value },
          },
        });
      }
    }
    clearOpsSettingsCache();

    const effective = await getEffectiveOpsSettings();
    if (writes.some((w) => w.key === "service_booking")) {
      // Photos replaced or never used: not worth failing the save over.
      removeUnusedServicePhotos(effective.service_booking.value.services).catch((err) =>
        captureHandledError(err, req)
      );
    }
    res.json({ message: "Ops settings updated", settings: effective, env_defaults: envDefaults() });
  } catch (err) {
    captureHandledError(err, req);
    res.status(500).json({ message: "Failed to update ops settings", error: err.message });
  }
}

module.exports = { getOpsSettings, getOpsSettingsMeta, updateOpsSettings, uploadServicePhoto };
