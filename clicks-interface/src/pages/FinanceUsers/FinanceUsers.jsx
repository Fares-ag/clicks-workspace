import React, { useState } from "react";
import {
  useCreateFinanceUserMutation,
  useGetFinanceUsersQuery,
  useResetFinanceUserPasswordMutation,
  useUpdateFinanceUserMutation,
} from "../../store/financeApi";
import PrimaryButton from "../../components/PrimaryButton.jsx";
import { staffRow, useStaffContext } from "../../utils/staffRows";
import "./FinanceUsers.css";

const FINANCE_ROLES = { admin: "Admin", operator: "Operator" };

const emptyForm = {
  name: "",
  email: "",
  phone: "",
  password: "",
  role: "operator",
  isActive: true,
};

function FinanceUsers() {
  const { data, isLoading, error, refetch } = useGetFinanceUsersQuery();
  const [createUser, { isLoading: creating }] = useCreateFinanceUserMutation();
  const [updateUser] = useUpdateFinanceUserMutation();
  const [resetPassword] = useResetFinanceUserPasswordMutation();

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  // What may be changed on the row being edited (several countries: less).
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [resetId, setResetId] = useState(null);
  const [newPassword, setNewPassword] = useState("");
  const [formError, setFormError] = useState("");
  const { market, hereName, actorIsSuperAdmin } = useStaffContext();

  const users = data?.users || [];
  /** One row as this page sees it: role here, other countries, what may be done. */
  const view = (user) => staffRow(user, { market, actorIsSuperAdmin });

  const openCreate = () => {
    setEditingId(null);
    setEditing(null);
    setForm(emptyForm);
    setFormError("");
    setModalOpen(true);
  };

  const openEdit = (user) => {
    const here = view(user);
    setEditingId(user.id || user._id);
    setEditing(here);
    setForm({
      name: user.name || "",
      email: user.email || "",
      phone: user.phone || "",
      password: "",
      // The role in this country.
      role: here.role || user.role || "operator",
      isActive: user.isActive !== false,
    });
    setFormError("");
    setModalOpen(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFormError("");
    try {
      if (editingId) {
        // Head office changes the name, phone and on/off of someone who also
        // works in another country: only what may change here is sent.
        await updateUser({
          id: editingId,
          ...(editing?.can.edit === false ? {} : { name: form.name, phone: form.phone }),
          role: form.role,
          ...(editing?.can.switch_off === false ? {} : { isActive: form.isActive }),
        }).unwrap();
      } else {
        if (!form.password) {
          setFormError("Password is required for new users.");
          return;
        }
        await createUser({
          name: form.name,
          email: form.email,
          phone: form.phone,
          password: form.password,
          role: form.role,
        }).unwrap();
      }
      setModalOpen(false);
      refetch();
    } catch (err) {
      setFormError(err?.data?.message || "Save failed.");
    }
  };

  const handleResetPassword = async (e) => {
    e.preventDefault();
    if (!resetId || !newPassword) return;
    try {
      await resetPassword({ id: resetId, password: newPassword }).unwrap();
      setResetId(null);
      setNewPassword("");
    } catch (err) {
      setFormError(err?.data?.message || "Reset failed.");
    }
  };

  return (
    <div className="biz-container finance-users-page">
      <div className="biz-header-row">
        <h1 className="biz-title">Finance Users<span className="page-sub">Who can sign in to the finance portal.</span></h1>
        <button type="button" className="biz-add-btn" onClick={openCreate}>
          <span>+</span>
          Add finance user
        </button>
      </div>

      <div className="biz-table-wrap">
        {isLoading ? (
          <div className="biz-loading">Loading finance users…</div>
        ) : error ? (
          <div className="biz-empty">
            Failed to load finance users. Full admin access is required.
          </div>
        ) : users.length === 0 ? (
          <div className="biz-empty">No finance users yet</div>
        ) : (
          <table className="biz-table responsive-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th>Phone</th>
                <th>Role</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {users.map((user) => {
                const here = view(user);
                return (
                  <tr key={user.id || user._id}>
                    <td data-label="Name">
                      {user.name}
                      {here.alsoIn && <span className="staff-also-in">{here.alsoIn}</span>}
                    </td>
                    <td data-label="Email">{user.email}</td>
                    <td data-label="Phone">{user.phone || "—"}</td>
                    {/* The role in this country. */}
                    <td data-label="Role">{here.role}</td>
                    <td data-label="Status">
                      <span
                        className={`biz-status-pill ${user.isActive ? "active" : "inactive"}`}
                      >
                        {user.isActive ? "Active" : "Inactive"}
                      </span>
                    </td>
                    <td data-label="Actions">
                      <div className="biz-actions">
                        <button
                          type="button"
                          className="biz-action-btn"
                          onClick={() => openEdit(user)}
                        >
                          Edit
                        </button>
                        {here.can.password && (
                          <button
                            type="button"
                            className="biz-action-btn"
                            onClick={() => {
                              setResetId(user.id || user._id);
                              setNewPassword("");
                              setFormError("");
                            }}
                          >
                            Reset password
                          </button>
                        )}
                      </div>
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
          <form
            className="biz-modal"
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSubmit}
          >
            <h2>{editingId ? "Edit finance user" : "Add finance user"}</h2>
            {!editingId && (
              <p className="staff-form-note">
                They will keep the books of {hereName}. Someone who already has a finance login is added to another
                country by head office.
              </p>
            )}
            {editing?.lockedNote && (!editing.can.edit || !editing.can.switch_off) && (
              <p className="staff-form-note" role="note">
                {editing.lockedNote}
              </p>
            )}
            <div className="biz-form-group">
              <label htmlFor="fu-name">Name</label>
              <input
                id="fu-name"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                disabled={editing?.can.edit === false}
                required
              />
            </div>
            {!editingId && (
              <div className="biz-form-group">
                <label htmlFor="fu-email">Email</label>
                <input
                  id="fu-email"
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  required
                />
              </div>
            )}
            <div className="biz-form-group">
              <label htmlFor="fu-phone">Phone</label>
              <input
                id="fu-phone"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                disabled={editing?.can.edit === false}
              />
            </div>
            {!editingId && (
              <div className="biz-form-group">
                <label htmlFor="fu-password">Password</label>
                <input
                  id="fu-password"
                  type="password"
                  value={form.password}
                  onChange={(e) =>
                    setForm({ ...form, password: e.target.value })
                  }
                  required
                />
              </div>
            )}
            <div className="biz-form-group">
              <label htmlFor="fu-role">{editing?.multi ? "Role in this country" : "Role"}</label>
              <select
                id="fu-role"
                value={form.role}
                onChange={(e) => setForm({ ...form, role: e.target.value })}
              >
                <option value="operator">{FINANCE_ROLES.operator}</option>
                <option value="admin">{FINANCE_ROLES.admin}</option>
              </select>
            </div>
            {editingId && (
              <div className="biz-form-group">
                <label htmlFor="fu-active">Active</label>
                <select
                  id="fu-active"
                  value={form.isActive ? "true" : "false"}
                  onChange={(e) =>
                    setForm({ ...form, isActive: e.target.value === "true" })
                  }
                  disabled={editing?.can.switch_off === false}
                >
                  <option value="true">Active</option>
                  <option value="false">Inactive</option>
                </select>
              </div>
            )}
            {formError && <p className="biz-empty">{formError}</p>}
            <div className="biz-modal-actions">
              <PrimaryButton type="submit" disabled={creating}>
                {creating ? "Saving…" : "Save"}
              </PrimaryButton>
              <button type="button" className="biz-action-btn" onClick={() => setModalOpen(false)}>
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}

      {resetId && (
        <div className="biz-modal-backdrop" onClick={() => setResetId(null)}>
          <form
            className="biz-modal"
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleResetPassword}
          >
            <h2>Reset password</h2>
            <div className="biz-form-group">
              <label htmlFor="fu-new-password">New password</label>
              <input
                id="fu-new-password"
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
                minLength={6}
              />
            </div>
            <div className="biz-modal-actions">
              <PrimaryButton type="submit">Reset</PrimaryButton>
              <button type="button" className="biz-action-btn" onClick={() => setResetId(null)}>
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

export default FinanceUsers;
