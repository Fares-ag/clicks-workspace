import React, { useState } from "react";
import {
  useGetMembershipPlanMetaQuery,
  useGetMembershipPlansQuery,
  useUpdateMembershipPlanMutation,
} from "../../store/membershipPlanApi";
import MembershipPlanEditor from "./MembershipPlanEditor.jsx";
import { Dialog, PlusIcon, Switch } from "./packageUi.jsx";
import { INTERVALS, formatQar, includedSummary } from "./planForm.js";
import "./MembershipPackages.css";

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

function PriceTile({ label, row }) {
  if (!row) {
    return (
      <div className="pk-price is-none">
        <span className="pk-price-label">{label}</span>
        <span className="pk-price-amount">Not offered</span>
      </div>
    );
  }
  const months = Number(row.durationMonths) || 1;
  return (
    <div className="pk-price">
      <span className="pk-price-label">{label}</span>
      <span className="pk-price-amount">
        <small>QAR</small>
        {formatQar(row.priceQar)}
      </span>
      <span className="pk-price-note">
        <span>{months === 1 ? "for 1 month" : `for ${months} months`}</span>
        {months > 1 && <span>QAR {formatQar(Number(row.priceQar) / months)} a month</span>}
      </span>
    </div>
  );
}

function PackageCard({ plan, busy, onEdit, onToggle }) {
  const rows = INTERVALS.map(({ key, label }) => ({
    key,
    label,
    row: (plan.intervals || []).find((r) => r.interval === key),
  }));
  const offered = rows.filter((r) => r.row);
  const discount = Number(plan.discountPercent) || 0;
  const members = plan.activeMembers;

  return (
    <article className={`pk-card${plan.active ? "" : " is-off"}`} onClick={onEdit}>
      <header className="pk-card-top">
        <div className="pk-card-title">
          <h2 className="pk-card-name">{plan.name_en}</h2>
          <p className="pk-card-sub">
            {plan.name_ar && (
              <span dir="rtl" lang="ar">
                {plan.name_ar}
              </span>
            )}
            <code className="pk-code">{plan.code}</code>
          </p>
        </div>
        {/* The switch has its own job; a click on it must not open the editor. */}
        <label className="pk-sale" onClick={(e) => e.stopPropagation()}>
          {plan.active ? "On sale" : "Off sale"}
          <Switch
            checked={plan.active}
            disabled={busy}
            onChange={onToggle}
            label={`${plan.name_en} on sale in the customer app`}
          />
        </label>
      </header>

      <div className="pk-prices">
        {rows.map(({ key, label, row }) => (
          <PriceTile key={key} label={label} row={row} />
        ))}
      </div>

      <dl className="pk-facts">
        <div className="pk-fact">
          <dt>Included</dt>
          <dd>
            {offered.length === 0 && <em>No billing option yet</em>}
            {offered.map(({ key, label, row }) => (
              <span key={key}>
                {offered.length > 1 && <em>{label}: </em>}
                {includedSummary(row)}
              </span>
            ))}
          </dd>
        </div>
        <div className="pk-fact">
          <dt>Discount</dt>
          <dd>
            {discount > 0
              ? `${discount}% off ${plural((plan.eligibleServiceTypes || []).length, "service")}`
              : "None"}
          </dd>
        </div>
        <div className="pk-fact">
          <dt>Emergency</dt>
          <dd>{plan.coversEmergency ? "Covered by the membership" : "Charged in full"}</dd>
        </div>
      </dl>

      <footer className="pk-card-foot">
        <span>
          {members == null ? "" : members === 0 ? "No active members" : (
            <>
              <strong>{members}</strong> active member{members === 1 ? "" : "s"}
            </>
          )}
        </span>
        <button
          type="button"
          className="pk-btn pk-btn--ghost"
          onClick={(e) => {
            e.stopPropagation();
            onEdit();
          }}
        >
          Edit package
        </button>
      </footer>
    </article>
  );
}

