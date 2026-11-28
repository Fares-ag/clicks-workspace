import React, { useEffect, useState } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import { useSelector } from "react-redux";
import {
  useGetSupportTicketByIdQuery,
  useUpdateSupportTicketMutation,
  useReplyToSupportTicketMutation,
  useAddSupportTicketNoteMutation,
  useGetSupportTicketAssigneesQuery
} from "../../store/supportTicketApi";
import { canAccessPath, useAdminRole } from "../../utils/adminRoles";
import { decodeJwtPayload } from "../../utils/authRole";
import {
  TICKET_STATUSES,
  StatusBadge,
  sourceLabel,
  ticketRef,
  submitterOf,
  errorMessage,
  formatDate,
  formatDateTime
} from "./ticketUi.jsx";
import "./SupportTickets.css";

/** The signed-in admin's id: from the sign-in answer, or the token itself. */
function useMyAdminId() {
  const user = useSelector((state) => state.auth.user);
  const token = useSelector((state) => state.auth.token);
  return String(user?.id || user?._id || decodeJwtPayload(token)?.id || "");
}

function Alert({ kind, children, onClose }) {
  if (!children) return null;
  return (
    <div className={`ticket-alert ticket-alert-${kind}`} role={kind === "error" ? "alert" : "status"}>
      <span>{children}</span>
      {onClose && (
        <button type="button" className="ticket-alert-close" aria-label="Dismiss" onClick={onClose}>
          ✕
        </button>
      )}
    </div>
  );
}

