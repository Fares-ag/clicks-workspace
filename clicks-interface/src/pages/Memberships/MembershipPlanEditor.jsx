import React, { useMemo, useState } from "react";
import {
  useCreateMembershipPlanMutation,
  useUpdateMembershipPlanMutation,
} from "../../store/membershipPlanApi";
import { CheckIcon, Dialog, InfoIcon, PlusIcon, Switch, TrashIcon } from "./packageUi.jsx";
import {
  INTERVALS,
  PERIODS,
  categoryOptions,
  emptyIncluded,
  formToPayload,
  planToForm,
  serviceOptions,
  validatePlanForm,
} from "./planForm.js";
import { curCode } from "../../utils/market";

function ServicePicker({ options, selected, onChange, emergency = [] }) {
  const toggle = (name) =>
    onChange(selected.includes(name) ? selected.filter((t) => t !== name) : [...selected, name]);
  return (
    <div className="pk-chips">
      {options.map((name) => {
        const on = selected.includes(name);
        return (
          <label key={name} className={`pk-chip${on ? " on" : ""}`}>
            <input type="checkbox" checked={on} onChange={() => toggle(name)} />
            <span className="pk-chip-mark">
              <CheckIcon />
            </span>
            {name}
            {emergency.includes(name) && <span className="pk-tag">emergency</span>}
          </label>
        );
      })}
    </div>
  );
}

/** A setting explained in words, with its switch on the right. */
function ToggleRow({ title, text, checked, onChange }) {
  return (
    <label className="pk-toggle">
      <span className="pk-toggle-text">
        <strong>{title}</strong>
        {text && <span>{text}</span>}
      </span>
      <Switch checked={checked} onChange={onChange} />
    </label>
  );
}

