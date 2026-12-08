import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useGetCustomersQuery, useUpdateCustomerMutation } from "../../store/customerApi";
import { useDebouncedValue } from "../../hooks/useDebouncedValue";
import { useAdminRole } from "../../utils/adminRoles";
import DataTable from "../../components/DataTable/DataTable.jsx";
import SuccessModal from "../../components/SuccessModal.jsx";
import ConfirmationModal from "../../components/ConfirmationModal.jsx";
import CustomSelect from "../../components/CustomSelect.jsx";
import EditClientModal from "../../components/EditClientModal.jsx";
import "../../components/FilterDropdown.css";
import "./ClientManagement.css";

const PAGE_SIZE = 10;

const STATUS_OPTIONS = [
  { value: "", label: "All clients" },
  { value: "Active", label: "Active" },
  { value: "Inactive", label: "Blocked" }
];

/** Only a full admin can block a client (the server refuses anyone else). */
function ClientStatusToggle({ active, onToggle, disabled }) {
  return (
    <button
      type="button"
      className={`client-activation-toggle${active ? " active" : ""}`}
      onClick={onToggle}
      disabled={disabled}
      aria-pressed={active}
      aria-label={active ? "Active: click to block" : "Blocked: click to unblock"}
    >
      <span
        className="client-activation-toggle-dot"
        style={{ left: active ? 22 : 4 }}
      />
    </button>
  );
}

/** What everyone else sees instead of the switch. */
function ClientStatusLabel({ active }) {
  return (
    <span className={`client-status-label${active ? " active" : ""}`}>
      {active ? "Active" : "Blocked"}
    </span>
  );
}

function ClientFilterDropdown({ open, value, onClose, onApply }) {
  const [status, setStatus] = useState(value);
  if (!open) return null;
  return (
    <>
      <div className="filter-overlay" onClick={onClose} />
      <div className="filter-dropdown">
        <div className="filter-header">
          <span className="filter-title">Filter</span>
        </div>
        <div className="filter-subtitle">Select your filter by:</div>
        <div className="filter-field">
          <label className="filter-label">Status</label>
          <CustomSelect
            value={status}
            onChange={setStatus}
            options={STATUS_OPTIONS}
            placeholder="All clients"
          />
        </div>
        <div className="filter-actions-row">
          <button
            type="button"
            className="filter-clear-btn"
            onClick={() => {
              setStatus("");
              onApply("");
              onClose();
            }}
          >
            Clear
          </button>
          <button
            type="button"
            className="filter-apply-btn"
            onClick={() => {
              onApply(status);
              onClose();
            }}
          >
            Apply
          </button>
        </div>
      </div>
    </>
  );
}

function ClientUserCell({ client }) {
  return (
    <div className="client-user-cell">
      <img
        src={client.profileImage || "/icons/user.svg"}
        alt="Client"
        className="client-user-img"
      />
      <div className="client-user-info">
        <div className="client-user-name">
          {client.firstName} {client.lastName}
        </div>
        <div className="client-user-email">
          {client.email}
        </div>
      </div>
    </div>
  );
}

function ClientActions({ onEdit, onView }) {
  return (
    <div className="client-actions">
      <button className="client-action-btn" onClick={onEdit} aria-label="Edit client">
        <img src="/icons/pencil.svg" alt="" />
      </button>
      <button className="client-action-btn" onClick={onView} aria-label="View client">
        <img src="/icons/eye.svg" alt="" />
      </button>
    </div>
  );
}

function errorText(err, fallback) {
  if (err?.status === "FETCH_ERROR" || err?.status === "TIMEOUT_ERROR") {
    return "No connection to the server. Check the internet and try again.";
  }
  return err?.data?.message || fallback;
}

