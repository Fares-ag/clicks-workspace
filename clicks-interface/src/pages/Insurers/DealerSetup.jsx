import React, { useState } from "react";
import {
  useCreateDealerBranchMutation,
  useCreateDealerPlanMutation,
  useDeleteDealerBranchMutation,
  useDeleteDealerPlanMutation,
  useGetDealerBranchesQuery,
  useGetDealerPlansQuery,
  useUpdateDealerBranchMutation,
  useUpdateDealerPlanMutation,
} from "../../store/dealersApi";
import { JOB_TYPES, jobTypeLabel } from "../../constants/jobTypes";
import { curShort } from "../../utils/market";
import "../BusinessManagement/Businesses.css";
import "./Insurers.css";

const emptyPlan = {
  name: "",
  brands: "",
  months: "12",
  coveredServices: [],
  visitLimit: "",
  towLimit: "",
  partsIncluded: false,
  pricePerCar: "0",
  waitingDays: "",
  isActive: true,
};

const emptyBranch = {
  type: "showroom",
  name: "",
  address: "",
  lat: "",
  lng: "",
  brands: "",
  hours: "",
  phone: "",
  isActive: true,
};

const BRANCH_TYPE = { showroom: "Showroom", service_centre: "Service centre" };
const limitText = (n) => (n == null ? "No limit" : String(n));
const brandsText = (list) => (list && list.length ? list.join(", ") : "Every brand");

function Field({ id, label, children }) {
  return (
    <div className="biz-field">
      <label htmlFor={id}>{label}</label>
      {children}
    </div>
  );
}

function PlanForm({ insurerId, plan, jobTypes, onClose }) {
  const [form, setForm] = useState(() =>
    plan
      ? {
          name: plan.name,
          brands: (plan.brands || []).join(", "),
          months: String(plan.months || ""),
          coveredServices: plan.coveredServices || [],
          visitLimit: plan.visitLimit == null ? "" : String(plan.visitLimit),
          towLimit: plan.towLimit == null ? "" : String(plan.towLimit),
          partsIncluded: !!plan.partsIncluded,
          pricePerCar: String(plan.pricePerCar ?? 0),
          waitingDays: plan.waitingDays == null ? "" : String(plan.waitingDays),
          isActive: plan.isActive !== false,
        }
      : emptyPlan
  );
  const [error, setError] = useState("");
  const [createPlan, { isLoading: creating }] = useCreateDealerPlanMutation();
  const [updatePlan, { isLoading: saving }] = useUpdateDealerPlanMutation();
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.type === "checkbox" ? e.target.checked : e.target.value });
  const toggle = (type) =>
    setForm({
      ...form,
      coveredServices: form.coveredServices.includes(type)
        ? form.coveredServices.filter((s) => s !== type)
        : [...form.coveredServices, type],
    });

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    const body = {
      name: form.name.trim(),
      brands: form.brands,
      months: form.months,
      coveredServices: form.coveredServices,
      visitLimit: form.visitLimit === "" ? null : form.visitLimit,
      towLimit: form.towLimit === "" ? null : form.towLimit,
      partsIncluded: form.partsIncluded,
      pricePerCar: form.pricePerCar,
      waitingDays: form.waitingDays === "" ? null : form.waitingDays,
      isActive: form.isActive,
    };
    try {
      if (plan) await updatePlan({ insurerId, planId: plan.id, ...body }).unwrap();
      else await createPlan({ insurerId, ...body }).unwrap();
      onClose();
    } catch (err) {
      setError(err?.data?.message || "The plan could not be saved.");
    }
  };

  return (
    <div className="biz-modal-backdrop" onClick={onClose}>
      <form className="biz-modal" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <h2 className="biz-section-title">{plan ? "Change cover plan" : "Add cover plan"}</h2>
        <div className="ins-modal-fields">
          <Field id="plan-name" label="Name *">
            <input id="plan-name" value={form.name} onChange={set("name")} maxLength={120} required autoFocus />
          </Field>
          <Field id="plan-brands" label="Brands (comma between them; empty for every brand)">
            <input id="plan-brands" value={form.brands} onChange={set("brands")} placeholder="Toyota, Lexus" />
          </Field>
          <Field id="plan-months" label="Months of cover from handover *">
            <input id="plan-months" type="number" min="1" max="120" value={form.months} onChange={set("months")} required />
          </Field>
          <Field id="plan-visits" label="Covered visits per year (empty for no limit)">
            <input id="plan-visits" type="number" min="0" value={form.visitLimit} onChange={set("visitLimit")} />
          </Field>
          <Field id="plan-tows" label="Of those, tows per year (empty for no limit)">
            <input id="plan-tows" type="number" min="0" value={form.towLimit} onChange={set("towLimit")} />
          </Field>
          <Field id="plan-price" label={`Price per car (${curShort()})`}>
            <input id="plan-price" type="number" min="0" step="0.01" value={form.pricePerCar} onChange={set("pricePerCar")} />
          </Field>
          <Field id="plan-waiting" label="Waiting period, days (empty: the account's own; 0: none)">
            <input id="plan-waiting" type="number" min="0" max="365" value={form.waitingDays} onChange={set("waitingDays")} placeholder="Account's" />
          </Field>
        </div>
        <div className="ins-section" style={{ padding: "8px 0" }}>
          <div className="ins-section-title" style={{ fontSize: 14 }}>
            Services covered
          </div>
          <div className="ins-chips">
            {jobTypes.map((type) => {
              const on = form.coveredServices.includes(type);
              return (
                <button key={type} type="button" className={`ins-chip${on ? " is-on" : ""}`} aria-pressed={on} onClick={() => toggle(type)}>
                  {jobTypeLabel(type)}
                </button>
              );
            })}
          </div>
        </div>
        <label className="ins-check" style={{ display: "flex", gap: 8, alignItems: "center", margin: "6px 0" }}>
          <input type="checkbox" checked={form.partsIncluded} onChange={set("partsIncluded")} />
          Parts included (the dealership pays for a battery or a tyre, not the owner)
        </label>
        <label className="ins-check" style={{ display: "flex", gap: 8, alignItems: "center", margin: "6px 0" }}>
          <input type="checkbox" checked={form.isActive} onChange={set("isActive")} />
          Active (new cars can be enrolled on it)
        </label>
        {error && <div className="biz-error">{error}</div>}
        <div className="biz-actions">
          <button type="submit" className="biz-btn-primary" disabled={creating || saving}>
            {creating || saving ? "Saving…" : "Save plan"}
          </button>
          <button type="button" className="biz-btn-secondary" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </div>
  );
}

