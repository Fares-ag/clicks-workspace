import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useGetSupportTicketsQuery } from "../../store/supportTicketApi";
import { useDebouncedValue } from "../../hooks/useDebouncedValue";
import DataTable from "../../components/DataTable/DataTable.jsx";
import {
  TICKET_STATUSES,
  TICKET_SOURCES,
  StatusBadge,
  SourceBadge,
  ticketRef,
  submitterOf,
  errorMessage,
  formatDate
} from "./ticketUi.jsx";
import "./SupportTickets.css";

const PAGE_SIZE = 10;

function SupportTickets() {
  const navigate = useNavigate();
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState("");
  const search = useDebouncedValue(searchInput.trim(), 400);
  const [statusFilter, setStatusFilter] = useState("");
  const [sourceFilter, setSourceFilter] = useState("");

  const { data, isLoading, isFetching, error } = useGetSupportTicketsQuery({
    page,
    limit: PAGE_SIZE,
    search,
    status: statusFilter || undefined,
    source: sourceFilter || undefined
  });

  const tickets = data?.tickets || [];
  const total = data?.total || 0;

  const columns = [
    {
      title: "Ticket",
      key: "ticketId",
      dataIndex: "ticket_number",
      width: "10%",
      render: (row) => <span className="ticket-id-cell">{ticketRef(row)}</span>
    },
    {
      title: "Submitter",
      key: "submitter",
      width: "16%",
      render: (row) => {
        const who = submitterOf(row);
        return (
          <div className="ticket-submitter-cell">
            <span className="ticket-submitter-name">{who.name || "—"}</span>
            <span className="ticket-submitter-contact">{who.phone || who.email || "—"}</span>
            {!who.hasAppAccount && <span className="ticket-guest-tag">No app account</span>}
          </div>
        );
      }
    },
    {
      title: "Topic",
      key: "issue",
      dataIndex: "category_label",
      width: "13%",
      render: (row) => <span className="ticket-issue-cell">{row.category_label || row.issue}</span>
    },
    {
      title: "Message",
      key: "description",
      dataIndex: "description",
      width: "20%",
      render: (row) => (
        <span className="ticket-desc-cell" title={row.description}>
          {row.description?.length > 80 ? row.description.slice(0, 80) + "..." : row.description}
          {row.reply_count > 0 && (
            <span className="ticket-reply-count">
              {row.reply_count} {row.reply_count === 1 ? "reply" : "replies"}
            </span>
          )}
        </span>
      )
    },
    {
      title: "Source",
      key: "source",
      dataIndex: "source",
      width: "8%",
      render: (row) => <SourceBadge source={row.source} />
    },
    {
      title: "Status",
      key: "status",
      dataIndex: "status",
      width: "9%",
      render: (row) => <StatusBadge status={row.status} />
    },
    {
      title: "Assigned",
      key: "assigned",
      dataIndex: "assigned_to_name",
      width: "9%",
      render: (row) => <span className="ticket-date-cell">{row.assigned_to_name || "—"}</span>
    },
    {
      title: "Date",
      key: "date",
      dataIndex: "createdAt",
      width: "8%",
      render: (row) => <span className="ticket-date-cell">{formatDate(row.createdAt)}</span>
    },
    {
      title: "Action",
      key: "action",
      width: "7%",
      render: (row) => (
        <div className="ticket-actions">
          <button
            className="ticket-action-btn"
            aria-label={`Open ticket ${ticketRef(row)}`}
            onClick={() => navigate(`/support-tickets/${row._id}`)}
          >
            <img src="/icons/eye.svg" alt="" />
          </button>
        </div>
      )
    }
  ];

  const handleSearch = (value) => {
    setSearchInput(value);
    setPage(1);
  };

  return (
    <div className="support-tickets-container">
      <div className="support-tickets-header-row">
        <span className="support-tickets-title">Support Tickets<span className="page-sub">Questions and complaints from customers.</span></span>
        <div className="support-tickets-filters">
          <select
            className="support-tickets-select"
            aria-label="Status"
            value={statusFilter}
            onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
          >
            <option value="">All Statuses</option>
            {TICKET_STATUSES.map((s) => (
              <option key={s.value} value={s.value}>{s.label}</option>
            ))}
          </select>
          <select
            className="support-tickets-select"
            aria-label="Source"
            value={sourceFilter}
            onChange={(e) => { setSourceFilter(e.target.value); setPage(1); }}
          >
            <option value="">All Sources</option>
            {TICKET_SOURCES.map((s) => (
              <option key={s.value} value={s.value}>{s.label}</option>
            ))}
          </select>
        </div>
      </div>

      {error && (
        <div className="ticket-alert ticket-alert-error" role="alert">
          {errorMessage(error, "The tickets could not be loaded. Try again.")}
        </div>
      )}

      <DataTable
        columns={columns}
        data={tickets}
        loading={isLoading}
        fetching={isFetching && !isLoading}
        onSearch={handleSearch}
        searchValue={searchInput}
        searchPlaceholder="Ticket number, name, phone or email"
        pagination={{
          current: page,
          total,
          pageSize: PAGE_SIZE,
          onChange: (newPage) => setPage(newPage)
        }}
        title="Support Tickets"
        hideFilterIcon={true}
      />
    </div>
  );
}

export default SupportTickets;
