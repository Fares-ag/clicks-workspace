import React, { useState } from "react";
import {
  useCreateHrUserMutation,
  useGetHrUsersQuery,
  useResetHrUserPasswordMutation,
  useResetHrUserTwoStepMutation,
  useUpdateHrUserMutation,
} from "../../store/hrUsersApi";
import { useAdminRole } from "../../utils/adminRoles";
import { staffRow, useStaffContext } from "../../utils/staffRows";
import PrimaryButton from "../../components/PrimaryButton.jsx";
import "../FinanceUsers/FinanceUsers.css";

const MIN_PASSWORD = 10;

const ROLES = {
  manager: { label: "Manager", hint: "Staff files, salaries, leave approval and payroll." },
  officer: { label: "Officer", hint: "Staff files, documents, hiring and leave. No salaries." },
  head_office: { label: "Head office", hint: "Reads every country, changes nothing, signs off payroll." },
};

const emptyForm = { name: "", email: "", password: "", role: "officer", active: true };

const lastSignIn = (at) =>
  at
    ? new Date(at).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
    : "Never";

function HrUsers() {
  const { role: adminRole } = useAdminRole();
  const isSuperAdmin = adminRole === "Super Admin";
  const { data, isLoading, error } = useGetHrUsersQuery();
  const [createUser, { isLoading: creating }] = useCreateHrUserMutation();
  const [updateUser, { isLoading: updating }] = useUpdateHrUserMutation();
  const [resetPassword, { isLoading: resetting }] = useResetHrUserPasswordMutation();
  const [resetTwoStep, { isLoading: clearing }] = useResetHrUserTwoStepMutation();

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  // What may be changed on the row being edited (several countries: less).
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const { market, hereName, actorIsSuperAdmin } = useStaffContext();
  const [formError, setFormError] = useState("");
  const [resetFor, setResetFor] = useState(null);
  const [newPassword, setNewPassword] = useState("");
  const [resetError, setResetError] = useState("");
  const [twoStepFor, setTwoStepFor] = useState(null);
  const [twoStepError, setTwoStepError] = useState("");
  const [notice, setNotice] = useState("");

  const users = data?.users || [];
  // A head office login is a Super Admin's to give and change.
  const canChange = (user) => isSuperAdmin || user.role !== "head_office";
  const roleChoices = Object.keys(ROLES).filter((key) => key !== "head_office" || isSuperAdmin);
  /** One row as this page sees it: role here, other countries, what may be done. */
  const view = (user) => staffRow(user, { market, actorIsSuperAdmin });

  const openCreate = () => {
    setEditingId(null);
    setEditing(null);
    setForm(emptyForm);
    setFormError("");
    setNotice("");
    setModalOpen(true);
  };

  const openEdit = (user) => {
    const here = view(user);
    setEditingId(user.id);
    setEditing(here);
    // The role in this country.
    setForm({ name: user.name || "", email: user.email || "", password: "", role: here.role || user.role, active: user.active });
    setFormError("");
    setNotice("");
    setModalOpen(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFormError("");
    try {
      if (editingId) {
        // Head office changes the name and on/off of someone who also works
        // in another country: only what may change here is sent.
        await updateUser({
          id: editingId,
          ...(editing?.can.edit === false ? {} : { name: form.name }),
          role: form.role,
          ...(editing?.can.switch_off === false ? {} : { active: form.active }),
        }).unwrap();
        setNotice("Saved.");
      } else {
        if (form.password.length < MIN_PASSWORD) {
          setFormError(`A password needs at least ${MIN_PASSWORD} characters.`);
          return;
        }
        await createUser({ name: form.name, email: form.email, password: form.password, role: form.role }).unwrap();
        setNotice(
          `${form.name} can now sign in to the HR portal. They set up two-step sign-in with an authenticator app the first time.`
        );
      }
      setModalOpen(false);
    } catch (err) {
      setFormError(err?.data?.message || "Save failed.");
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
      await resetPassword({ id: resetFor.id, password: newPassword }).unwrap();
      setNotice(`${resetFor.name}'s password was changed. Their open sign-ins were ended.`);
      setResetFor(null);
      setNewPassword("");
    } catch (err) {
      setResetError(err?.data?.message || "Reset failed.");
    }
  };

  const handleResetTwoStep = async () => {
    setTwoStepError("");
    try {
      await resetTwoStep({ id: twoStepFor.id }).unwrap();
      setNotice(`${twoStepFor.name} sets up two-step sign-in again the next time they sign in.`);
      setTwoStepFor(null);
    } catch (err) {
      setTwoStepError(err?.data?.message || "Reset failed.");
    }
  };

  return (
    <div className="biz-container finance-users-page">
      <div className="biz-header-row">
        <h1 className="biz-title">
          HR Users<span className="page-sub">Who can sign in to the HR portal.</span>
        </h1>
        <button type="button" className="biz-add-btn" onClick={openCreate}>
          <span>+</span>
          Add HR user
        </button>
      </div>

      {notice && (
        <p className="biz-empty" role="status">
          {notice}
        </p>
      )}

      <div className="biz-table-wrap">
        {isLoading ? (
          <div className="biz-loading">Loading HR users…</div>
        ) : error ? (
          <div className="biz-empty">Failed to load HR users. Full admin access is required.</div>
        ) : users.length === 0 ? (
          <div className="biz-empty">No HR users yet. Add the first HR manager.</div>
        ) : (
          <table className="biz-table responsive-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th>Role</th>
                <th>Two-step</th>
                <th>Last sign-in</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {users.map((user) => {
                const here = view(user);
                return (
                <tr key={user.id}>
                  <td data-label="Name">
                    {user.name}
                    {here.alsoIn && <span className="staff-also-in">{here.alsoIn}</span>}
                  </td>
                  <td data-label="Email">{user.email}</td>
                  {/* The role in this country. */}
                  <td data-label="Role">{ROLES[here.role]?.label || here.role}</td>
                  <td data-label="Two-step">{user.two_step ? "Set up" : "Not yet"}</td>
                  <td data-label="Last sign-in">{lastSignIn(user.last_login_at)}</td>
                  <td data-label="Status">
                    <span className={`biz-status-pill ${user.active ? "active" : "inactive"}`}>
                      {user.active ? "Active" : "Inactive"}
                    </span>
                  </td>
                  <td data-label="Actions">
                    {canChange(user) ? (
                      <div className="biz-actions">
                        <button type="button" className="biz-action-btn" onClick={() => openEdit(user)}>
                          Edit
                        </button>
                        {/* Password and two-step resets of someone who also
                            works in another country are head office's. */}
                        {here.can.password && (
                          <button
                            type="button"
                            className="biz-action-btn"
                            onClick={() => {
                              setResetFor(user);
                              setNewPassword("");
                              setResetError("");
                              setNotice("");
                            }}
                          >
                            Reset password
                          </button>
                        )}
                        {user.two_step && here.can.password && (
                          <button
                            type="button"
                            className="biz-action-btn"
                            onClick={() => {
                              setTwoStepFor(user);
                              setTwoStepError("");
                              setNotice("");
                            }}
                          >
                            Reset two-step
                          </button>
                        )}
                      </div>
                    ) : (
                      <span className="page-sub">Super Admin only</span>
                    )}
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {modalOpen && (
        <div className="biz-modal-backdrop" onClick={() => setModalOpen(false)}>
          <form className="biz-modal" onClick={(e) => e.stopPropagation()} onSubmit={handleSubmit}>
            <h2>{editingId ? "Edit HR user" : "Add HR user"}</h2>
            {!editingId && form.role !== "head_office" && (
              <p className="staff-form-note">
                They will look after the staff of {hereName}. Someone who already has an HR login is added to another
                country by head office.
              </p>
            )}
            {editing?.lockedNote && (!editing.can.edit || !editing.can.switch_off) && (
              <p className="staff-form-note" role="note">
                {editing.lockedNote}
              </p>
            )}
            <div className="biz-form-group">
              <label htmlFor="hu-name">Name</label>
              <input
                id="hu-name"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                disabled={editing?.can.edit === false}
                required
              />
            </div>
            {!editingId && (
              <div className="biz-form-group">
                <label htmlFor="hu-email">Email</label>
                <input
                  id="hu-email"
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  required
                />
              </div>
            )}
            {!editingId && (
              <div className="biz-form-group">
                <label htmlFor="hu-password">Password</label>
                <input
                  id="hu-password"
                  type="password"
                  autoComplete="new-password"
                  value={form.password}
                  onChange={(e) => setForm({ ...form, password: e.target.value })}
                  minLength={MIN_PASSWORD}
                  required
                />
                <small>At least {MIN_PASSWORD} characters. Give it to them in person.</small>
              </div>
            )}
            <div className="biz-form-group">
              <label htmlFor="hu-role">{editing?.multi ? "Role in this country" : "Role"}</label>
              <select id="hu-role" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
                {roleChoices.map((key) => (
                  <option key={key} value={key}>
                    {ROLES[key].label}
                  </option>
                ))}
              </select>
              <small>{ROLES[form.role]?.hint}</small>
            </div>
            {editingId && (
              <div className="biz-form-group">
                <label htmlFor="hu-active">Status</label>
                <select
                  id="hu-active"
                  value={form.active ? "true" : "false"}
                  onChange={(e) => setForm({ ...form, active: e.target.value === "true" })}
                  disabled={editing?.can.switch_off === false}
                >
                  <option value="true">Active</option>
                  <option value="false">Inactive (cannot sign in)</option>
                </select>
              </div>
            )}
            {formError && <p className="biz-empty">{formError}</p>}
            <div className="biz-modal-actions">
              <PrimaryButton type="submit" disabled={creating || updating}>
                {creating || updating ? "Saving…" : "Save"}
              </PrimaryButton>
              <button type="button" className="biz-action-btn" onClick={() => setModalOpen(false)}>
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}

      {resetFor && (
        <div className="biz-modal-backdrop" onClick={() => setResetFor(null)}>
          <form className="biz-modal" onClick={(e) => e.stopPropagation()} onSubmit={handleResetPassword}>
            <h2>Reset password</h2>
            <p>{resetFor.name} will be signed out everywhere.</p>
            <div className="biz-form-group">
              <label htmlFor="hu-new-password">New password</label>
              <input
                id="hu-new-password"
                type="password"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
                minLength={MIN_PASSWORD}
              />
              <small>At least {MIN_PASSWORD} characters.</small>
            </div>
            {resetError && <p className="biz-empty">{resetError}</p>}
            <div className="biz-modal-actions">
              <PrimaryButton type="submit" disabled={resetting}>
                {resetting ? "Resetting…" : "Reset"}
              </PrimaryButton>
              <button type="button" className="biz-action-btn" onClick={() => setResetFor(null)}>
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}

      {twoStepFor && (
        <div className="biz-modal-backdrop" onClick={() => setTwoStepFor(null)}>
          <div className="biz-modal" onClick={(e) => e.stopPropagation()}>
            <h2>Reset two-step sign-in</h2>
            <p>
              For a lost or new phone. {twoStepFor.name} will be signed out and asked to set up their authenticator
              app again at the next sign-in.
            </p>
            {twoStepError && <p className="biz-empty">{twoStepError}</p>}
            <div className="biz-modal-actions">
              <PrimaryButton type="button" onClick={handleResetTwoStep} disabled={clearing}>
                {clearing ? "Resetting…" : "Reset two-step"}
              </PrimaryButton>
              <button type="button" className="biz-action-btn" onClick={() => setTwoStepFor(null)}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default HrUsers;
