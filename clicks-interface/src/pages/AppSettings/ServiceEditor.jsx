import React, { useState } from "react";
import PrimaryButton from "../../components/PrimaryButton.jsx";
import { useUploadServicePhotoMutation } from "../../store/opsSettingsApi";
import {
  SERVICE_GROUP_LABELS,
  servicePhotoSrc,
  shrinkServicePhoto,
  validateService,
} from "./settingsForm.js";

/** The service as the app's Services tab draws it: photo, name, short line. */
export function ServicePreview({ row, arabic = false }) {
  const src = servicePhotoSrc(row);
  const name = arabic ? row.name_ar : row.name_en;
  const line = arabic ? row.desc_ar : row.desc_en;
  return (
    <div
      className={`as-preview${src ? "" : " as-preview--plain"}`}
      dir={arabic ? "rtl" : "ltr"}
      lang={arabic ? "ar" : "en"}
      style={src ? { backgroundImage: `url("${src}")` } : undefined}
    >
      <div className="as-preview-text">
        <strong>{name || (arabic ? "الاسم" : "Name")}</strong>
        {line && <span>{line}</span>}
      </div>
      <span className="as-preview-book">{arabic ? "احجز" : "Book"}</span>
    </div>
  );
}

/**
 * Add or change one service: names and short lines in both languages, the
 * filter group, the job type a booking becomes, and the photo. Saving here
 * saves the whole list.
 */
export default function ServiceEditor({
  initial,
  isNew,
  jobTypes,
  groups,
  others,
  onCancel,
  onSave,
  onRemove,
}) {
  const [row, setRow] = useState(initial);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [photoNote, setPhotoNote] = useState(null);
  const [upload, { isLoading: uploading }] = useUploadServicePhotoMutation();

  const problems = validateService(row, others);
  const set = (key) => (e) => setRow((r) => ({ ...r, [key]: e.target.value }));

  async function choosePhoto(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setPhotoNote(null);
    try {
      const data = await shrinkServicePhoto(file);
      const saved = await upload(data).unwrap();
      setRow((r) => ({ ...r, photo: saved.id }));
      setPhotoNote("Photo ready. It goes live when you save.");
    } catch (err) {
      setPhotoNote(err?.data?.message || err?.message || "Could not upload the photo");
    }
  }

  async function submit() {
    setTouched(true);
    if (problems.length) return;
    setBusy(true);
    setError(null);
    const failed = await onSave(row);
    setBusy(false);
    if (failed) setError(failed);
  }

  async function remove() {
    if (!window.confirm(`Remove "${row.name_en}" from the app? Bookings already made keep their name.`)) return;
    setBusy(true);
    setError(null);
    const failed = await onRemove();
    setBusy(false);
    if (failed) setError(failed);
  }

  const groupOptions = groups?.length ? groups : Object.keys(SERVICE_GROUP_LABELS);
  const typeOptions = jobTypes?.length ? jobTypes : row.job_type ? [row.job_type] : [];

  return (
    <div className="confirmation-modal-backdrop" role="presentation">
      <div
        className="confirmation-modal pay-modal pay-modal--wide as-editor"
        role="dialog"
        aria-modal="true"
        aria-labelledby="as-editor-title"
      >
        <button className="confirmation-modal-close" onClick={onCancel} aria-label="Close">
          <span className="confirmation-modal-close-x">&#10005;</span>
        </button>
        <div className="pay-modal-body">
          <div className="confirmation-modal-title" id="as-editor-title">
            {isNew ? "Add a service" : `Edit ${initial.name_en}`}
          </div>
          {isNew && (
            <p className="pay-hint">
              The English name is also the service&apos;s code, which bookings, jobs and packages
              keep. You can change the name later; the code stays.
            </p>
          )}

          <div className="as-editor-grid">
            <label className="pay-field">
              <span className="pay-field-label">Name in English</span>
              <input value={row.name_en} onChange={set("name_en")} maxLength={40} />
            </label>
            <label className="pay-field">
              <span className="pay-field-label">Name in Arabic</span>
              <input value={row.name_ar} onChange={set("name_ar")} maxLength={40} dir="rtl" lang="ar" />
            </label>
            <label className="pay-field">
              <span className="pay-field-label">Short line in English</span>
              <input value={row.desc_en} onChange={set("desc_en")} maxLength={80} />
            </label>
            <label className="pay-field">
              <span className="pay-field-label">Short line in Arabic</span>
              <input value={row.desc_ar} onChange={set("desc_ar")} maxLength={80} dir="rtl" lang="ar" />
            </label>
            <label className="pay-field">
              <span className="pay-field-label">Filter group in the app</span>
              <select value={row.group} onChange={set("group")}>
                {groupOptions.map((g) => (
                  <option key={g} value={g}>
                    {SERVICE_GROUP_LABELS[g] || g}
                  </option>
                ))}
              </select>
            </label>
            <label className="pay-field">
              <span className="pay-field-label">A booking becomes the job type</span>
              <select value={row.job_type} onChange={set("job_type")}>
                {!row.job_type && <option value="">Choose…</option>}
                {typeOptions.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
              <span className="pay-sub">Technicians with this skill are offered the job.</span>
            </label>
          </div>

          <div className="as-editor-photo">
            <div className="as-editor-previews">
              <ServicePreview row={row} />
              <ServicePreview row={row} arabic />
            </div>
            <div className="as-editor-photo-tools">
              <label className="as-file-button">
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={choosePhoto}
                  disabled={uploading}
                />
                {uploading ? "Uploading…" : row.photo ? "Choose another photo" : "Upload a photo"}
              </label>
              {row.photo && (
                <button
                  type="button"
                  className="as-link-button"
                  onClick={() => {
                    setRow((r) => ({ ...r, photo: null }));
                    setPhotoNote(null);
                  }}
                >
                  {row.custom ? "Remove the photo" : "Use the app's own photo"}
                </button>
              )}
              <p className="pay-sub">
                Cropped to the card&apos;s shape (3:2) and shrunk to 900 × 600.
                {!row.photo && row.custom && " Without a photo the app shows a plain red card."}
              </p>
              {photoNote && <p className="pay-sub" role="status">{photoNote}</p>}
            </div>
          </div>

          {touched &&
            problems.map((p) => (
              <p key={p} className="pay-error">
                {p}
              </p>
            ))}
          {error && <div className="pay-banner pay-banner--danger">{error}</div>}

          <div className="as-editor-actions">
            {onRemove && (
              <button type="button" className="as-danger-button" onClick={remove} disabled={busy}>
                Remove this service
              </button>
            )}
            <span className="as-editor-spacer" />
            <button type="button" className="as-plain-button" onClick={onCancel} disabled={busy}>
              Cancel
            </button>
            <PrimaryButton width="160px" onClick={submit} disabled={busy || uploading}>
              {busy ? "Saving…" : isNew ? "Add service" : "Save"}
            </PrimaryButton>
          </div>
        </div>
      </div>
    </div>
  );
}