function BranchForm({ insurerId, branch, onClose }) {
  const [form, setForm] = useState(() =>
    branch
      ? {
          type: branch.type,
          name: branch.name,
          address: branch.address || "",
          lat: branch.location?.lat == null ? "" : String(branch.location.lat),
          lng: branch.location?.lng == null ? "" : String(branch.location.lng),
          brands: (branch.brands || []).join(", "),
          hours: branch.hours || "",
          phone: branch.phone || "",
          isActive: branch.isActive !== false,
        }
      : emptyBranch
  );
  const [error, setError] = useState("");
  const [createBranch, { isLoading: creating }] = useCreateDealerBranchMutation();
  const [updateBranch, { isLoading: saving }] = useUpdateDealerBranchMutation();
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.type === "checkbox" ? e.target.checked : e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    const body = { ...form, name: form.name.trim() };
    try {
      if (branch) await updateBranch({ insurerId, branchId: branch.id, ...body }).unwrap();
      else await createBranch({ insurerId, ...body }).unwrap();
      onClose();
    } catch (err) {
      setError(err?.data?.message || "The branch could not be saved.");
    }
  };

  return (
    <div className="biz-modal-backdrop" onClick={onClose}>
      <form className="biz-modal" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <h2 className="biz-section-title">{branch ? "Change branch" : "Add branch"}</h2>
        <div className="ins-modal-fields">
          <Field id="branch-type" label="Kind *">
            <select id="branch-type" value={form.type} onChange={set("type")}>
              <option value="showroom">Showroom (cars are sold here)</option>
              <option value="service_centre">Service centre (covered cars are towed here)</option>
            </select>
          </Field>
          <Field id="branch-name" label="Name *">
            <input id="branch-name" value={form.name} onChange={set("name")} maxLength={160} required autoFocus />
          </Field>
          <Field id="branch-address" label="Address">
            <input id="branch-address" value={form.address} onChange={set("address")} maxLength={400} />
          </Field>
          <Field id="branch-lat" label="Latitude">
            <input id="branch-lat" inputMode="decimal" value={form.lat} onChange={set("lat")} placeholder="25.2854" />
          </Field>
          <Field id="branch-lng" label="Longitude">
            <input id="branch-lng" inputMode="decimal" value={form.lng} onChange={set("lng")} placeholder="51.5310" />
          </Field>
          <Field id="branch-brands" label="Brands (comma between them; empty for every brand)">
            <input id="branch-brands" value={form.brands} onChange={set("brands")} placeholder="Toyota, Lexus" />
          </Field>
          <Field id="branch-hours" label="Opening hours">
            <input id="branch-hours" value={form.hours} onChange={set("hours")} maxLength={200} placeholder="Sat to Thu 7:00 to 19:00" />
          </Field>
          <Field id="branch-phone" label="Phone">
            <input id="branch-phone" value={form.phone} onChange={set("phone")} maxLength={40} />
          </Field>
        </div>
        <label className="ins-check" style={{ display: "flex", gap: 8, alignItems: "center", margin: "6px 0" }}>
          <input type="checkbox" checked={form.isActive} onChange={set("isActive")} />
          Active
        </label>
        {error && <div className="biz-error">{error}</div>}
        <div className="biz-actions">
          <button type="submit" className="biz-btn-primary" disabled={creating || saving}>
            {creating || saving ? "Saving…" : "Save branch"}
          </button>
          <button type="button" className="biz-btn-secondary" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </div>
  );
}

