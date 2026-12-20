import React, { useState, useRef } from "react";
import { useNavigate } from "react-router-dom";
import DataTable from "../../components/DataTable/DataTable.jsx";
import SuccessModal from "../../components/SuccessModal.jsx";
import FilterDropdown from "../../components/FilterDropdown.jsx";
import AddAdminModal from "../../components/AddAdminModal.jsx";
import EditAdminModal from "../../components/EditAdminModal.jsx";
import ConfirmationModal from "../../components/ConfirmationModal.jsx";
import {
  useDeleteAdminMutation,
  useGetAdminsQuery,
  useToggleAdminStatusMutation
} from "../../store/adminApi.js";
import { staffRow, useStaffContext } from "../../utils/staffRows";
import "./AdminManagement.css";

const COUNTRY_GM = "Country GM";

function AdminStatusToggle({ active, onToggle, disabled, title }) {
  return (
    <button
      type="button"
      className={`admin-activation-toggle${active ? " active" : ""}`}
      onClick={disabled ? undefined : onToggle}
      disabled={disabled}
      title={title}
      aria-label={active ? "Switch off" : "Switch on"}
    >
      <span
        className="admin-activation-toggle-dot"
        style={{ left: active ? 18 : 2 }}
      />
    </button>
  );
}

function AdminActions({ onEdit, onView, onRemove, removeLabel }) {
  return (
    <div className="admin-actions">
      {onEdit && (
        <button type="button" className="admin-action-btn" onClick={onEdit} title="Edit">
          <img src="/icons/pencil.svg" alt="Edit" />
        </button>
      )}
      <button type="button" className="admin-action-btn" onClick={onView} title="View">
        <img src="/icons/eye.svg" alt="View" />
      </button>
      {onRemove && (
        <button type="button" className="admin-action-btn" onClick={onRemove} title={removeLabel}>
          <img src="/icons/trash.svg" alt={removeLabel} />
        </button>
      )}
    </div>
  );
}