function BillingOption({ label, row, onChange, options, emergency }) {
  const set = (patch) => onChange({ ...row, ...patch });
  const setIncluded = (idx, patch) =>
    set({ included: row.included.map((inc, i) => (i === idx ? { ...inc, ...patch } : inc)) });

  return (
    <div className={`pk-billing${row.enabled ? " is-on" : ""}`}>
      <label className="pk-billing-head">
        <span className="pk-toggle-text">
          <strong>Offer {label.toLowerCase()} billing</strong>
          {!row.enabled && <span>Not offered to customers.</span>}
        </span>
        <Switch checked={row.enabled} onChange={(enabled) => set({ enabled })} />
      </label>
      {row.enabled && (
        <div className="pk-billing-body">
          <div className="pk-row">
            <label className="pk-field">
              <span className="pk-label">Price</span>
              <span className="pk-affix">
                <span>{curCode()}</span>
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.01"
                  value={row.priceQar}
                  onChange={(e) => set({ priceQar: e.target.value })}
                />
              </span>
            </label>
            <label className="pk-field">
              <span className="pk-label">Length</span>
              <span className="pk-affix">
                <input
                  type="number"
                  inputMode="numeric"
                  min="1"
                  max="60"
                  step="1"
                  value={row.durationMonths}
                  onChange={(e) => set({ durationMonths: e.target.value })}
                />
                <span>months</span>
              </span>
            </label>
          </div>

          <div className="pk-section-head">
            <h3>Included services</h3>
            <p>Free for members, up to the quantity. Leave empty if they only get the discount.</p>
          </div>

          {row.included.map((inc, idx) => (
            <div key={inc.id} className="pk-item">
              <div className="pk-item-head">
                <span>Included service {idx + 1}</span>
                <button
                  type="button"
                  className="pk-btn pk-btn--quiet is-danger"
                  onClick={() => set({ included: row.included.filter((_, i) => i !== idx) })}
                >
                  <TrashIcon />
                  Remove
                </button>
              </div>
              <div className="pk-item-row">
                <label className="pk-field">
                  <span className="pk-label">Quantity</span>
                  <input
                    className="pk-input"
                    type="number"
                    inputMode="numeric"
                    min="1"
                    step="1"
                    value={inc.quota}
                    onChange={(e) => setIncluded(idx, { quota: e.target.value })}
                  />
                </label>
                <label className="pk-field">
                  <span className="pk-label">How often</span>
                  <select
                    className="pk-input"
                    value={inc.per || "period"}
                    onChange={(e) => setIncluded(idx, { per: e.target.value })}
                  >
                    {PERIODS.map((p) => (
                      <option key={p.key} value={p.key}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                  <span className="pk-hint">
                    "Every week" and "Every month" start again on the day of the week or month the
                    customer bought the package; what is not used by then is lost.
                  </span>
                </label>
                <label className="pk-field">
                  <span className="pk-label">
                    Counter name <em>(optional)</em>
                  </span>
                  <input
                    className="pk-input"
                    type="text"
                    placeholder="e.g. wash"
                    value={inc.bucket}
                    onChange={(e) => setIncluded(idx, { bucket: e.target.value })}
                  />
                  <span className="pk-hint">
                    Leave empty unless a member's usage history already relies on it.
                  </span>
                </label>
              </div>
              <div className="pk-field">
                <span className="pk-label">Any of these services uses up the quantity</span>
                <ServicePicker
                  options={options}
                  selected={inc.serviceTypes}
                  emergency={emergency}
                  onChange={(serviceTypes) => setIncluded(idx, { serviceTypes })}
                />
              </div>
            </div>
          ))}
          <button
            type="button"
            className="pk-add"
            onClick={() => set({ included: [...row.included, emptyIncluded()] })}
          >
            <PlusIcon />
            Add included service
          </button>
        </div>
      )}
    </div>
  );
}

/** Create or edit one membership package. */
function MembershipPlanEditor({ plan, meta, nextSortOrder = 0, onClose, onSaved }) {
  const isNew = !plan;
  const [form, setForm] = useState(() => planToForm(plan, meta, nextSortOrder));
  const [serverErrors, setServerErrors] = useState([]);
  const [showErrors, setShowErrors] = useState(false);
  const [createPlan, { isLoading: creating }] = useCreateMembershipPlanMutation();
  const [updatePlan, { isLoading: updating }] = useUpdateMembershipPlanMutation();
  const saving = creating || updating;

  const options = useMemo(() => serviceOptions(meta, form), [meta, form]);
  const emergency = meta?.emergencyServiceTypes || [];
  const errors = validatePlanForm(form, meta?.limits);
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const setBilling = (key, row) =>
    setForm((f) => ({ ...f, intervals: { ...f.intervals, [key]: row } }));

  const members = plan?.activeMembers || 0;
  const emergencyChanged = !isNew && form.coversEmergency !== (plan.coversEmergency === true);
  const codeChanged = !isNew && form.code.trim().toLowerCase() !== plan.code;

  async function save() {
    setShowErrors(true);
    setServerErrors([]);
    if (errors.length) return;
    const body = formToPayload(form);
    try {
      const res = isNew
        ? await createPlan(body).unwrap()
        : await updatePlan({ id: plan.id, ...body }).unwrap();
      onSaved?.(res.plan);
    } catch (err) {
      const data = err?.data || {};
      setServerErrors(data.errors?.length ? data.errors : [data.message || "Could not save the package"]);
    }
  }

  const shownErrors = [...(showErrors ? errors : []), ...serverErrors];

  return (
    <Dialog
      title={isNew ? "New membership package" : `Edit ${plan.name_en}`}
      sub={
        !isNew && (
          <>
            <code className="pk-code">{plan.code}</code>
            {members === 0 ? "No active members" : `${members} active member${members === 1 ? "" : "s"}`}
          </>
        )
      }
      onClose={onClose}
      busy={saving}
      errors={
        shownErrors.length > 0 && (
          <ul className="pk-errors" role="alert">
            {shownErrors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        )
      }
      foot={
        <>
          <button type="button" className="pk-btn pk-btn--secondary" onClick={onClose} disabled={saving}>
            Cancel
          </button>
          <button type="button" className="pk-btn pk-btn--primary" onClick={save} disabled={saving}>
            {saving ? "Saving…" : isNew ? "Create package" : "Save changes"}
          </button>
        </>
      }
    >
      {!isNew && members > 0 && (
        <div className="pk-note">
          <InfoIcon />
          <span>
            {members === 1 ? "1 active member keeps" : `${members} active members keep`} the price,
            discount and included services they bought. Changes apply to new purchases.
          </span>
        </div>
      )}

      <section className="pk-section">
        <div className="pk-section-head">
          <h3>Package</h3>
          <p>How the package is named, what kind it is and where it sits in the app.</p>
        </div>
        <div className="pk-row">
          <label className="pk-field">
            <span className="pk-label">Name (English)</span>
            <input
              className="pk-input"
              type="text"
              value={form.name_en}
              onChange={(e) => set({ name_en: e.target.value })}
            />
          </label>
          <label className="pk-field">
            <span className="pk-label">
              Name (Arabic) <em>(shown in the Arabic app)</em>
            </span>
            <input
              className="pk-input"
              type="text"
              dir="rtl"
              lang="ar"
              value={form.name_ar}
              onChange={(e) => set({ name_ar: e.target.value })}
            />
          </label>
          <label className="pk-field">
            <span className="pk-label">Kind of package</span>
            <select
              className="pk-input"
              value={form.category}
              onChange={(e) => set({ category: e.target.value })}
            >
              {categoryOptions(meta).map((c) => (
                <option key={c.code} value={c.code}>
                  {c.name_en}
                </option>
              ))}
            </select>
            <span className="pk-hint">
              Customers filter by kind, and a car can hold one package of each kind at a time.
            </span>
          </label>
          <label className="pk-field">
            <span className="pk-label">Code</span>
            <input
              className="pk-input"
              type="text"
              placeholder="e.g. gold"
              autoCapitalize="none"
              spellCheck={false}
              value={form.code}
              onChange={(e) => set({ code: e.target.value })}
            />
            <span className="pk-hint">Internal id, lowercase. Not shown to customers.</span>
          </label>
          <label className="pk-field">
            <span className="pk-label">Order in the app</span>
            <input
              className="pk-input"
              type="number"
              inputMode="numeric"
              step="1"
              value={form.sortOrder}
              onChange={(e) => set({ sortOrder: e.target.value })}
            />
            <span className="pk-hint">Lower numbers are listed first.</span>
          </label>
        </div>
        <div className="pk-row">
          <label className="pk-field">
            <span className="pk-label">
              Description (English) <em>(optional)</em>
            </span>
            <textarea
              className="pk-input"
              rows={2}
              maxLength={600}
              placeholder="e.g. Three full washes every week and a polish once a month."
              value={form.description_en}
              onChange={(e) => set({ description_en: e.target.value })}
            />
          </label>
          <label className="pk-field">
            <span className="pk-label">
              Description (Arabic) <em>(optional)</em>
            </span>
            <textarea
              className="pk-input"
              rows={2}
              maxLength={600}
              dir="rtl"
              lang="ar"
              value={form.description_ar}
              onChange={(e) => set({ description_ar: e.target.value })}
            />
            <span className="pk-hint">One or two lines shown under the name where customers choose a package.</span>
          </label>
        </div>
        {codeChanged && (
          <div className="pk-note">
            <InfoIcon />
            <span>
              Existing memberships keep the old code in their records; reports filtered by code will
              show both.
            </span>
          </div>
        )}
        <ToggleRow
          title="On sale in the customer app"
          text="Taking a package off sale hides it from customers. Existing members keep their membership until it ends."
          checked={form.active}
          onChange={(active) => set({ active })}
        />
      </section>

      <section className="pk-section">
        <div className="pk-section-head">
          <h3>Discount</h3>
          <p>What members pay less on the services you tick.</p>
        </div>
        <label className="pk-field pk-field--narrow">
          <span className="pk-label">Discount</span>
          <span className="pk-affix">
            <input
              type="number"
              inputMode="numeric"
              min="0"
              max="100"
              step="1"
              value={form.discountPercent}
              onChange={(e) => set({ discountPercent: e.target.value })}
            />
            <span>%</span>
          </span>
        </label>
        <div className="pk-field">
          <div className="pk-label-row">
            <span className="pk-label">Discounted services</span>
            <span className="pk-label-actions">
              <button
                type="button"
                className="pk-btn pk-btn--quiet"
                onClick={() => set({ eligibleServiceTypes: [...options] })}
              >
                Select all
              </button>
              <button
                type="button"
                className="pk-btn pk-btn--quiet"
                onClick={() => set({ eligibleServiceTypes: [] })}
              >
                Clear
              </button>
            </span>
          </div>
          <ServicePicker
            options={options}
            selected={form.eligibleServiceTypes}
            emergency={emergency}
            onChange={(eligibleServiceTypes) => set({ eligibleServiceTypes })}
          />
        </div>
        <ToggleRow
          title="Also cover emergency services"
          text="SOS, towing, jump start and breakdown. Off by default: emergency jobs are charged in full even for members."
          checked={form.coversEmergency}
          onChange={(coversEmergency) => set({ coversEmergency })}
        />
        {emergencyChanged && members > 0 && (
          <div className="pk-note pk-note--warn">
            <InfoIcon />
            <span>
              Unlike the other settings, this applies to the {members} existing member
              {members === 1 ? "" : "s"} immediately (except memberships with their own override).
            </span>
          </div>
        )}
      </section>

      <section className="pk-section">
        <div className="pk-section-head">
          <h3>Billing options</h3>
          <p>The prices customers can choose from. A package on sale needs at least one.</p>
        </div>
        {INTERVALS.map(({ key, label }) => (
          <BillingOption
            key={key}
            label={label}
            row={form.intervals[key]}
            options={options}
            emergency={emergency}
            onChange={(row) => setBilling(key, row)}
          />
        ))}
      </section>
    </Dialog>
  );
}

export default MembershipPlanEditor;
