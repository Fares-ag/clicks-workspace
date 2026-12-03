import React, { useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { 
  useGetTechnicianByIdQuery,
  useGetTechnicianFilesQuery,
  useGetTechnicianStatsQuery,
  useGetRecentJobsQuery,
  useGetSettlementsQuery
} from "../../store/technicianApi";
import EditDocumentModal from "../../components/EditDocumentModal.jsx";
import SettleBalanceModal from "../../components/SettleBalanceModal.jsx";
import ApproveApplicationModal from "../../components/ApproveApplicationModal.jsx";
import { useAdminRole } from "../../utils/adminRoles";
import { getJobDisplayId } from "../../utils/jobLabel.js";
import { formatJobLocationDisplay } from "../../utils/formatJobLocationDisplay.js";
import { getJobStatusLabel } from "../../utils/jobStatusLabels";
import "./TechnicianDetails.css";
import { curShort } from "../../utils/market";
import TechnicianAvatar from "../../components/TechnicianAvatar.jsx";

function StatusPill({ status }) {
  const tone =
    status === "Online" ? "status-completed" : status === "On Job" ? "status-enroute" : "status-ongoing";
  return (
    <span className={`status-pill ${tone}`}>
      {status}
    </span>
  );
}

function ApplicationPill({ status }) {
  const tone =
    status === "Approved" ? "status-approved" : status === "Pending" ? "status-pending" : "status-rejected";
  return (
    <span className={`status-pill ${tone}`} style={{ marginTop: 12 }}>
      {status}
    </span>
  );
}

// Cash balance half-circle progress bar matching Figma design
function CashBalanceHalfCircle({ value, max = 10000 }) {
  const percent = Math.min(100, (value / max) * 100);
  const radius = 129;
  const circumference = Math.PI * radius; // Half circle
  const offset = circumference - (percent / 100) * circumference;

  return (
    <div className="tech-details-cash-progress-wrapper">
      <svg width="278" height="139" viewBox="0 0 278 139" fill="none">
        {/* Background gray arc */}
        <path
          d="M 10 139 A 129 129 0 0 1 268 139"
          stroke="#E4E7EC"
          strokeWidth="20"
          fill="none"
          strokeLinecap="round"
        />
        {/* Progress red arc */}
        <path
          d="M 10 139 A 129 129 0 0 1 268 139"
          stroke="#EA4949"
          strokeWidth="20"
          fill="none"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          style={{ transition: 'stroke-dashoffset 0.5s ease' }}
        />
      </svg>
      <div className="tech-details-cash-progress-text">
        <div className="tech-details-cash-balance-label">Current Balance</div>
        <div className="tech-details-cash-balance-amount">
          {curShort()} {value ? value.toLocaleString() : "0"}
        </div>
      </div>
    </div>
  );
}

// The job's real status: cancelled and on-hold jobs used to show as "Ongoing".
function JobStatusPill({ job }) {
  const key = job.job_status;
  const label = job.status || getJobStatusLabel(key);
  let tone;
  if (!key) {
    // An older server sends only "Ongoing" / "Pending" / "Completed".
    tone = label === "Ongoing" ? "ongoing" : label === "Pending" ? "pending" : "completed";
  } else if (key === "completed") tone = "completed";
  else if (key === "cancelled") tone = "cancelled";
  else if (key === "pending" || key === "on_hold") tone = "pending";
  else tone = "ongoing";
  return (
    <span className={`tech-details-job-status-pill tech-details-job-status-${tone}`}>{label}</span>
  );
}

/** "Document uploaded" with a View link for admins; "On file" for everyone else. */
function DocumentField({ label, url, onFile, canView }) {
  // The scan itself arrives a moment after the page; until then "on file"
  // already says there is one, and View shows when it is here.
  const present = !!url || !!onFile;
  return (
    <div style={{ flex: 1 }}>
      <div className="tech-details-docs-label">{label}</div>
      <div className="tech-details-docs-input-wrapper">
        <input
          className="tech-details-docs-input"
          disabled
          value={present ? (canView ? "Document uploaded" : "On file") : "No document"}
        />
        {canView && url && (
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="tech-details-docs-view-link"
          >
            View
          </a>
        )}
      </div>
    </div>
  );
}

function ValidUntil({ value }) {
  if (!value) return "N/A";
  const exp = new Date(value);
  const today = new Date();
  // normalize times for comparison
  today.setHours(0, 0, 0, 0);
  exp.setHours(0, 0, 0, 0);
  const isValid = exp >= today;
  return (
    <span className={`tech-details-valid-date ${isValid ? "valid" : "expired"}`}>
      {exp.toLocaleDateString()}
    </span>
  );
}

function ProfitPill({ profit }) {
  // The server sends amounts with the currency in front ("QR 200",
  // "EGP 200"): take the number out of it, whatever the currency.
  const numericProfit = typeof profit === 'string' 
    ? parseFloat(profit.replace(/^[A-Za-z.]+\s*/, '').replace(/,/g, ''))
    : profit;
  
  let className = "tech-details-profit-pill ";
  if (numericProfit < 0) className += "tech-details-profit-loss";
  else className += "tech-details-profit-profit";
  
  return <span className={className}>{profit}</span>;
}

export default function TechnicianDetails() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { isFullAdmin } = useAdminRole();
  const [editDocModalOpen, setEditDocModalOpen] = useState(false);
  const [documentType, setDocumentType] = useState(null);
  const [settleModalOpen, setSettleModalOpen] = useState(false);
  const [approveModalOpen, setApproveModalOpen] = useState(false);

  const { data, isLoading, error, refetch } = useGetTechnicianByIdQuery(id);
  // Pictures and scans come apart from the record, so the page does not wait for them.
  const { data: files } = useGetTechnicianFilesQuery(id);
  const { data: statsData, refetch: refetchStats } = useGetTechnicianStatsQuery(id);
  const { data: jobsData, refetch: refetchJobs } = useGetRecentJobsQuery({ id, limit: 10 });
  const { data: settlementsData, refetch: refetchSettlements } = useGetSettlementsQuery(
    { id, limit: 10 },
    { skip: !isFullAdmin }
  );

  if (isLoading) {
    return (
      <div className="tech-details-wrapper">
        <div className="tech-details-loading">Loading technician details...</div>
      </div>
    );
  }
  if (error || !data?.technician) {
    return (
      <div className="tech-details-wrapper">
        <div className="tech-details-error">Error loading technician details.</div>
      </div>
    );
  }
  const technician = { ...data.technician, ...(files || {}) };
  const stats = statsData?.stats || {};
  const recentJobs = jobsData?.jobs || [];
  const settlements = settlementsData?.settlements || [];

  // Job counts for everyone; money (price, cost, profit) for admins only.
  const jobCards = [
    {
      icon: "/icons/job.svg",
      title: "Total Completed Jobs",
      number: stats.totalCompletedJobs || 0
    },
    {
      icon: "/icons/car.png",
      title: "Ongoing Jobs",
      number: stats.ongoingJobs || 0
    },
    {
      icon: "/icons/vehicle.svg",
      title: "Assigned Vehicles",
      number: stats.assignedVehicles || 0
    }
  ];
  // A job's cost is known once finance has audited it, so cost and profit are
  // the audited jobs' figures, and the cards say how many those are.
  const auditedNote =
    stats.financeAuditedJobs !== undefined
      ? `${stats.financeAuditedJobs} of ${stats.totalCompletedJobs || 0} completed jobs audited by finance`
      : null;
  const moneyCards = [
    {
      icon: "/icons/performance.svg",
      title: "Total Cost (audited jobs)",
      number: stats.totalCost || `${curShort()} 0`,
      note: auditedNote
    },
    {
      icon: "/icons/insurance.svg",
      title: "Total Price (completed jobs)",
      number: stats.totalPrice || `${curShort()} 0`
    },
    {
      icon: "/icons/performance.svg",
      title: "Total Profit (audited jobs)",
      number: stats.totalProfit || `${curShort()} 0`,
      note: auditedNote
    }
  ];
  const onFile = technician.documentsOnFile || {};

  const handleUpdateDocument = (type) => {
    setDocumentType(type);
    setEditDocModalOpen(true);
  };

  const handleDocumentSuccess = () => {
    refetch();
    setEditDocModalOpen(false);
  };

  const handleSettleSuccess = () => {
    refetchStats();
    refetchSettlements();
    setSettleModalOpen(false);
  };

  const handleApproveSuccess = () => {
    refetch();
    setApproveModalOpen(false);
  };

  return (
    <div className="tech-details-wrapper">
      {/* Page Header */}
      <div className="tech-details-header-row">
        <button 
          className="tech-details-back-btn"
          onClick={() => navigate('/technicians')}
        >
          <img src="/icons/long-arrow-left.svg" alt="Back" />
        </button>
        <h1 className="tech-details-page-title">Technician Management</h1>
      </div>

      <div className="tech-details-container">
        {/* Header with Title and Status */}
        <div className="tech-details-header">
          <h2 className="tech-details-title">Technician Details</h2>
          <div className="tech-details-header-actions">
            {/* The activity log is an admin page: a dispatcher was bounced to the Dashboard. */}
            {isFullAdmin && (
              <button
                type="button"
                className="tech-details-logs-btn"
                onClick={() => navigate(`/technician-logs?technician=${id}`)}
              >
                View activity log
              </button>
            )}
            <StatusPill status={technician.currentStatus} />
          </div>
        </div>

        {/* Section 1 */}
        <div className="tech-details-section">
        {/* Left: Image + Name + Email/Phone */}
        <div className="tech-details-profile">
          <TechnicianAvatar technician={technician} className="tech-details-profile-img" />
          <div className="tech-details-profile-info">
            <div className="tech-details-profile-name">{technician.firstName + " " + technician.lastName}</div>
            <div className="tech-details-profile-contact">
              <span className="tech-details-profile-email">{technician.email}</span>
              <div className="tech-details-profile-divider"></div>
              <span className="tech-details-profile-phone">{technician.phone}</span>
            </div>
            {technician.expertise && technician.expertise.length > 0 && (
              <div className="tech-details-profile-expertise">
                {technician.expertise.map((exp, index) => (
                  <React.Fragment key={exp}>
                    <span className="tech-details-profile-expertise-item">{exp}</span>
                    {index < technician.expertise.length - 1 && (
                      <div className="tech-details-profile-divider"></div>
                    )}
                  </React.Fragment>
                ))}
              </div>
            )}
          </div>
        </div>
        {/* Right: Application Status */}
        <div className="tech-details-app-status">
          <div className="tech-details-app-status-label">Application Status</div>
          <div>
            <ApplicationPill status={technician.applicationStatus} />
          </div>
        </div>
        </div>

        {technician.homeHeroUrl ? (
          <div className="tech-details-section tech-details-home-hero-section">
            <div className="tech-details-home-hero-label">Home hero (technician app)</div>
            <img
              src={technician.homeHeroUrl}
              alt="Home hero"
              className="tech-details-home-hero-img"
            />
          </div>
        ) : null}

      {/* Section 2: Documents + Cash Balance in one container */}
      <div className="tech-details-docs-cash-section">
        {/* Documents (left). The scans and the buttons that change them are
            for admins; everyone else sees what is on file and until when. */}
        <div className="tech-details-docs">
          <div className="tech-details-docs-title">Documents</div>
          {/* Work Permit */}
          <div className="tech-details-docs-row">
            <DocumentField
              label="Work Permit Front"
              url={technician.workPermitFront}
              onFile={onFile.workPermitFront}
              canView={isFullAdmin}
            />
            <DocumentField
              label="Work Permit Back"
              url={technician.workPermitBack}
              onFile={onFile.workPermitBack}
              canView={isFullAdmin}
            />
          </div>
          <div className="tech-details-docs-valid-row">
            <div className="tech-details-docs-valid-label">
              Valid Until: <ValidUntil value={technician.workPermitExpiration} />
            </div>
            {isFullAdmin && (
              <button
                onClick={() => handleUpdateDocument('workPermit')}
                className="tech-details-docs-update-link"
                style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}
              >
                Update Document
              </button>
            )}
          </div>
          {/* Drivers License */}
          <div className="tech-details-docs-row">
            <DocumentField
              label="Drivers License Front"
              url={technician.drivingLicenseFront}
              onFile={onFile.drivingLicenseFront}
              canView={isFullAdmin}
            />
            <DocumentField
              label="Drivers License Back"
              url={technician.drivingLicenseBack}
              onFile={onFile.drivingLicenseBack}
              canView={isFullAdmin}
            />
          </div>
          <div className="tech-details-docs-valid-row">
            <div className="tech-details-docs-valid-label">
              Valid Until: <ValidUntil value={technician.drivingLicenseExpiration} />
            </div>
            {isFullAdmin && (
              <button
                onClick={() => handleUpdateDocument('drivingLicense')}
                className="tech-details-docs-update-link"
                style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}
              >
                Update Document
              </button>
            )}
          </div>
          {/* Approving or rejecting an application is an admin's decision. */}
          {isFullAdmin && (
            <button
              className="tech-details-docs-approve-btn"
              onClick={() => setApproveModalOpen(true)}
              type="button"
            >
              Approve Application
            </button>
          )}
        </div>
        {/* Cash Balance (right): money, so admins only. */}
        {isFullAdmin && (
          <div className="tech-details-cash-outer">
            <div className="tech-details-cash">
              <div className="tech-details-cash-title">Cash Balance</div>
              <CashBalanceHalfCircle value={stats.cashBalance || 0} max={10000} />
              <div className="tech-details-cash-divider" />
              <button
                className="tech-details-cash-settle-btn"
                onClick={() => setSettleModalOpen(true)}
              >
                Settle Cash Balance
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Section 3: Total Number of Jobs */}
      <div className="tech-details-section-main">
        <div className="tech-details-section-title">Total Number of Jobs</div>
        <div className="tech-details-job-cards-row">
          {jobCards.slice(0, 3).map((card, idx) => (
            <div className="tech-details-job-card" key={idx}>
              <div className="tech-details-job-card-header">
                <img src={card.icon} alt="icon" className="tech-details-job-card-icon" />
                <span className="tech-details-job-card-title">{card.title}</span>
              </div>
              <div className="tech-details-job-card-number">{card.number}</div>
            </div>
          ))}
        </div>
        {isFullAdmin && (
          <div className="tech-details-job-cards-row">
            {moneyCards.map((card, idx) => (
              <div className="tech-details-job-card" key={idx}>
                <div className="tech-details-job-card-header">
                  <img src={card.icon} alt="icon" className="tech-details-job-card-icon" />
                  <span className="tech-details-job-card-title">{card.title}</span>
                </div>
                <div className="tech-details-job-card-number">{card.number}</div>
                {card.note && <div className="tech-details-job-card-note">{card.note}</div>}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Section 4: Recent Jobs */}
      <div className="tech-details-section-main">
        <div className="tech-details-section-title">Recent Jobs</div>
        <table className="tech-details-table">
          <thead>
            <tr>
              <th>Job ID</th>
              <th>Date & Time</th>
              <th>Job Status</th>
              <th>Job Location</th>
              <th>Price</th>
              {isFullAdmin && <th>Cost</th>}
              {isFullAdmin && <th>Profit</th>}
            </tr>
          </thead>
          <tbody>
            {recentJobs.length > 0 ? (
              recentJobs.map((job, idx) => (
                <tr key={idx}>
                  <td>{getJobDisplayId(job)}</td>
                  <td>{new Date(job.date).toLocaleString()}</td>
                  <td><JobStatusPill job={job} /></td>
                  <td>{formatJobLocationDisplay(job)}</td>
                  <td>{job.price}</td>
                  {isFullAdmin && (
                    <td>{job.cost ?? <span title="Cost is known once finance has audited the job">Not audited</span>}</td>
                  )}
                  {isFullAdmin && (
                    <td>
                      {job.profit != null ? (
                        <ProfitPill profit={job.profit} />
                      ) : (
                        <span title="Profit is known once finance has audited the job">Not audited</span>
                      )}
                    </td>
                  )}
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={isFullAdmin ? 7 : 5} style={{ textAlign: 'center', padding: '20px' }}>
                  No recent jobs found
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {isFullAdmin && (
      <div className="tech-details-section-main">
        <div className="tech-details-section-title">Balance Settlement</div>
        <table className="tech-details-settlement-table" style={{ width: "100%" }}>
          <thead>
            <tr>
              <th>Date & Time</th>
              <th>Settled Amount</th>
              <th>Receipt</th>
            </tr>
          </thead>
          <tbody>
            {settlements.length > 0 ? (
              settlements.map((row, idx) => (
                <tr key={idx}>
                  <td>{new Date(row.date).toLocaleString()}</td>
                  <td>{row.amount}</td>
                  <td>
                    {row.receiptUrl ? (
                      <a 
                        href={row.receiptUrl} 
                        target="_blank" 
                        rel="noopener noreferrer"
                        style={{ color: 'var(--color-primary)', textDecoration: 'underline' }}
                      >
                        View Receipt
                      </a>
                    ) : (
                      <span style={{ color: '#9CA3AF' }}>No receipt</span>
                    )}
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan="3" style={{ textAlign: 'center', padding: '20px' }}>
                  No settlements found
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      )}
      </div>

      {/* Modals */}
      {isFullAdmin && (
      <EditDocumentModal
        open={editDocModalOpen}
        onClose={() => setEditDocModalOpen(false)}
        technicianId={id}
        documentType={documentType}
        onSuccess={handleDocumentSuccess}
      />
      )}

      {isFullAdmin && (
      <SettleBalanceModal
        open={settleModalOpen}
        onClose={() => setSettleModalOpen(false)}
        technicianId={id}
        currentBalance={stats.cashBalance || 0}
        onSuccess={handleSettleSuccess}
      />
      )}

      {isFullAdmin && (
      <ApproveApplicationModal
        open={approveModalOpen}
        onClose={() => setApproveModalOpen(false)}
        technician={technician}
        onSuccess={handleApproveSuccess}
      />
      )}
    </div>
  );
}
