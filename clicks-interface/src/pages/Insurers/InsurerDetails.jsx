import React, { useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  useCreateInsurerUserMutation,
  useGetInsurerQuery,
  useResetInsurerUserPasswordMutation,
  useUpdateInsurerMutation,
  useUpdateInsurerUserMutation,
} from "../../store/insurersApi";
import { JOB_TYPES, LEGACY_JOB_TYPES, jobTypeLabel } from "../../constants/jobTypes";
import { curShort } from "../../utils/market";
import { marketTimeZone } from "../../utils/marketTime";
import { CoveredCarsList, UploadCarsModal } from "./InsurerCars.jsx";
import DealerSetup from "./DealerSetup.jsx";
import DriverScores from "./DriverScores.jsx";
import "../BusinessManagement/Businesses.css";
import "../../components/InsurerCover.css";
import "./Insurers.css";

const MIN_PASSWORD = 10;

const ROLE_LABELS = { owner: "Owner", staff: "Staff" };

const emptyLogin = { name: "", email: "", password: "", role: "staff" };

/** "2026-12-31" for a date field, from the date the server keeps. */
const dateInput = (value) => (value ? String(value).slice(0, 10) : "");

/** A moment as "12 Dec 2026", on the market's clock. */
function dayText(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-GB", {
    timeZone: marketTimeZone(),
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function lastSignIn(value) {
  if (!value) return "never";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "never";
  return date.toLocaleString("en-GB", {
    timeZone: marketTimeZone(),
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** The insurer as the form holds it: every field a text, a list or a switch. */
function formFrom(insurer) {
  return {
    name: insurer.name || "",
    phone: insurer.phone || "",
    email: insurer.email || "",
    hotline: insurer.hotline || "",
    isActive: insurer.isActive !== false,
    showNameInApp: insurer.showNameInApp !== false,
    trackTextsEnabled: Boolean(insurer.trackTextsEnabled),
    coveredServices: Array.isArray(insurer.coveredServices) ? insurer.coveredServices : [],
    visitLimit: insurer.visitLimit == null ? "" : String(insurer.visitLimit),
    towLimit: insurer.towLimit == null ? "" : String(insurer.towLimit),
    responseTargetMinutes: String(insurer.responseTargetMinutes ?? 60),
    waitingDays: String(insurer.waitingDays ?? 0),
    contractStart: dateInput(insurer.contractStart),
    contractEnd: dateInput(insurer.contractEnd),
    feePerVisit: String(insurer.feePerVisit ?? 0),
    feePerTow: String(insurer.feePerTow ?? 0),
    feePerCarPerYear: String(insurer.feePerCarPerYear ?? 0),
    feePerCarMove: String(insurer.feePerCarMove ?? 0),
  };
}

const isWholeNumber = (text) => /^\d+$/.test(String(text).trim());
const isAmount = (text) => {
  const value = String(text).trim();
  if (value === "") return true;
  const n = Number(value);
  return !Number.isNaN(n) && n >= 0;
};

function UploadIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 3v12" />
      <path d="m7 8 5-5 5 5" />
      <path d="M5 21h14" />
    </svg>
  );
}

/**
 * One insurer: what its cover includes, its covered cars and its portal
 * logins. Full admins only.
 */
function InsurerDetails() {
  const { id } = useParams();
  const navigate = useNavigate();

  // currentData: never another insurer's terms under this address.
  const { currentData: data, isLoading, isFetching, error } = useGetInsurerQuery(id);
  const [updateInsurer, { isLoading: saving }] = useUpdateInsurerMutation();
  const [createLogin, { isLoading: creatingLogin }] = useCreateInsurerUserMutation();
  const [updateLogin] = useUpdateInsurerUserMutation();
  const [resetPassword, { isLoading: resetting }] = useResetInsurerUserPasswordMutation();

  const insurer = data?.insurer;
  const users = data?.users || [];
  const cars = data?.cars || {};

  const [form, setForm] = useState(null);
  const [saveError, setSaveError] = useState("");
  const [notice, setNotice] = useState("");

  const [showCars, setShowCars] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const carsRef = useRef(null);

  const [loginOpen, setLoginOpen] = useState(false);
  const [login, setLogin] = useState(emptyLogin);
  const [loginError, setLoginError] = useState("");
  const [busyLoginId, setBusyLoginId] = useState("");
  const [resetFor, setResetFor] = useState(null);
  const [newPassword, setNewPassword] = useState("");
  const [resetError, setResetError] = useState("");

  // Filled once per insurer: a refetch (a login added, cars uploaded) must
  // not undo what is being typed in the terms.
  const filledFor = useRef(null);
  useEffect(() => {
    if (!insurer || filledFor.current === insurer.id) return;
    filledFor.current = insurer.id;
    setForm(formFrom(insurer));
    setSaveError("");
    setNotice("");
    setShowCars(false);
  }, [insurer]);

  useEffect(() => {
    if (showCars && carsRef.current) carsRef.current.scrollIntoView({ block: "nearest" });
  }, [showCars]);

  // Only when there is nothing to show: a refetch that fails (after a login
  // was added, say) must not take the half-edited terms off the screen.
  if (!insurer && (error || (!isLoading && !isFetching))) {
    return (
      <div className="ins-detail">
        <button type="button" className="biz-back" onClick={() => navigate("/insurers")}>
          ← Back to insurers
        </button>
        <div className="biz-empty">
          {error?.data?.message || "This insurer could not be loaded. Please try again."}
        </div>
      </div>
    );
  }

  // Until the form holds this insurer's own terms (not the previous one's).
  if (!insurer || !form || filledFor.current !== insurer.id) {
    return <div className="biz-loading">Loading insurer…</div>;
  }

  const currency = curShort();
  const dirty = JSON.stringify(form) !== JSON.stringify(formFrom(insurer));

  // Today's services; an older type stays in view only while it is chosen,
  // so that it can be taken out.
  const serviceChoices = (data?.job_types?.length ? data.job_types : JOB_TYPES).filter(
    (type) => !LEGACY_JOB_TYPES.includes(type) || form.coveredServices.includes(type)
  );

  const setField = (field) => (e) => {
    const { value } = e.target;
    setForm((prev) => ({ ...prev, [field]: value }));
  };

  const toggleService = (type) => {
    setForm((prev) => ({
      ...prev,
      coveredServices: prev.coveredServices.includes(type)
        ? prev.coveredServices.filter((s) => s !== type)
        : [...prev.coveredServices, type],
    }));
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaveError("");
    setNotice("");

    const name = form.name.trim();
    if (!name) {
      setSaveError("The insurer needs a name.");
      return;
    }
    const visitLimit = form.visitLimit.trim();
    const towLimit = form.towLimit.trim();
    if ((visitLimit !== "" && !isWholeNumber(visitLimit)) || (towLimit !== "" && !isWholeNumber(towLimit))) {
      setSaveError("A limit is a whole number, or empty for no limit.");
      return;
    }
    if (visitLimit !== "" && towLimit !== "" && Number(towLimit) > Number(visitLimit)) {
      setSaveError("The tows are part of the covered visits, so they cannot be more than the visits.");
      return;
    }
    const minutes = form.responseTargetMinutes.trim();
    if (!isWholeNumber(minutes) || Number(minutes) < 5) {
      setSaveError("“Promised arrival” is in whole minutes, 5 or more.");
      return;
    }
    if (!isAmount(form.feePerVisit) || !isAmount(form.feePerTow) || !isAmount(form.feePerCarPerYear) || !isAmount(form.feePerCarMove)) {
      setSaveError("A rate is a number, 0 or more.");
      return;
    }
    if (form.contractStart && form.contractEnd && form.contractEnd < form.contractStart) {
      setSaveError("The contract ends before it starts.");
      return;
    }

    try {
      const result = await updateInsurer({
        id,
        name,
        phone: form.phone.trim(),
        email: form.email.trim(),
        hotline: form.hotline.trim(),
        isActive: form.isActive,
        showNameInApp: form.showNameInApp,
        trackTextsEnabled: form.trackTextsEnabled,
        coveredServices: form.coveredServices,
        // Empty means "no limit".
        visitLimit: visitLimit === "" ? null : Number(visitLimit),
        towLimit: towLimit === "" ? null : Number(towLimit),
        responseTargetMinutes: Number(minutes),
        waitingDays: Number(form.waitingDays.trim() || 0),
        contractStart: form.contractStart || null,
        contractEnd: form.contractEnd || null,
        feePerVisit: Number(form.feePerVisit.trim() || 0),
        feePerTow: Number(form.feePerTow.trim() || 0),
        feePerCarPerYear: Number(form.feePerCarPerYear.trim() || 0),
        // Only a dealership has its cars moved.
        ...(insurer.kind === "dealer" ? { feePerCarMove: Number(form.feePerCarMove.trim() || 0) } : {}),
      }).unwrap();
      if (result?.insurer) setForm(formFrom(result.insurer));
      setNotice("Saved.");
    } catch (err) {
      setSaveError(err?.data?.message || "The changes were not saved.");
    }
  };

  const openAddLogin = () => {
    setLogin(emptyLogin);
    setLoginError("");
    setLoginOpen(true);
  };

  const handleAddLogin = async (e) => {
    e.preventDefault();
    setLoginError("");
    if (!login.name.trim() || !login.email.trim()) {
      setLoginError("A name and an email are needed.");
      return;
    }
    if (login.password.length < MIN_PASSWORD) {
      setLoginError(`A password needs at least ${MIN_PASSWORD} characters.`);
      return;
    }
    try {
      await createLogin({
        insurerId: id,
        name: login.name.trim(),
        email: login.email.trim(),
        password: login.password,
        role: login.role,
      }).unwrap();
      setLoginOpen(false);
      setNotice(`${login.name.trim()} can now sign in to the insurer's portal.`);
    } catch (err) {
      setLoginError(err?.data?.message || "The login was not added.");
    }
  };

  const toggleLogin = async (user) => {
    setSaveError("");
    setNotice("");
    setBusyLoginId(user.id);
    try {
      await updateLogin({ insurerId: id, userId: user.id, isActive: !user.isActive }).unwrap();
      setNotice(
        user.isActive
          ? `${user.name}'s login is switched off. They are signed out and cannot sign in.`
          : `${user.name}'s login is switched on again.`
      );
    } catch (err) {
      setSaveError(err?.data?.message || "The login was not changed.");
    } finally {
      setBusyLoginId("");
    }
  };

  const handleResetPassword = async (e) => {
    e.preventDefault();
    setResetError("");
    if (newPassword.length < MIN_PASSWORD) {
      setResetError(`A password needs at least ${MIN_PASSWORD} characters.`);
      return;
    }
    try {
      await resetPassword({ insurerId: id, userId: resetFor.id, password: newPassword }).unwrap();
      setNotice(`${resetFor.name}'s password was changed. Their open sign-ins were ended.`);
      setResetFor(null);
      setNewPassword("");
    } catch (err) {
      setResetError(err?.data?.message || "The password was not changed.");
    }
  };

  const onCover = Number(cars.on_cover || 0);
  const onList = Number(cars.total || 0);
  const lastChange = cars.last_change_at
    ? `Last change ${dayText(cars.last_change_at)}${cars.last_change_by ? ` by ${cars.last_change_by}` : ""}`
    : "No cars on the list yet";

  return (
    <div className="ins-detail">
      <nav className="ins-crumbs" aria-label="Breadcrumb">
        <button type="button" onClick={() => navigate("/insurers")}>
          Insurers
        </button>
        <span aria-hidden="true">/</span>
        <span>{insurer.name}</span>
      </nav>

      <div className="biz-header-row">
        <div>
          <div className="ins-title-line">
            <h1 className="biz-title">{insurer.name}</h1>
            <span className={`biz-badge ${insurer.isActive ? "active" : "inactive"}`}>
              {insurer.isActive ? "Active" : "Not active"}
            </span>
          </div>
          <p>What this insurer's cover includes. A job for one of its cars follows these terms.</p>
        </div>
        <div className="ins-head-actions">
          {dirty && <span className="ins-hint">Changes not saved yet</span>}
          <button type="submit" form="ins-terms-form" className="biz-add-btn" disabled={saving}>
            {saving ? "Saving…" : "Save"}
          </button>
        </div>
      </div>

      {notice && (
        <p className="ins-notice" role="status">
          {notice}
        </p>
      )}
      {saveError && (
        <p className="ins-error" role="alert">
          {saveError}
        </p>
      )}

      <div className="ins-grid">
        <form id="ins-terms-form" className="ins-card" onSubmit={handleSave} noValidate>
          <div className="ins-section">
            <h2 className="ins-section-title">Services covered</h2>
            <div className="ins-chips">
              {serviceChoices.map((type) => {
                const on = form.coveredServices.includes(type);
                return (
                  <button
                    key={type}
                    type="button"
                    className={`ins-chip${on ? " is-on" : ""}`}
                    aria-pressed={on}
                    onClick={() => toggleService(type)}
                  >
                    {jobTypeLabel(type)}
                  </button>
                );
              })}
            </div>
            <p className="ins-hint" style={{ margin: "10px 0 0" }}>
              {form.coveredServices.length === 0
                ? "No service is chosen: no visit is covered."
                : "A visit for a service that is not chosen is made as an ordinary paid job."}
            </p>
          </div>

          <div className="ins-section">
            <h2 className="ins-section-title">Limits and promise</h2>
            <div className="ins-fields">
              <div className="biz-field">
                <label htmlFor="ins-visit-limit">Covered visits per car, per cover period</label>
                <input
                  id="ins-visit-limit"
                  type="number"
                  min="0"
                  step="1"
                  inputMode="numeric"
                  placeholder="No limit"
                  value={form.visitLimit}
                  onChange={setField("visitLimit")}
                />
                <span className="ins-hint">Leave empty for no limit.</span>
              </div>
              <div className="biz-field">
                <label htmlFor="ins-tow-limit">Of which tows</label>
                <input
                  id="ins-tow-limit"
                  type="number"
                  min="0"
                  step="1"
                  inputMode="numeric"
                  placeholder="No limit"
                  value={form.towLimit}
                  onChange={setField("towLimit")}
                />
                <span className="ins-hint">Leave empty for no limit.</span>
              </div>
              <div className="biz-field">
                <label htmlFor="ins-arrive-within">Promised arrival (minutes)</label>
                <input
                  id="ins-arrive-within"
                  type="number"
                  min="5"
                  step="1"
                  inputMode="numeric"
                  value={form.responseTargetMinutes}
                  onChange={setField("responseTargetMinutes")}
                />
                <span className="ins-hint">From the signed contract. The monthly report measures against it.</span>
              </div>
              <div className="biz-field">
                <label htmlFor="ins-waiting-days">Waiting period (days)</label>
                <input
                  id="ins-waiting-days"
                  type="number"
                  min="0"
                  max="365"
                  step="1"
                  inputMode="numeric"
                  value={form.waitingDays}
                  onChange={setField("waitingDays")}
                />
                <span className="ins-hint">A car is not covered for this many days from the start of its cover. 0 for none. A plan can set its own.</span>
              </div>
            </div>
          </div>

          <div className="ins-section">
            <h2 className="ins-section-title">Contract and rates</h2>
            <div className="ins-fields">
              <div className="biz-field">
                <label htmlFor="ins-contract-start">Contract starts</label>
                <input
                  id="ins-contract-start"
                  type="date"
                  value={form.contractStart}
                  onChange={setField("contractStart")}
                />
              </div>
              <div className="biz-field">
                <label htmlFor="ins-contract-end">Contract ends</label>
                <input
                  id="ins-contract-end"
                  type="date"
                  value={form.contractEnd}
                  onChange={setField("contractEnd")}
                />
              </div>
              <div className="biz-field">
                <label htmlFor="ins-hotline">Customers' hotline</label>
                <input
                  id="ins-hotline"
                  type="text"
                  maxLength={40}
                  value={form.hotline}
                  onChange={setField("hotline")}
                />
              </div>
              <div className="biz-field">
                <label htmlFor="ins-fee-visit">Rate per covered visit ({currency})</label>
                <input
                  id="ins-fee-visit"
                  type="number"
                  min="0"
                  step="any"
                  inputMode="decimal"
                  value={form.feePerVisit}
                  onChange={setField("feePerVisit")}
                />
              </div>
              <div className="biz-field">
                <label htmlFor="ins-fee-tow">Rate per tow ({currency})</label>
                <input
                  id="ins-fee-tow"
                  type="number"
                  min="0"
                  step="any"
                  inputMode="decimal"
                  value={form.feePerTow}
                  onChange={setField("feePerTow")}
                />
              </div>
              <div className="biz-field">
                <label htmlFor="ins-fee-car">Rate per car, per year ({currency})</label>
                <input
                  id="ins-fee-car"
                  type="number"
                  min="0"
                  step="any"
                  inputMode="decimal"
                  value={form.feePerCarPerYear}
                  onChange={setField("feePerCarPerYear")}
                />
              </div>
              {insurer.kind === "dealer" && (
                <div className="biz-field">
                  <label htmlFor="ins-fee-move">Rate per car moved ({currency})</label>
                  <input
                    id="ins-fee-move"
                    type="number"
                    min="0"
                    step="any"
                    inputMode="decimal"
                    value={form.feePerCarMove}
                    onChange={setField("feePerCarMove")}
                  />
                  <span className="ins-hint">
                    When a Sanad driver takes a hire car to an owner, or a repaired car back.
                  </span>
                </div>
              )}
            </div>
          </div>

          <div className="ins-section">
            <h2 className="ins-section-title">Company</h2>
            <div className="ins-fields">
              <div className="biz-field">
                <label htmlFor="ins-name">Name</label>
                <input
                  id="ins-name"
                  type="text"
                  maxLength={200}
                  value={form.name}
                  onChange={setField("name")}
                />
              </div>
              <div className="biz-field">
                <label htmlFor="ins-phone">Phone</label>
                <input
                  id="ins-phone"
                  type="text"
                  maxLength={40}
                  value={form.phone}
                  onChange={setField("phone")}
                />
              </div>
              <div className="biz-field">
                <label htmlFor="ins-email">Email</label>
                <input
                  id="ins-email"
                  type="email"
                  maxLength={200}
                  value={form.email}
                  onChange={setField("email")}
                />
              </div>
            </div>
            <div style={{ marginTop: 18 }}>
              <label className="ins-switch">
                <input
                  type="checkbox"
                  role="switch"
                  checked={form.isActive}
                  onChange={(e) => setForm((prev) => ({ ...prev, isActive: e.target.checked }))}
                />
                <span className="ins-switch-track" aria-hidden="true" />
                <span>Active</span>
              </label>
              <p className="ins-hint" style={{ margin: "6px 0 0" }}>
                {form.isActive
                  ? "The insurer's logins can sign in, and its cars are covered."
                  : "Switched off: its logins cannot sign in, and its cars are not treated as covered."}
              </p>
            </div>
            <div style={{ marginTop: 18 }}>
              <label className="ins-switch">
                <input
                  type="checkbox"
                  role="switch"
                  checked={form.showNameInApp}
                  onChange={(e) => setForm((prev) => ({ ...prev, showNameInApp: e.target.checked }))}
                />
                <span className="ins-switch-track" aria-hidden="true" />
                <span>Show the name in the customer app</span>
              </label>
              <p className="ins-hint" style={{ margin: "6px 0 0" }}>
                {form.showNameInApp
                  ? `The app says "Covered by ${form.name.trim() || "this insurer"}" on its customers' cars and jobs.`
                  : 'The app says "Covered by your insurance", without the name.'}
              </p>
            </div>
            <div style={{ marginTop: 18 }}>
              <label className="ins-switch">
                <input
                  type="checkbox"
                  role="switch"
                  checked={form.trackTextsEnabled}
                  onChange={(e) => setForm((prev) => ({ ...prev, trackTextsEnabled: e.target.checked }))}
                />
                <span className="ins-switch-track" aria-hidden="true" />
                <span>Text the driver a tracking link</span>
              </label>
              <p className="ins-hint" style={{ margin: "6px 0 0" }}>
                Sends two texts per case: when the van sets off and when it arrives.
              </p>
            </div>
          </div>
        </form>

        <div className="ins-side">
          <section className="ins-card" aria-labelledby="ins-cars-title">
            <h2 className="ins-card-title" id="ins-cars-title">
              Covered cars
            </h2>
            <div className="ins-big-number">{onCover.toLocaleString()}</div>
            <div className="ins-card-sub">
              on cover today
              {onList !== onCover ? ` · ${onList.toLocaleString()} on the list in all` : ""}
            </div>
            <div className="ins-card-sub">{lastChange}</div>
            <div className="ins-card-actions">
              <button
                type="button"
                className="ins-outline-btn"
                aria-expanded={showCars}
                onClick={() => setShowCars((open) => !open)}
              >
                {showCars ? "Hide list" : "View list"}
              </button>
              <button type="button" className="ins-outline-btn" onClick={() => setUploadOpen(true)}>
                <UploadIcon />
                Upload a list
              </button>
            </div>
          </section>

          <section className="ins-card ins-card--flush" aria-labelledby="ins-logins-title">
            <div className="ins-card-head">
              <h2 className="ins-card-title" id="ins-logins-title">
                Portal logins
              </h2>
              <button type="button" className="ins-link-btn" onClick={openAddLogin}>
                + Add login
              </button>
            </div>
            {users.length === 0 ? (
              <div className="ins-empty">
                No logins yet. Add one so the insurer can sign in to its portal.
              </div>
            ) : (
              <div className="ins-table-scroll">
                <table className="ins-table">
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Role</th>
                    </tr>
                  </thead>
                  <tbody>
                    {users.map((user) => (
                      <tr key={user.id}>
                        <td>
                          <div className="ins-strong">
                            {user.name}{" "}
                            {!user.isActive && <span className="biz-badge inactive">Switched off</span>}
                          </div>
                          <div className="ins-sub">{user.email}</div>
                          <div className="ins-sub">Last sign-in: {lastSignIn(user.lastLoginAt)}</div>
                          <div className="ins-row-actions">
                            <button
                              type="button"
                              className="ins-small-btn"
                              onClick={() => toggleLogin(user)}
                              disabled={busyLoginId === user.id}
                            >
                              {user.isActive ? "Switch off" : "Switch on"}
                            </button>
                            <button
                              type="button"
                              className="ins-small-btn"
                              onClick={() => {
                                setResetFor(user);
                                setNewPassword("");
                                setResetError("");
                              }}
                            >
                              Reset password
                            </button>
                          </div>
                        </td>
                        <td>{ROLE_LABELS[user.role] || user.role}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      </div>

      {showCars && (
        <div ref={carsRef}>
          <CoveredCarsList insurerId={id} />
        </div>
      )}

      {/* A dealership's plans are under its branches (DealershipDetails). */}
      {insurer.kind !== "dealer" && <DealerSetup insurerId={id} plansOnly />}

      <DriverScores insurerId={id} />

      {uploadOpen && <UploadCarsModal insurer={insurer} onClose={() => setUploadOpen(false)} />}

      {loginOpen && (
        <div className="biz-modal-backdrop" onClick={() => setLoginOpen(false)}>
          <form className="biz-modal" onClick={(e) => e.stopPropagation()} onSubmit={handleAddLogin}>
            <h2 className="biz-section-title">Add login</h2>
            <p className="ins-modal-text">
              A login for someone at {insurer.name}, to sign in to the insurer's portal.
            </p>
            <div className="ins-modal-fields">
              <div className="biz-field">
                <label htmlFor="ins-login-name">Name</label>
                <input
                  id="ins-login-name"
                  value={login.name}
                  onChange={(e) => setLogin({ ...login, name: e.target.value })}
                  maxLength={120}
                  required
                  autoFocus
                />
              </div>
              <div className="biz-field">
                <label htmlFor="ins-login-email">Email</label>
                <input
                  id="ins-login-email"
                  type="email"
                  value={login.email}
                  onChange={(e) => setLogin({ ...login, email: e.target.value })}
                  maxLength={200}
                  required
                />
              </div>
              <div className="biz-field">
                <label htmlFor="ins-login-password">Password</label>
                <input
                  id="ins-login-password"
                  type="password"
                  autoComplete="new-password"
                  value={login.password}
                  onChange={(e) => setLogin({ ...login, password: e.target.value })}
                  minLength={MIN_PASSWORD}
                  required
                />
                <span className="ins-hint">
                  At least {MIN_PASSWORD} characters. Give it to them yourself; no email is sent.
                </span>
              </div>
              <div className="biz-field">
                <label htmlFor="ins-login-role">Role</label>
                <select
                  id="ins-login-role"
                  value={login.role}
                  onChange={(e) => setLogin({ ...login, role: e.target.value })}
                >
                  <option value="owner">Owner</option>
                  <option value="staff">Staff</option>
                </select>
              </div>
            </div>
            {loginError && <div className="biz-error">{loginError}</div>}
            <div className="biz-actions">
              <button type="submit" className="biz-btn-primary" disabled={creatingLogin}>
                {creatingLogin ? "Adding…" : "Add login"}
              </button>
              <button type="button" className="biz-btn-secondary" onClick={() => setLoginOpen(false)}>
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}

      {resetFor && (
        <div className="biz-modal-backdrop" onClick={() => setResetFor(null)}>
          <form className="biz-modal" onClick={(e) => e.stopPropagation()} onSubmit={handleResetPassword}>
            <h2 className="biz-section-title">Reset password</h2>
            <p className="ins-modal-text">
              {resetFor.name} ({resetFor.email}) will be signed out everywhere. Give them the new
              password yourself; no email is sent.
            </p>
            <div className="ins-modal-fields">
              <div className="biz-field">
                <label htmlFor="ins-new-password">New password</label>
                <input
                  id="ins-new-password"
                  type="password"
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  minLength={MIN_PASSWORD}
                  required
                  autoFocus
                />
                <span className="ins-hint">At least {MIN_PASSWORD} characters.</span>
              </div>
            </div>
            {resetError && <div className="biz-error">{resetError}</div>}
            <div className="biz-actions">
              <button type="submit" className="biz-btn-primary" disabled={resetting}>
                {resetting ? "Resetting…" : "Reset password"}
              </button>
              <button type="button" className="biz-btn-secondary" onClick={() => setResetFor(null)}>
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

export default InsurerDetails;