function ClientManagement() {
  const navigate = useNavigate();
  const { isFullAdmin } = useAdminRole();
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState("");
  const debouncedSearch = useDebouncedValue(searchInput.trim(), 400);
  const [filterOpen, setFilterOpen] = useState(false);
  const [statusFilter, setStatusFilter] = useState("");
  const [showSuccess, setShowSuccess] = useState(false);
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editClientId, setEditClientId] = useState(null);
  const [toggleTarget, setToggleTarget] = useState(null);
  const [pageError, setPageError] = useState("");
  const [updateCustomer, { isLoading: toggling }] = useUpdateCustomerMutation();

  const { data, isLoading, isFetching, error, refetch } = useGetCustomersQuery({
    page,
    limit: PAGE_SIZE,
    search: debouncedSearch,
    status: statusFilter || undefined
  });

  const customers = data?.customers || [];
  const total = data?.total || 0;

  const handleToggleActive = async (client) => {
    setPageError("");
    const next = client.status === "Active" ? "Inactive" : "Active";
    try {
      await updateCustomer({ id: client._id, status: next }).unwrap();
    } catch (err) {
      setPageError(errorText(err, "The client's status could not be changed."));
    }
  };

  const handleEdit = (client) => {
    setEditClientId(client._id);
    setEditModalOpen(true);
  };

  const handleSuccess = () => {
    setShowSuccess(true);
    refetch();
  };

  const handleSearch = (value) => {
    setSearchInput(value);
    setPage(1);
  };

  const columns = [
    {
      title: "Client ID",
      key: "clientId",
      dataIndex: "clientId",
      width: "15%",
      render: (row) => (
        <span className="client-id-cell">
          {row.client_id || 'N/A'}
        </span>
      )
    },
    {
      title: "User",
      key: "user",
      dataIndex: "user",
      width: "35%",
      render: (row) => (
        <ClientUserCell client={{
          ...row,
          firstName: row.first_name,
          lastName: row.last_name,
          profileImage: row.profileImage
        }} />
      )
    },
    {
      title: "Phone Number",
      key: "phoneNumber",
      dataIndex: "phoneNumber",
      width: "20%",
      render: (row) => (
        <span className="client-phone-cell">
          {row.phone_number}
        </span>
      )
    },
    {
      title: "Status",
      key: "status",
      dataIndex: "status",
      width: "15%",
      render: (row) =>
        isFullAdmin ? (
          <ClientStatusToggle
            active={row.status === "Active"}
            disabled={toggling}
            onToggle={() => setToggleTarget(row)}
          />
        ) : (
          <ClientStatusLabel active={row.status === "Active"} />
        )
    },
    {
      title: "Action",
      key: "action",
      dataIndex: "action",
      width: "15%",
      render: (row) => (
        <ClientActions
          onEdit={() => handleEdit(row)}
          onView={() => navigate(`/clients/${row._id}`)}
        />
      )
    }
  ];

  const blocking = toggleTarget?.status === "Active";
  const targetName = toggleTarget
    ? `${toggleTarget.first_name || ""} ${toggleTarget.last_name || ""}`.trim() || "this client"
    : "";

  return (
    <div className="client-management-container">
      <div className="client-management-header-row">
        <span className="client-management-title">
          Client Management
          <span className="page-sub">Customers, their cars and their accounts.</span>
        </span>
      </div>
      {(pageError || error) && (
        <div className="client-page-error" role="alert">
          {pageError || errorText(error, "The clients could not be loaded. Try again.")}
        </div>
      )}
      <DataTable
        columns={columns}
        data={customers}
        loading={isLoading}
        fetching={isFetching && !isLoading}
        onSearch={handleSearch}
        searchValue={searchInput}
        searchPlaceholder="Phone, name, email or client ID"
        onFilter={() => setFilterOpen(!filterOpen)}
        filterButtonText={statusFilter ? `Filter: ${STATUS_OPTIONS.find((o) => o.value === statusFilter)?.label}` : "Filter"}
        filterDropdown={
          <ClientFilterDropdown
            key={statusFilter}
            open={filterOpen}
            value={statusFilter}
            onClose={() => setFilterOpen(false)}
            onApply={(value) => {
              setStatusFilter(value);
              setPage(1);
            }}
          />
        }
        pagination={{
          current: page,
          total: total,
          pageSize: PAGE_SIZE,
          onChange: (newPage) => setPage(newPage)
        }}
        title="Clients"
      />
      <EditClientModal
        open={editModalOpen}
        onClose={() => setEditModalOpen(false)}
        clientId={editClientId}
        onSuccess={handleSuccess}
      />
      <ConfirmationModal
        open={Boolean(toggleTarget)}
        onClose={() => setToggleTarget(null)}
        onConfirm={() => handleToggleActive(toggleTarget)}
        title={blocking ? "Block this client?" : "Unblock this client?"}
        message={
          blocking
            ? `${targetName} will be cut off from the app, SOS and bookings included, until unblocked.`
            : `${targetName} will be able to use the app again.`
        }
      />
      <SuccessModal
        open={showSuccess}
        onClose={() => setShowSuccess(false)}
        title="Client Updated"
        subtitle="The client was successfully updated."
      />
    </div>
  );
}

export default ClientManagement;