function AdminManagement() {
  const navigate = useNavigate();
  const filterButtonRef = useRef(null);
  const [filterOpen, setFilterOpen] = useState(false);
  const [filters, setFilters] = useState({});
  const [success, setSuccess] = useState(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editAdminId, setEditAdminId] = useState(null);
  const [editRow, setEditRow] = useState(null);
  const [removing, setRemoving] = useState(null);
  const [actionError, setActionError] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const { market, hereName, actorIsSuperAdmin } = useStaffContext();

  // API Hooks
  const { data, isLoading, refetch } = useGetAdminsQuery({
    page: currentPage,
    limit: 5,
    search: searchTerm,
    role: filters.role || undefined,
    status: filters.status === "Active" ? true : filters.status === "Inactive" ? false : undefined
  });
  const [toggleAdminStatus] = useToggleAdminStatusMutation();
  const [deleteAdmin] = useDeleteAdminMutation();

  /** One row as this page sees it: role here, other countries, what may be done. */
  const view = (row) => staffRow(row, { market, actorIsSuperAdmin });

  const handleToggleActive = async (adminId, currentStatus) => {
    setActionError("");
    try {
      await toggleAdminStatus({
        id: adminId,
        isActive: !currentStatus
      }).unwrap();
      refetch();
    } catch (err) {
      console.error("Error toggling admin status:", err);
      setActionError(err?.data?.message || "That could not be changed. Try again.");
    }
  };

  const handleEdit = (admin) => {
    setEditAdminId(admin._id);
    setEditRow(admin);
    setEditModalOpen(true);
  };

  const handleRemove = async () => {
    const row = removing;
    if (!row) return;
    setActionError("");
    const name = `${row.firstName || ""} ${row.lastName || ""}`.trim() || "This admin";
    try {
      const answer = await deleteAdmin(row._id).unwrap();
      refetch();
      setSuccess(
        answer?.removed_from
          ? { title: `Removed from ${hereName}`, subtitle: `${name} no longer works in ${hereName}. Their other countries are not changed.` }
          : { title: "Admin deleted", subtitle: `${name} can no longer sign in.` }
      );
    } catch (err) {
      console.error("Error removing admin:", err);
      setActionError(err?.data?.message || "That could not be done. Try again.");
    }
  };

  const handleSearch = (value) => {
    setSearchTerm(value);
    setCurrentPage(1);
  };

  const handlePageChange = (page) => {
    setCurrentPage(page);
  };

  const columns = [
    {
      title: "Profile Photo",
      key: "profilePhoto",
      dataIndex: "profilePhoto",
      width: "127px",
      mobile: { featured: true, order: 0 },
      render: (row) => (
        <div className="admin-profile-photo-cell">
          <img
            src={row.profileImage || "/icons/user.svg"}
            alt="Admin"
            className="admin-name-img"
          />
        </div>
      )
    },
    {
      title: "Name",
      key: "name",
      dataIndex: "name",
      width: "flex",
      mobile: { featured: true, order: 1 },
      render: (row) => {
        const { alsoIn } = view(row);
        return (
          <span className="admin-name-text">
            {`${row.firstName} ${row.lastName}`}
            {alsoIn && <span className="admin-also-in">{alsoIn}</span>}
          </span>
        );
      }
    },
    {
      title: "Phone Number",
      key: "phone",
      dataIndex: "phone",
      width: "flex",
      render: (row) => (
        <span className="admin-phone-cell">
          {row.phone}
        </span>
      )
    },
    {
      title: "Email",
      key: "email",
      dataIndex: "email",
      width: "203px",
      render: (row) => (
        <span className="admin-email-cell">
          {row.email}
        </span>
      )
    },
    {
      title: "Role",
      key: "role",
      dataIndex: "role",
      width: "136px",
      // The role in this country: someone in several can hold another elsewhere.
      render: (row) => (
        <span className="admin-role-cell">
          {view(row).role}
        </span>
      )
    },
    {
      title: "Status",
      key: "status",
      dataIndex: "status",
      width: "flex",
      render: (row) => {
        const { can, lockedNote } = view(row);
        return (
          <AdminStatusToggle
            active={row.isActive}
            disabled={!can.switch_off}
            title={can.switch_off ? undefined : lockedNote || "Head office changes this."}
            onToggle={() => handleToggleActive(row._id, row.isActive)}
          />
        );
      }
    },
    {
      title: "Action",
      key: "action",
      dataIndex: "action",
      width: "120px",
      render: (row) => {
        const { can, multi, role } = view(row);
        // A Country GM is head office's to change; so is a role nobody here
        // may give. With nothing to change here, there is no Edit.
        const roleLocked = role === COUNTRY_GM && !actorIsSuperAdmin;
        const editable = !roleLocked || can.edit;
        return (
          <AdminActions
            onEdit={editable ? () => handleEdit(row) : null}
            onView={() => navigate(`/admin-management/${row._id}`)}
            onRemove={can.remove ? () => setRemoving(row) : null}
            removeLabel={multi ? `Remove from ${hereName}` : "Delete"}
          />
        );
      }
    }
  ];

  const handleFilterApply = (newFilters) => {
    setFilters(newFilters);
    setCurrentPage(1);
    setFilterOpen(false);
  };

  return (
    <div className="admin-management-container">
      <div className="admin-management-header-row">
        <span className="admin-management-title">
          Admin Management
          <span className="page-sub">Who can sign in to this admin, and with which role.</span>
        </span>
        <button className="admin-management-add-btn" onClick={() => setModalOpen(true)}>
          + Add New Admin
        </button>
      </div>
      {actionError && (
        <p className="admin-management-error" role="alert">
          {actionError}
        </p>
      )}
      <DataTable
        columns={columns}
        data={data?.admins || []}
        loading={isLoading}
        onSearch={handleSearch}
        onFilter={() => setFilterOpen(!filterOpen)}
        filterButtonRef={filterButtonRef}
        filterDropdown={
          <FilterDropdown
            open={filterOpen}
            onClose={() => setFilterOpen(false)}
            onApply={handleFilterApply}
            anchorEl={filterButtonRef.current}
          />
        }
        pagination={{
          current: currentPage,
          total: data?.total || 0,
          pageSize: 5,
          onChange: handlePageChange
        }}
        title="Admins"
      />
      <AddAdminModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        onSuccess={() => {
          setSuccess({ title: "Admin Updated", subtitle: "The admin was successfully updated." });
          setModalOpen(false);
          refetch();
        }}
      />
      <EditAdminModal
        open={editModalOpen}
        onClose={() => setEditModalOpen(false)}
        adminId={editAdminId}
        row={editRow}
        onSuccess={() => {
          setSuccess({ title: "Admin Updated", subtitle: "The admin was successfully updated." });
          setEditModalOpen(false);
          refetch();
        }}
      />
      <ConfirmationModal
        open={Boolean(removing)}
        onClose={() => setRemoving(null)}
        onConfirm={handleRemove}
        title={removing && view(removing).multi ? `Remove from ${hereName}?` : "Delete this admin?"}
        message={
          removing
            ? view(removing).multi
              ? `${removing.firstName} ${removing.lastName} will no longer work in ${hereName}. ${view(removing).alsoIn}: that stays as it is.`
              : `${removing.firstName} ${removing.lastName} will no longer be able to sign in. This cannot be undone.`
            : ""
        }
      />
      <SuccessModal
        open={Boolean(success)}
        onClose={() => setSuccess(null)}
        title={success?.title || ""}
        subtitle={success?.subtitle || ""}
      />
    </div>
  );
}

export default AdminManagement;