/** Full-admin: the membership packages customers can buy. */
function MembershipPlans() {
  const { data, isLoading, error } = useGetMembershipPlansQuery();
  const { data: meta } = useGetMembershipPlanMetaQuery();
  const [updatePlan] = useUpdateMembershipPlanMutation();
  const [editing, setEditing] = useState(null); // plan | "new" | null
  const [takingOff, setTakingOff] = useState(null); // plan waiting for a yes
  const [toggling, setToggling] = useState(null);
  const [toggleError, setToggleError] = useState("");
  const plans = data?.plans || [];

  async function setOnSale(plan, active) {
    setTakingOff(null);
    setToggleError("");
    setToggling(plan.id);
    try {
      await updatePlan({ id: plan.id, active }).unwrap();
    } catch (err) {
      setToggleError(err?.data?.message || "Could not change the package");
    } finally {
      setToggling(null);
    }
  }

  // Putting a package on sale is harmless; taking one off sale asks first.
  const toggle = (plan, active) => (active ? setOnSale(plan, true) : setTakingOff(plan));

  const offMembers = takingOff?.activeMembers || 0;

  return (
    <div className="admin-page admin-page--scroll pk-page">
      <div className="pk-head">
        <div>
          <h1 className="pk-title">Membership Packages</h1>
          <p className="pk-intro">
            The packages customers can buy in the app. Edits apply to new purchases; members keep
            what they bought.
          </p>
        </div>
        <button type="button" className="pk-btn pk-btn--primary" onClick={() => setEditing("new")}>
          <PlusIcon />
          New package
        </button>
      </div>

      {error && (
        <p className="pk-alert" role="alert">
          {error?.data?.message || "Failed to load packages"}
        </p>
      )}
      {toggleError && (
        <p className="pk-alert" role="alert">
          {toggleError}
        </p>
      )}

      {isLoading ? (
        <div className="pk-grid" aria-busy="true">
          {[0, 1].map((i) => (
            <div key={i} className="pk-card is-loading">
              <div className="pk-bone" style={{ width: "40%", height: 20 }} />
              <div className="pk-bone" style={{ height: 72 }} />
              <div className="pk-bone" style={{ width: "85%" }} />
              <div className="pk-bone" style={{ width: "60%" }} />
            </div>
          ))}
        </div>
      ) : plans.length === 0 && !error ? (
        <div className="pk-empty">
          <strong>No packages yet</strong>
          <p>Create the first membership package customers can buy in the app.</p>
          <button type="button" className="pk-btn pk-btn--primary" onClick={() => setEditing("new")}>
            <PlusIcon />
            New package
          </button>
        </div>
      ) : (
        <div className="pk-grid">
          {plans.map((plan) => (
            <PackageCard
              key={plan.id}
              plan={plan}
              busy={toggling === plan.id}
              onEdit={() => setEditing(plan)}
              onToggle={(active) => toggle(plan, active)}
            />
          ))}
        </div>
      )}

      {takingOff && (
        <Dialog
          small
          title={`Take ${takingOff.name_en} off sale?`}
          onClose={() => setTakingOff(null)}
          foot={
            <>
              <button type="button" className="pk-btn pk-btn--secondary" onClick={() => setTakingOff(null)}>
                Keep on sale
              </button>
              <button
                type="button"
                className="pk-btn pk-btn--primary"
                onClick={() => setOnSale(takingOff, false)}
              >
                Take off sale
              </button>
            </>
          }
        >
          <p className="pk-dialog-text">
            Customers will no longer see it in the app.{" "}
            {offMembers === 0
              ? "It has no active members."
              : `${offMembers === 1 ? "1 active member keeps" : `${offMembers} active members keep`} their membership until it ends.`}
          </p>
        </Dialog>
      )}

      {editing && (
        <MembershipPlanEditor
          key={editing === "new" ? "new" : editing.id}
          plan={editing === "new" ? null : editing}
          meta={meta}
          nextSortOrder={plans.reduce((m, p) => Math.max(m, Number(p.sortOrder) || 0), 0) + 1}
          onClose={() => setEditing(null)}
          onSaved={() => setEditing(null)}
        />
      )}
    </div>
  );
}

export default MembershipPlans;
