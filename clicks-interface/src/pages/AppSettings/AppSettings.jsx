import React, { useEffect, useMemo, useState } from "react";
import PrimaryButton from "../../components/PrimaryButton.jsx";
import {
  useGetOpsSettingsMetaQuery,
  useGetOpsSettingsQuery,
  useUpdateOpsSettingsMutation,
} from "../../store/opsSettingsApi";
import {
  areaMapUrl,
  areasPayload,
  areasToForm,
  filterCountries,
  MAX_ONCALL_NUMBERS,
  newAreaRow,
  phoneModeOf,
  phonePolicyPayload,
  sosOffEverywhere,
  supportNumbersPayload,
  validateAreas,
  validatePhonePolicy,
  validateSupportNumbers,
} from "./settingsForm.js";
import "../Payments/Payments.css";
import "./AppSettings.css";

const SOURCE_LABEL = {
  admin: "Set here",
  env: "From the server configuration",
  default: "Default",
  none: "Not set",
};

function SourceBadge({ source }) {
  return (
    <span className={`pay-badge pay-badge--${source === "admin" ? "info" : "muted"}`}>
      {SOURCE_LABEL[source] || source}
    </span>
  );
}

function useSave() {
  const [update, { isLoading }] = useUpdateOpsSettingsMutation();
  const [message, setMessage] = useState(null); // { tone, text }
  async function save(body, okText) {
    setMessage(null);
    try {
      await update(body).unwrap();
      setMessage({ tone: "success", text: okText });
      return true;
    } catch (err) {
      setMessage({ tone: "danger", text: err?.data?.message || "Could not save" });
      return false;
    }
  }
  return { save, saving: isLoading, message, setMessage };
}

/** The number customers are told to call, and who gets the SMS when an SOS waits. */
function SupportNumbersCard({ support, oncall }) {
  const [supportText, setSupportText] = useState("");
  const [oncallText, setOncallText] = useState("");
  const { save, saving, message } = useSave();

  // Only a value set here is editable; one from the server configuration is
  // shown as a hint so saving does not silently copy it into the admin value.
  useEffect(() => {
    setSupportText(support?.source === "admin" ? support.value || "" : "");
  }, [support]);
  useEffect(() => {
    setOncallText(oncall?.source === "admin" ? (oncall.value || []).join("\n") : "");
  }, [oncall]);

  const errors = validateSupportNumbers(supportText, oncallText);
  const inherited = (setting, shown) =>
    setting?.source === "env" && shown ? `Now using ${shown} from the server configuration.` : null;
  const supportHint = inherited(support, support?.value);
  const oncallHint = inherited(oncall, (oncall?.value || []).join(", "));
  const noSupport = support && !support.value;
  const noOncall = oncall && !(oncall.value || []).length;

  return (
    <section className="as-card">
      <div className="as-card-head">
        <div>
          <h2 className="as-card-title">Support and on-call numbers</h2>
          <p className="pay-page-intro">
            The number customers call from the app, and the people who are texted when an SOS has
            waited too long without an answer.
          </p>
        </div>
        {support && <SourceBadge source={support.source} />}
      </div>

      {noSupport && (
        <div className="pay-banner pay-banner--pending">
          No support number is set. The app dials the number built into it, which may be out of date.
        </div>
      )}
      {noOncall && (
        <div className="pay-banner pay-banner--pending">
          No on-call number is set. Nobody is texted when an SOS goes unanswered.
        </div>
      )}

      <div className="as-fields">
      <div className="pay-field">
        <span className="pay-field-label">Support number (every "Call us" button in the customer app)</span>
        <input
          type="tel"
          placeholder="+974 0000 0000"
          value={supportText}
          onChange={(e) => setSupportText(e.target.value)}
        />
        {supportHint && <span className="pay-sub">{supportHint}</span>}
      </div>
      <div className="pay-field">
        <span className="pay-field-label">On-call numbers (one per line, up to {MAX_ONCALL_NUMBERS})</span>
        <textarea
          rows={3}
          placeholder={"+974 0000 0001\n+974 0000 0002"}
          value={oncallText}
          onChange={(e) => setOncallText(e.target.value)}
        />
        {oncallHint && <span className="pay-sub">{oncallHint}</span>}
      </div>
      </div>

      <p className="pay-hint">
        Call the support number yourself after saving, at the hour it is least likely to be answered.
        Leaving a field empty removes the number set here and falls back to the server configuration.
      </p>
      {errors.map((e) => (
        <p key={e} className="pay-error">{e}</p>
      ))}
      {message && <div className={`pay-banner pay-banner--${message.tone}`}>{message.text}</div>}
      <div className="as-actions">
        <PrimaryButton
          width="200px"
          disabled={saving || errors.length > 0}
          onClick={() =>
            save(supportNumbersPayload(supportText, oncallText), "Saved. The app picks this up within a minute.")
          }
        >
          {saving ? "Saving…" : "Save numbers"}
        </PrimaryButton>
      </div>
    </section>
  );
}

