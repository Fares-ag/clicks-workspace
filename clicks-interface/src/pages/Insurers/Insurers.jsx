import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useCreateInsurerMutation, useGetInsurersQuery } from "../../store/insurersApi";
import TowPartners from "./TowPartners.jsx";
import DemoLinks from "./DemoLinks.jsx";
import "../BusinessManagement/Businesses.css";
import "./Insurers.css";

const emptyForm = { name: "", phone: "", email: "", hotline: "" };

/**
 * Insurers: the insurance companies whose covered cars Sanad RSA serves, and
 * (second tab) the tow partners. Full admins only.
 */
function Insurers() {
  const navigate = useNavigate();
  const [tab, setTab] = useState("insurers");
  // Insurers only: dealerships have their own page (Dealerships.jsx).
  const { data, isLoading, error } = useGetInsurersQuery({ kind: "insurer" });
  const [createInsurer, { isLoading: creating }] = useCreateInsurerMutation();

  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [formError, setFormError] = useState("");

  const insurers = data?.insurers || [];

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
      setFormError("The insurer needs a name.");
      return;
    }
    try {
      const result = await createInsurer({
        name,
        phone: form.phone.trim(),
        email: form.email.trim(),
        hotline: form.hotline.trim(),
      }).unwrap();
      setModalOpen(false);
      const id = result?.insurer?.id;
      // Straight to its screen, to set what the cover includes.
      if (id) navigate(`/insurers/${id}`);
    } catch (err) {
      setFormError(err?.data?.message || "The insurer could not be added.");
    }
  };

  return (
    <div className="biz-container ins-page">
      <div className="biz-header-row">
        <h1 className="biz-title">
          Insurers
          <span className="page-sub">
            Insurance companies whose covered cars Sanad RSA serves, the tow partners, and private
            links to the portal's demo.
          </span>
        </h1>
        {tab === "insurers" && (
          <div className="biz-header-actions">
            <button type="button" className="biz-add-btn" onClick={openAdd}>
              <span>+</span>
              Add insurer
            </button>
          </div>
        )}
      </div>

      <div className="amr-tabs" role="tablist" aria-label="Insurers and tow partners">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "insurers"}
          className={`amr-tab ins-tab${tab === "insurers" ? " active" : ""}`}
          onClick={() => setTab("insurers")}
        >
          Insurers
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "tow"}
          className={`amr-tab ins-tab${tab === "tow" ? " active" : ""}`}
          onClick={() => setTab("tow")}
        >
          Tow partners
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "demo"}
          className={`amr-tab ins-tab${tab === "demo" ? " active" : ""}`}
          onClick={() => setTab("demo")}
        >
          Demo links
        </button>
      </div>

      {tab === "insurers" ? (
        <div className="biz-table-wrap">
          {isLoading ? (
            <div className="biz-loading">Loading insurers…</div>
          ) : error ? (
            <div className="biz-empty">
              {error?.data?.message || "Failed to load insurers. Full admin access is required."}
            </div>
          ) : insurers.length === 0 ? (
            <div className="biz-empty">No insurers yet. Add the first one.</div>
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
                {insurers.map((insurer) => (
                  <tr key={insurer.id} onClick={() => navigate(`/insurers/${insurer.id}`)}>
                    <td data-label="Name">
                      <div className="biz-name">{insurer.name}</div>
                      {insurer.hotline && (
                        <div className="biz-muted">Customers' hotline {insurer.hotline}</div>
                      )}
                    </td>
                    <td data-label="Status">
                      <span className={`biz-badge ${insurer.isActive ? "active" : "inactive"}`}>
                        {insurer.isActive ? "Active" : "Not active"}
                      </span>
                    </td>
                    <td data-label="Cars on cover" className="ins-number">
                      {Number(insurer.cars_on_cover || 0).toLocaleString()}
                    </td>
                    <td data-label="Open cases" className="ins-number">
                      {Number(insurer.open_cases || 0).toLocaleString()}
                    </td>
                    <td data-label="Logins" className="ins-number">
                      {Number(insurer.logins || 0).toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      ) : tab === "demo" ? (
        <DemoLinks />
      ) : (
        <TowPartners />
      )}

      {modalOpen && (
        <div className="biz-modal-backdrop" onClick={() => setModalOpen(false)}>
          <form className="biz-modal" onClick={(e) => e.stopPropagation()} onSubmit={handleCreate}>
            <h2 className="biz-section-title">Add insurer</h2>
            <p className="ins-modal-text">
              Add the company first. Its cover terms, covered cars and portal logins are set on its
              own screen next.
            </p>
            <div className="ins-modal-fields">
              <div className="biz-field">
                <label htmlFor="ins-new-name">Name *</label>
                <input
                  id="ins-new-name"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  maxLength={200}
                  required
                  autoFocus
                />
              </div>
              <div className="biz-field">
                <label htmlFor="ins-new-phone">Phone</label>
                <input
                  id="ins-new-phone"
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  maxLength={40}
                />
              </div>
              <div className="biz-field">
                <label htmlFor="ins-new-email">Email</label>
                <input
                  id="ins-new-email"
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  maxLength={200}
                />
              </div>
              <div className="biz-field">
                <label htmlFor="ins-new-hotline">Customers' hotline</label>
                <input
                  id="ins-new-hotline"
                  value={form.hotline}
                  onChange={(e) => setForm({ ...form, hotline: e.target.value })}
                  maxLength={40}
                />
              </div>
            </div>
            {formError && <div className="biz-error">{formError}</div>}
            <div className="biz-actions">
              <button type="submit" className="biz-btn-primary" disabled={creating}>
                {creating ? "Adding…" : "Add insurer"}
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

export default Insurers;
