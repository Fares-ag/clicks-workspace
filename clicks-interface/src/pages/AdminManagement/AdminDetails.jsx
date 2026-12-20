import React, { useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useGetAdminByIdQuery } from "../../store/adminApi.js";
import EditAdminModal from "../../components/EditAdminModal.jsx";
import { joinNames, staffRow, useStaffContext } from "../../utils/staffRows";
import "./AdminDetails.css";

function StatusBadge({ isActive }) {
  return (
    <div className={`admin-status-badge ${isActive ? 'active' : 'inactive'}`}>
      {isActive ? 'Active' : 'Inactive'}
    </div>
  );
}

function AdminDetails() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { data, isLoading, error } = useGetAdminByIdQuery(id);
  const [editModalOpen, setEditModalOpen] = useState(false);
  const { market, actorIsSuperAdmin } = useStaffContext();

  if (isLoading) {
    return (
      <div className="admin-details-wrapper">
        <div className="admin-details-loading">Loading admin details...</div>
      </div>
    );
  }

  if (error || !data?.admin) {
    return (
      <div className="admin-details-wrapper">
        <div className="admin-details-error">Admin not found</div>
      </div>
    );
  }

  const admin = data.admin;
  // The role in this country, the person's other countries, and whether
  // anything here is theirs to change (a Country GM is head office's).
  const here = staffRow(admin, { market, actorIsSuperAdmin });
  const editable = here.can.edit || !(here.role === "Country GM" && !actorIsSuperAdmin);

  return (
    <div className="admin-details-wrapper">
      {/* Page Header */}
      <div className="admin-details-header-row">
        <button 
          className="admin-details-back-btn"
          onClick={() => navigate('/admin-management')}
        >
          <img src="/icons/long-arrow-left.svg" alt="Back" />
        </button>
        <h1 className="admin-details-page-title">Admin Details</h1>
      </div>

      <div className="admin-details-container">
        {/* Profile Information Section */}
        <div className="admin-details-profile-section">
          {/* User Image Card */}
          <div className="admin-details-card admin-details-user-card">
            <div className="admin-details-user-info">
              <div className="admin-details-avatar">
                <img 
                  src={admin.profileImage || "/icons/user.svg"} 
                  alt={`${admin.firstName} ${admin.lastName}`}
                />
              </div>
              <div className="admin-details-user-text">
                <h2 className="admin-details-user-name">
                  {admin.firstName} {admin.lastName}
                </h2>
                <p className="admin-details-user-role">{here.role}</p>
                {here.alsoIn && <p className="admin-details-user-role">{here.alsoIn}</p>}
              </div>
            </div>
          </div>

          {/* Personal Information Card */}
          <div className="admin-details-card admin-details-info-card">
            <div className="admin-details-info-content">
              <h3 className="admin-details-info-title">Personal Information</h3>
              
              <div className="admin-details-info-grid">
                {/* Left Column */}
                <div className="admin-details-info-column">
                  <div className="admin-details-info-group">
                    <label className="admin-details-info-label">First Name</label>
                    <p className="admin-details-info-value">{admin.firstName}</p>
                  </div>
                  
                  <div className="admin-details-info-group">
                    <label className="admin-details-info-label">Email address</label>
                    <p className="admin-details-info-value">{admin.email}</p>
                  </div>
                  
                  <div className="admin-details-info-group">
                    <label className="admin-details-info-label">{here.multi ? "Role in this country" : "Role"}</label>
                    <p className="admin-details-info-value">{here.role}</p>
                  </div>

                  {here.multi && (
                    <div className="admin-details-info-group">
                      <label className="admin-details-info-label">Other countries</label>
                      <p className="admin-details-info-value">
                        {joinNames(here.others)}. Head office changes their countries.
                      </p>
                    </div>
                  )}
                </div>

                {/* Right Column */}
                <div className="admin-details-info-column">
                  <div className="admin-details-info-group">
                    <label className="admin-details-info-label">Last Name</label>
                    <p className="admin-details-info-value">{admin.lastName}</p>
                  </div>
                  
                  <div className="admin-details-info-group">
                    <label className="admin-details-info-label">Phone</label>
                    <p className="admin-details-info-value">{admin.phone}</p>
                  </div>
                  
                  <div className="admin-details-info-group">
                    <label className="admin-details-info-label">Status</label>
                    <StatusBadge isActive={admin.isActive} />
                  </div>
                </div>
              </div>
            </div>

            {/* Edit Button */}
            {editable && (
              <button
                className="admin-details-edit-btn"
                onClick={() => setEditModalOpen(true)}
              >
                <img src="/icons/pencil.svg" alt="Edit" />
                Edit
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Edit Modal */}
      <EditAdminModal
        open={editModalOpen}
        onClose={() => setEditModalOpen(false)}
        adminId={id}
        onSuccess={() => {
          setEditModalOpen(false);
        }}
      />
    </div>
  );
}

export default AdminDetails;