/** Which countries' phone numbers customers may sign up and get codes on. */
function PhoneCountriesCard({ setting, countries }) {
  const [mode, setMode] = useState("qatar");
  const [codes, setCodes] = useState(["+974"]);
  const [search, setSearch] = useState("");
  const { save, saving, message } = useSave();

  useEffect(() => {
    if (!setting) return;
    setMode(phoneModeOf(setting.value));
    setCodes(setting.value?.codes?.length ? setting.value.codes : ["+974"]);
  }, [setting]);

  const shown = useMemo(() => filterCountries(countries, search), [countries, search]);
  const errors = validatePhonePolicy(mode, codes);
  const toggle = (code) =>
    setCodes((prev) => (prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]));
  const nameOf = (code) => countries.find((c) => c.dial_code === code)?.name || code;

  return (
    <section className="as-card">
      <div className="as-card-head">
        <div>
          <h2 className="as-card-title">Customer phone numbers</h2>
          <p className="pay-page-intro">
            Which countries' numbers customers can sign up with and receive verification codes on.
            Existing customers can always sign in.
          </p>
        </div>
        {setting && <SourceBadge source={setting.source} />}
      </div>

      <div className="as-radios">
        <label className="pay-radio">
          <input type="radio" checked={mode === "qatar"} onChange={() => setMode("qatar")} />
          Qatar only (+974)
        </label>
        <label className="pay-radio">
          <input type="radio" checked={mode === "list"} onChange={() => setMode("list")} />
          Selected countries
        </label>
        <label className="pay-radio">
          <input type="radio" checked={mode === "all"} onChange={() => setMode("all")} />
          All countries
        </label>
      </div>

      {mode === "all" && (
        <div className="pay-banner pay-banner--pending">
          Any international number will be able to request SMS codes. That raises SMS cost and the risk
          of fake sign-ups from premium-rate numbers. Prefer "Selected countries" unless you need this.
        </div>
      )}

      {mode === "list" && (
        <>
          <div className="as-chips">
            {codes.length === 0 && <span className="pay-sub">No country selected.</span>}
            {codes.map((code) => (
              <button key={code} type="button" className="as-chip" onClick={() => toggle(code)} title="Remove">
                {nameOf(code)} {code} <span aria-hidden="true">×</span>
              </button>
            ))}
          </div>
          <div className="pay-field">
            <input
              type="text"
              placeholder="Search a country or code (e.g. India, +91)"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div className="as-country-list">
            {shown.map((c) => (
              <label key={c.dial_code} className="as-country">
                <input type="checkbox" checked={codes.includes(c.dial_code)} onChange={() => toggle(c.dial_code)} />
                <span>{c.name}</span>
                <span className="pay-sub">{c.dial_code}</span>
              </label>
            ))}
            {shown.length === 0 && <span className="pay-sub">No country matches.</span>}
          </div>
        </>
      )}

      <p className="pay-hint">
        Check with your SMS provider that it delivers to every country you allow, and send yourself a
        test code after changing this.
      </p>
      {errors.map((e) => (
        <p key={e} className="pay-error">{e}</p>
      ))}
      {message && <div className={`pay-banner pay-banner--${message.tone}`}>{message.text}</div>}
      <div className="as-actions">
        <PrimaryButton
          width="200px"
          disabled={saving || errors.length > 0}
          onClick={() => save({ phone_countries: phonePolicyPayload(mode, codes) }, "Saved. The app picks this up within a minute.")}
        >
          {saving ? "Saving…" : "Save phone countries"}
        </PrimaryButton>
      </div>
    </section>
  );
}

const BOUND_LABELS = [
  ["maxLat", "North (max latitude)"],
  ["minLat", "South (min latitude)"],
  ["minLng", "West (min longitude)"],
  ["maxLng", "East (max longitude)"],
];