/** A dealership's cover plans and branches, under its terms on its own screen. */
/** The account's cover plans and, for a dealership, its branches. `plansOnly` for an insurer (its garages are its own, on its portal). */
function DealerSetup({ insurerId, plansOnly = false }) {
  const plans = useGetDealerPlansQuery(insurerId, { skip: !insurerId });
  const branches = useGetDealerBranchesQuery(insurerId, { skip: !insurerId || plansOnly });
  const [deletePlan] = useDeleteDealerPlanMutation();
  const [deleteBranch] = useDeleteDealerBranchMutation();
  const [planOpen, setPlanOpen] = useState(null); // null | "new" | plan
  const [branchOpen, setBranchOpen] = useState(null);
  const [error, setError] = useState("");

  const jobTypes = plans.data?.job_types?.length ? plans.data.job_types : JOB_TYPES;
  const remove = async (fn, args, what) => {
    setError("");
    if (!window.confirm(`Delete this ${what}?`)) return;
    try {
      await fn(args).unwrap();
    } catch (err) {
      setError(err?.data?.message || `The ${what} could not be deleted.`);
    }
  };

  return (
    <div className="ins-detail" style={{ marginTop: 24 }}>
      {error && (
        <p className="ins-error" role="alert">
          {error}
        </p>
      )}
      <div className="ins-card" style={{ marginBottom: 16 }}>
        <div className="ins-section">
          <div className="biz-header-row" style={{ marginBottom: 8 }}>
            <h2 className="ins-section-title">Cover plans</h2>
            <button type="button" className="biz-add-btn" onClick={() => setPlanOpen("new")}>
              <span>+</span>
              Add plan
            </button>
          </div>
          <p className="ins-hint" style={{ margin: "0 0 10px" }}>
            {plansOnly
              ? "A car named on a plan in the insurer's upload (its Plan column) is checked against the plan's services and limits for its whole cover, instead of the account's terms. A plan's own waiting period replaces the account's."
              : "A car enrolled on a plan is covered for the plan's months from handover, with the plan's services and yearly limits. Each car enrolled is charged at the plan's price on the dealership's statement."}
          </p>
          {plans.isLoading ? (
            <div className="biz-loading">Loading plans…</div>
          ) : (plans.data?.plans || []).length === 0 ? (
            <div className="biz-empty">No plan yet. Cars without a plan follow the dealership's own terms.</div>
          ) : (
            <table className="biz-table responsive-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Brands</th>
                  <th>Months</th>
                  <th>{plansOnly ? "Visits / tows" : "Visits / tows per year"}</th>
                  <th>Waiting</th>
                  <th>Parts</th>
                  <th>Price per car</th>
                  <th>Cars</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {plans.data.plans.map((p) => (
                  <tr key={p.id} onClick={() => setPlanOpen(p)}>
                    <td data-label="Name">
                      <div className="biz-name">{p.name}</div>
                      <div className="biz-muted">{(p.coveredServices || []).map(jobTypeLabel).join(", ") || "No service chosen"}</div>
                    </td>
                    <td data-label="Brands">{brandsText(p.brands)}</td>
                    <td data-label="Months">{p.months}</td>
                    <td data-label="Visits / tows">
                      {limitText(p.visitLimit)} / {limitText(p.towLimit)}
                    </td>
                    <td data-label="Waiting">{p.waitingDays == null ? "As account" : p.waitingDays === 0 ? "None" : `${p.waitingDays} days`}</td>
                    <td data-label="Parts">{p.partsIncluded ? "Included" : "Paid by the owner"}</td>
                    <td data-label="Price per car">
                      {curShort()} {Number(p.pricePerCar || 0).toLocaleString()}
                    </td>
                    <td data-label="Cars">{p.cars || 0}</td>
                    <td data-label="Status">
                      <span className={`biz-badge ${p.isActive ? "active" : "inactive"}`}>{p.isActive ? "Active" : "Off"}</span>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="ins-small-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          remove(deletePlan, { insurerId, planId: p.id }, "plan");
                        }}
                      >
                        Delete
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {plansOnly ? null : (
      <div className="ins-card">
        <div className="ins-section">
          <div className="biz-header-row" style={{ marginBottom: 8 }}>
            <h2 className="ins-section-title">Branches</h2>
            <button type="button" className="biz-add-btn" onClick={() => setBranchOpen("new")}>
              <span>+</span>
              Add branch
            </button>
          </div>
          <p className="ins-hint" style={{ margin: "0 0 10px" }}>
            Showrooms sell and enrol cars. A tow of a covered car goes to the nearest active service centre for its
            brand; give each centre its map position.
          </p>
          {branches.isLoading ? (
            <div className="biz-loading">Loading branches…</div>
          ) : (branches.data?.branches || []).length === 0 ? (
            <div className="biz-empty">No branch yet.</div>
          ) : (
            <table className="biz-table responsive-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Kind</th>
                  <th>Brands</th>
                  <th>Hours</th>
                  <th>Phone</th>
                  <th>Cars / logins</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {branches.data.branches.map((b) => (
                  <tr key={b.id} onClick={() => setBranchOpen(b)}>
                    <td data-label="Name">
                      <div className="biz-name">{b.name}</div>
                      <div className="biz-muted">
                        {b.address || "No address"}
                        {b.location ? ` · ${b.location.lat}, ${b.location.lng}` : " · No map position"}
                      </div>
                    </td>
                    <td data-label="Kind">{BRANCH_TYPE[b.type] || b.type}</td>
                    <td data-label="Brands">{brandsText(b.brands)}</td>
                    <td data-label="Hours">{b.hours || "—"}</td>
                    <td data-label="Phone">{b.phone || "—"}</td>
                    <td data-label="Cars / logins">
                      {b.cars || 0} / {b.logins || 0}
                    </td>
                    <td data-label="Status">
                      <span className={`biz-badge ${b.isActive ? "active" : "inactive"}`}>{b.isActive ? "Active" : "Off"}</span>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="biz-btn-secondary"
                        onClick={(e) => {
                          e.stopPropagation();
                          remove(deleteBranch, { insurerId, branchId: b.id }, "branch");
                        }}
                      >
                        Delete
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
      )}

      {planOpen && (
        <PlanForm
          insurerId={insurerId}
          plan={planOpen === "new" ? null : planOpen}
          jobTypes={jobTypes}
          onClose={() => setPlanOpen(null)}
        />
      )}
      {branchOpen && (
        <BranchForm insurerId={insurerId} branch={branchOpen === "new" ? null : branchOpen} onClose={() => setBranchOpen(null)} />
      )}
    </div>
  );
}

export default DealerSetup;
