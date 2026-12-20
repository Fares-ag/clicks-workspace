import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useCreateDealershipMutation, useGetDealershipsQuery } from "../../store/dealersApi";
import "../BusinessManagement/Businesses.css";
import "./Insurers.css";

const emptyForm = { name: "", phone: "", email: "", hotline: "" };

/**
 * Dealerships: car dealers that buy roadside cover for the cars they sell.
 * The same accounts as insurers (kind "dealer"), with cover plans and
 * branches on each dealership's screen. Full admins only.
 */
function Dealerships() {
  const navigate = useNavigate();
  const { data, isLoading, error } = useGetDealershipsQuery();
  const [createDealership, { isLoading: creating }] = useCreateDealershipMutation();
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [formError, setFormError] = useState("");

  const dealers = data?.insurers || [];

  const openAdd = () => {
    setForm(emptyForm);
    setFormError("");
    setModalOpen(true);
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    setFormError("");
    const name = form.name.trim();
    if (!name) {
      setFormError("The dealership needs a name.");
      return;
    }
    try {
      const result = await createDealership({
        name,
        phone: form.phone.trim(),
        email: form.email.trim(),
        hotline: form.hotline.trim(),
      }).unwrap();
      setModalOpen(false);
      const id = result?.insurer?.id;
      // Straight to its screen, to set its terms, plans and branches.
      if (id) navigate(`/dealerships/${id}`);
    } catch (err) {
      setFormError(err?.data?.message || "The dealership could not be added.");
    }
  };

  const field = (key, label, extra = {}) => (
    <div className="biz-field">
      <label htmlFor={`dealer-new-${key}`}>{label}</label>
      <input
        id={`dealer-new-${key}`}
        value={form[key]}
        onChange={(e) => setForm({ ...form, [key]: e.target.value })}
        {...extra}
      />
    </div>
  );

  return (
    <div className="biz-container ins-page">
      <div className="biz-header-row">
        <h1 className="biz-title">
          Dealerships
          <span className="page-sub">Car dealers that buy roadside cover for the cars they sell.</span>
        </h1>
        <div className="biz-header-actions">
          <button type="button" className="biz-add-btn" onClick={openAdd}>
            <span>+</span>
            Add dealership
          </button>
        </div>
      </div>

      <div className="biz-table-wrap">
        {isLoading ? (
          <div className="biz-loading">Loading dealerships…</div>
        ) : error ? (
          <div className="biz-empty">
            {error?.data?.message || "Failed to load dealerships. Full admin access is required."}
          </div>
        ) : dealers.length === 0 ? (
          <div className="biz-empty">No dealerships yet. Add the first one.</div>
        ) : (
          <table className="biz-table responsive-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Status</th>
                <th>Cars on cover</th>
                <th>Open cases</th>
                <th>Logins</th>
              </tr>
            </thead>
            <tbody>
              {dealers.map((d) => (
                <tr key={d.id} onClick={() => navigate(`/dealerships/${d.id}`)}>
                  <td data-label="Name">
                    <div className="biz-name">{d.name}</div>
                    {d.hotline && <div className="biz-muted">Customers' hotline {d.hotline}</div>}
                  </td>
                  <td data-label="Status">
                    <span className={`biz-badge ${d.isActive ? "active" : "inactive"}`}>
                      {d.isActive ? "Active" : "Not active"}
                    </span>
                  </td>
                  <td data-label="Cars on cover" className="ins-number">
                    {Number(d.cars_on_cover || 0).toLocaleString()}
                  </td>
                  <td data-label="Open cases" className="ins-number">
                    {Number(d.open_cases || 0).toLocaleString()}
                  </td>
                  <td data-label="Logins" className="ins-number">
                    {Number(d.logins || 0).toLocaleString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {modalOpen && (
        <div className="biz-modal-backdrop" onClick={() => setModalOpen(false)}>
          <form className="biz-modal" onClick={(e) => e.stopPropagation()} onSubmit={handleCreate}>
            <h2 className="biz-section-title">Add dealership</h2>
            <p className="ins-modal-text">
              Add the dealership first. Its terms, cover plans, branches and portal logins are set on its own
              screen next.
            </p>
            <div className="ins-modal-fields">
              {field("name", "Name *", { maxLength: 200, required: true, autoFocus: true })}
              {field("phone", "Phone", { maxLength: 40 })}
              {field("email", "Email", { maxLength: 200, type: "email" })}
              {field("hotline", "Customers' hotline", { maxLength: 40 })}
            </div>
            {formError && <div className="biz-error">{formError}</div>}
            <div className="biz-actions">
              <button type="submit" className="biz-btn-primary" disabled={creating}>
                {creating ? "Adding…" : "Add dealership"}
              </button>
              <button type="button" className="biz-btn-secondary" onClick={() => setModalOpen(false)}>
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

export default Dealerships;