/** Where customers can request SOS and book services. */
function ServiceAreasCard({ setting, presets }) {
  const [rows, setRows] = useState([]);
  const [preset, setPreset] = useState("");
  const { save, saving, message } = useSave();

  useEffect(() => {
    if (setting) setRows(areasToForm(setting.value));
  }, [setting]);

  const errors = validateAreas(rows);
  const patch = (key, change) => setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...change } : r)));
  const patchBound = (key, field, value) =>
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, bounds: { ...r.bounds, [field]: value } } : r)));
  const unusedPresets = presets.filter((p) => !rows.some((r) => r.id === p.id));

  function addArea() {
    const chosen = presets.find((p) => p.id === preset) || null;
    setRows((prev) => [...prev, newAreaRow(chosen, prev)]);
    setPreset("");
  }

  async function onSave() {
    if (
      sosOffEverywhere(rows) &&
      !window.confirm("SOS is switched off in every area. Customers will not be able to request SOS anywhere. Save anyway?")
    ) {
      return;
    }
    await save({ service_areas: areasPayload(rows) }, "Saved. The app and the API pick this up within a minute.");
  }

  return (
    <section className="as-card">
      <div className="as-card-head">
        <div>
          <h2 className="as-card-title">Service areas</h2>
          <p className="pay-page-intro">
            Where customers can request SOS and book services. A request from outside every area is
            refused. Each area is a rectangle on the map; switch SOS and services on per area.
          </p>
        </div>
        {setting && <SourceBadge source={setting.source} />}
      </div>

      {rows.map((row) => {
        const mapUrl = areaMapUrl(row);
        return (
          <div key={row.key} className="as-area">
            <div className="as-area-head">
              <div className="pay-field as-area-name">
                <span className="pay-field-label">Area name</span>
                <input type="text" value={row.name} onChange={(e) => patch(row.key, { name: e.target.value })} />
              </div>
              <div className="pay-field as-area-country">
                <span className="pay-field-label">Country code</span>
                <input
                  type="text"
                  maxLength={2}
                  placeholder="QA"
                  value={row.country}
                  onChange={(e) => patch(row.key, { country: e.target.value.toUpperCase() })}
                />
              </div>
              <label className="as-switch">
                <input type="checkbox" checked={row.sos} onChange={(e) => patch(row.key, { sos: e.target.checked })} />
                <strong>SOS</strong>
              </label>
              <label className="as-switch">
                <input
                  type="checkbox"
                  checked={row.services}
                  onChange={(e) => patch(row.key, { services: e.target.checked })}
                />
                <strong>Services</strong>
              </label>
              <button
                type="button"
                className="pay-small-btn"
                onClick={() => setRows((prev) => prev.filter((r) => r.key !== row.key))}
              >
                Remove
              </button>
            </div>
            <div className="as-bounds">
              {BOUND_LABELS.map(([field, label]) => (
                <div key={field} className="pay-field">
                  <span className="pay-field-label">{label}</span>
                  <input
                    type="number"
                    step="0.01"
                    value={row.bounds[field]}
                    onChange={(e) => patchBound(row.key, field, e.target.value)}
                  />
                </div>
              ))}
            </div>
            <div className="as-area-foot">
              <span className={`pay-badge pay-badge--${row.sos ? "success" : "muted"}`}>
                {row.sos ? "SOS on" : "SOS off"}
              </span>
              <span className={`pay-badge pay-badge--${row.services ? "success" : "muted"}`}>
                {row.services ? "Services on" : "Services off"}
              </span>
              {mapUrl && (
                <a className="pay-link" href={mapUrl} target="_blank" rel="noreferrer">
                  Open the middle of this area in Google Maps
                </a>
              )}
            </div>
          </div>
        );
      })}

      <div className="as-add">
        <select value={preset} onChange={(e) => setPreset(e.target.value)}>
          <option value="">Custom area (empty)</option>
          {unusedPresets.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} (approximate rectangle)
            </option>
          ))}
        </select>
        <button type="button" className="pay-small-btn" onClick={addArea}>
          + Add area
        </button>
      </div>
      <p className="pay-hint">
        New areas are added switched off. The country rectangles are rough outlines that reach past the
        border; tighten them to the cities you actually serve. Dispatchers and technicians for a new
        area must be set up before you switch SOS on there.
      </p>
      {errors.map((e) => (
        <p key={e} className="pay-error">{e}</p>
      ))}
      {message && <div className={`pay-banner pay-banner--${message.tone}`}>{message.text}</div>}
      <div className="as-actions">
        <PrimaryButton width="200px" disabled={saving || errors.length > 0} onClick={onSave}>
          {saving ? "Saving…" : "Save service areas"}
        </PrimaryButton>
      </div>
    </section>
  );
}

/** Full-admin: settings the customer app reads without a deploy. */
function AppSettings() {
  const { data, isLoading, error } = useGetOpsSettingsQuery();
  const { data: meta } = useGetOpsSettingsMetaQuery();
  const settings = data?.settings;

  return (
    <div className="admin-page admin-page--scroll pay-page">
      <div className="admin-page-header">
        <div>
          <h1 className="admin-page-title">App Settings</h1>
          <p className="pay-page-intro">
            Who can sign up and where the service is offered. Changes apply without a new app release.
          </p>
        </div>
      </div>
      {isLoading && <p>Loading…</p>}
      {error && <p className="pay-error">{error?.data?.message || "Failed to load settings"}</p>}
      {settings && (
        <>
          <SupportNumbersCard support={settings.support_phone} oncall={settings.oncall_phones} />
          <PhoneCountriesCard setting={settings.phone_countries} countries={meta?.dial_codes || []} />
          <ServiceAreasCard setting={settings.service_areas} presets={meta?.service_area_presets || []} />
        </>
      )}
    </div>
  );
}

export default AppSettings;