function TicketDetails() {
  const { id } = useParams();
  const navigate = useNavigate();
  const myId = useMyAdminId();
  const { role } = useAdminRole();
  const { data, isLoading, error, refetch } = useGetSupportTicketByIdQuery(id);
  const { data: assigneeData } = useGetSupportTicketAssigneesQuery();
  const [updateTicket, { isLoading: updating }] = useUpdateSupportTicketMutation();
  const [sendReply, { isLoading: replying }] = useReplyToSupportTicketMutation();
  const [addNote, { isLoading: noting }] = useAddSupportTicketNoteMutation();

  const ticket = data?.ticket;
  const [newStatus, setNewStatus] = useState("");
  const [assignee, setAssignee] = useState("");
  const [reply, setReply] = useState("");
  const [note, setNote] = useState("");
  // { kind: "error" | "warning" | "success", text }
  const [notice, setNotice] = useState(null);

  // Follow the ticket when it changes on the server (another dispatcher, a reply).
  const serverStatus = ticket?.status || "pending";
  const serverAssignee = ticket?.assigned_to ? String(ticket.assigned_to) : "";
  useEffect(() => {
    setNewStatus(serverStatus);
    setAssignee(serverAssignee);
  }, [serverStatus, serverAssignee]);

  if (isLoading) {
    return <div className="ticket-details-loading">Loading ticket details...</div>;
  }

  if (error || !ticket) {
    return (
      <div className="ticket-details-error">
        {error?.status === 404
          ? "This ticket does not exist, or belongs to another country."
          : errorMessage(error, "The ticket could not be loaded.")}
        {error?.status !== 404 && (
          <div>
            <button type="button" className="ticket-admin-notes-save ticket-retry-btn" onClick={refetch}>
              Try again
            </button>
          </div>
        )}
      </div>
    );
  }

  const who = submitterOf(ticket);
  const canOpenClient = who.customerId && canAccessPath(role, "/clients");
  const assignees = assigneeData?.assignees || [];
  const assignedToMe = myId && String(ticket.assigned_to || "") === myId;
  const replies = [...(ticket.replies || [])].sort(
    (a, b) => new Date(a.created_at) - new Date(b.created_at)
  );
  const notes = [...(ticket.internal_notes || [])].sort(
    (a, b) => new Date(a.created_at) - new Date(b.created_at)
  );

  const run = async (action, fallback, success) => {
    setNotice(null);
    try {
      const res = await action();
      if (res?.warning) setNotice({ kind: "warning", text: res.warning });
      else if (success) setNotice({ kind: "success", text: success });
      return true;
    } catch (err) {
      setNotice({ kind: "error", text: errorMessage(err, fallback) });
      return false;
    }
  };

  const handleUpdateStatus = () => {
    if (newStatus === ticket.status) return;
    run(
      () => updateTicket({ id, status: newStatus }).unwrap(),
      "The status could not be changed.",
      "Status changed."
    );
  };

  const handleAssign = (to) => {
    if (String(ticket.assigned_to || "") === String(to || "")) return;
    run(
      () => updateTicket({ id, assigned_to: to || null }).unwrap(),
      "The ticket could not be assigned.",
      to ? "Ticket assigned." : "Ticket unassigned."
    );
  };

  const handleReply = async (status) => {
    const message = reply.trim();
    if (!message) {
      setNotice({ kind: "error", text: "Write the reply first." });
      return;
    }
    const ok = await run(
      () => sendReply({ id, message, ...(status ? { status } : {}) }).unwrap(),
      "The reply could not be sent.",
      who.hasAppAccount ? "Reply sent to the customer's app." : "Reply sent by email."
    );
    if (ok) setReply("");
  };

  const handleNote = async () => {
    const message = note.trim();
    if (!message) return;
    const ok = await run(
      () => addNote({ id, message }).unwrap(),
      "The note could not be saved.",
      "Note saved."
    );
    if (ok) setNote("");
  };

  return (
    <div className="ticket-details-container">
      <div className="ticket-details-back-row">
        <button className="ticket-details-back-btn" onClick={() => navigate("/support-tickets")}>
          <img src="/icons/long-arrow-left.svg" alt="" />
          <span>Back to Support Tickets</span>
        </button>
      </div>

      <div className="ticket-details-header">
        <div className="ticket-details-title-section">
          <h1 className="ticket-details-title">Ticket {ticketRef(ticket)}</h1>
          <div className="ticket-details-meta">
            <StatusBadge status={ticket.status} />
            <span>Submitted {formatDateTime(ticket.createdAt)}</span>
            <span>{sourceLabel(ticket.source)}</span>
          </div>
        </div>
      </div>

      <Alert kind={notice?.kind} onClose={() => setNotice(null)}>
        {notice?.text}
      </Alert>

      <div className="ticket-details-grid">
        <div className="ticket-details-main">
          <div className="ticket-details-section-title">Topic</div>
          <div className="ticket-details-issue">{ticket.category_label || ticket.issue}</div>

          <div className="ticket-details-section-title">Conversation</div>
          <div className="ticket-thread">
            <div className="ticket-message ticket-message-customer">
              <div className="ticket-message-meta">
                <strong>{who.name || "Customer"}</strong>
                <span>{formatDateTime(ticket.createdAt)}</span>
              </div>
              <div className="ticket-message-body">{ticket.description}</div>
            </div>
            {replies.map((r) => (
              <div
                key={r._id || `${r.created_at}-${r.message}`}
                className={`ticket-message ${r.author_type === "admin" ? "ticket-message-staff" : "ticket-message-customer"}`}
              >
                <div className="ticket-message-meta">
                  <strong>
                    {r.author_type === "admin" ? `${r.author_name || "Support"} (staff)` : r.author_name || who.name || "Customer"}
                  </strong>
                  <span>{formatDateTime(r.created_at)}</span>
                </div>
                <div className="ticket-message-body">{r.message}</div>
              </div>
            ))}
          </div>

          <div className="ticket-reply-box">
            <label className="ticket-details-section-title" htmlFor="ticket-reply">
              Reply to the customer
            </label>
            {!who.hasAppAccount && (
              <p className="ticket-reply-hint">
                This person wrote from the website and has no app account.
                {who.email
                  ? ` The reply goes by email to ${who.email}. If email cannot be sent you will be told to call them.`
                  : " They have no email either, so call them."}
              </p>
            )}
            <textarea
              id="ticket-reply"
              className="ticket-admin-notes-textarea"
              placeholder="Write the reply the customer will see..."
              value={reply}
              maxLength={4000}
              onChange={(e) => setReply(e.target.value)}
            />
            <div className="ticket-admin-notes-actions">
              <button
                type="button"
                className="ticket-secondary-btn"
                onClick={() => handleReply("resolved")}
                disabled={replying || !reply.trim()}
              >
                Send and mark resolved
              </button>
              <button
                type="button"
                className="ticket-admin-notes-save"
                onClick={() => handleReply()}
                disabled={replying || !reply.trim()}
              >
                {replying ? "Sending..." : "Send reply"}
              </button>
            </div>
          </div>

          <hr className="ticket-details-divider" />

          <div className="ticket-details-section-title">Internal notes</div>
          <p className="ticket-reply-hint">Only staff see these. They are never sent to the customer.</p>
          {notes.length > 0 && (
            <div className="ticket-thread">
              {notes.map((n) => (
                <div key={n._id || `${n.created_at}-${n.message}`} className="ticket-message ticket-message-note">
                  <div className="ticket-message-meta">
                    <strong>{n.author_name || "Staff"}</strong>
                    <span>{formatDateTime(n.created_at)}</span>
                  </div>
                  <div className="ticket-message-body">{n.message}</div>
                </div>
              ))}
            </div>
          )}
          <div className="ticket-admin-notes-form">
            <textarea
              className="ticket-admin-notes-textarea"
              placeholder="Add an internal note about this ticket..."
              aria-label="Internal note"
              value={note}
              maxLength={4000}
              onChange={(e) => setNote(e.target.value)}
            />
            <div className="ticket-admin-notes-actions">
              <button
                type="button"
                className="ticket-admin-notes-save"
                onClick={handleNote}
                disabled={noting || !note.trim()}
              >
                {noting ? "Saving..." : "Add note"}
              </button>
            </div>
          </div>
        </div>

        <div className="ticket-details-sidebar">
          <div className="ticket-details-card">
            <h3>Submitter</h3>
            <div className="ticket-info-row">
              <span className="ticket-info-label">Name</span>
              <span className="ticket-info-value">{who.name || "—"}</span>
            </div>
            <div className="ticket-info-row">
              <span className="ticket-info-label">Phone</span>
              <span className="ticket-info-value">
                {who.phone ? <a href={`tel:${who.phone.replace(/[^\d+]/g, "")}`}>{who.phone}</a> : "—"}
              </span>
            </div>
            <div className="ticket-info-row">
              <span className="ticket-info-label">Email</span>
              <span className="ticket-info-value">{who.email || "—"}</span>
            </div>
            <div className="ticket-info-row">
              <span className="ticket-info-label">App account</span>
              <span className="ticket-info-value">
                {who.hasAppAccount ? (
                  canOpenClient ? (
                    <Link to={`/clients/${who.customerId}`}>{who.clientId || "Open client"}</Link>
                  ) : (
                    who.clientId || "Yes"
                  )
                ) : (
                  "No (website visitor)"
                )}
              </span>
            </div>
            <div className="ticket-info-row">
              <span className="ticket-info-label">Source</span>
              <span className="ticket-info-value">{sourceLabel(ticket.source)}</span>
            </div>
          </div>

          <div className="ticket-details-card">
            <h3>Status</h3>
            <select
              className="ticket-status-select"
              aria-label="Status"
              value={newStatus}
              onChange={(e) => setNewStatus(e.target.value)}
            >
              {TICKET_STATUSES.map((s) => (
                <option key={s.value} value={s.value}>{s.label}</option>
              ))}
            </select>
            <button
              className="ticket-status-update-btn"
              onClick={handleUpdateStatus}
              disabled={updating || newStatus === ticket.status}
            >
              {updating ? "Saving..." : "Update Status"}
            </button>
          </div>

          <div className="ticket-details-card">
            <h3>Assigned to</h3>
            <div className="ticket-info-row">
              <span className="ticket-info-label">Now</span>
              <span className="ticket-info-value">
                {ticket.assigned_to ? ticket.assigned_to_name || "Someone" : "Nobody"}
                {assignedToMe ? " (you)" : ""}
              </span>
            </div>
            {!assignedToMe && myId && (
              <button
                type="button"
                className="ticket-status-update-btn"
                onClick={() => handleAssign(myId)}
                disabled={updating}
              >
                Assign to me
              </button>
            )}
            {assignees.length > 0 && (
              <>
                <select
                  className="ticket-status-select ticket-assign-select"
                  aria-label="Assign to"
                  value={assignee}
                  onChange={(e) => setAssignee(e.target.value)}
                >
                  <option value="">Nobody</option>
                  {assignees.map((a) => (
                    <option key={a.id} value={String(a.id)}>
                      {a.name || "Unnamed"} ({a.role})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="ticket-status-update-btn"
                  onClick={() => handleAssign(assignee)}
                  disabled={updating || assignee === String(ticket.assigned_to || "")}
                >
                  {assignee ? "Assign" : "Unassign"}
                </button>
              </>
            )}
          </div>

          <div className="ticket-details-card">
            <h3>Ticket Information</h3>
            <div className="ticket-info-row">
              <span className="ticket-info-label">Ticket</span>
              <span className="ticket-info-value">{ticketRef(ticket)}</span>
            </div>
            <div className="ticket-info-row">
              <span className="ticket-info-label">Created</span>
              <span className="ticket-info-value">{formatDate(ticket.createdAt)}</span>
            </div>
            <div className="ticket-info-row">
              <span className="ticket-info-label">Updated</span>
              <span className="ticket-info-value">{formatDate(ticket.updatedAt)}</span>
            </div>
            <div className="ticket-info-row">
              <span className="ticket-info-label">Last reply</span>
              <span className="ticket-info-value">{formatDateTime(ticket.last_reply_at)}</span>
            </div>
            {ticket.resolved_at && (
              <div className="ticket-info-row">
                <span className="ticket-info-label">Resolved</span>
                <span className="ticket-info-value">{formatDateTime(ticket.resolved_at)}</span>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default TicketDetails;
