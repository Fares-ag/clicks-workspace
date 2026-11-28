import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import DataTable from "../../components/DataTable/DataTable.jsx";
import {
  useGetOnboardingListQuery,
  useGetOnboardingSummaryQuery,
} from "../../store/onboardingApi";
import { InspectionBadge, StatusBadge, formatDate, isDue } from "./onboardingShared.jsx";
import { usePageVisible } from "../../hooks/usePageVisible";
import "../JobManagement/Jobs.css";
import "../SOSInbox/SOSInbox.css";
import "./Onboarding.css";

const PAGE_SIZE = 15;

// Each card is also a filter for the list underneath.
const CARDS = [
  { key: "all", label: "All customers", hint: "Everyone added so far" },
  { key: "due", label: "Follow-ups due", hint: "To call today or overdue", variant: "warn" },
  { key: "account_created", label: "Account created", hint: "Invite not sent yet" },
  { key: "invited", label: "Invited", hint: "Waiting for them to sign in", variant: "info" },
  { key: "signed_in", label: "Signed in", hint: "Using the app", variant: "revenue" },
  { key: "unreachable", label: "Unreachable", hint: "No answer so far" },
  { key: "not_interested", label: "Not interested", hint: "Declined for now" },
];

// Free inspections, by where they stand. The first is the one to act on.
const INSPECTION_CARDS = [
  {
    key: "time_requested",
    label: "Asked for another time",
    hint: "Offer them a new time",
    variant: "warn",
  },
  { key: "proposed", label: "Waiting for customer", hint: "Offered, not confirmed yet", variant: "info" },
  { key: "confirmed", label: "Confirmed", hint: "Booked and with dispatch", variant: "revenue" },
  { key: "completed", label: "Done", hint: "Free inspection used" },
];
const INSPECTION_TAB = "inspection:";

function summaryLine(summary) {
  if (!summary) return "";
  // A specialist's own figures; the cards below count the whole list.
  const who = summary.scope === "team" ? "Added by the team" : "Added by you";
  const parts = [`${who}: ${summary.added} (${summary.added_week} in the last 7 days)`];
  if (summary.added > 0) {
    parts.push(`signed in to the app: ${summary.signed_in} (${summary.signed_in_rate}%)`);
  }
  return `${parts.join(" · ")}. Choose a card to list those customers.`;
}

function Onboarding() {
  const navigate = useNavigate();
  const [tab, setTab] = useState("all");
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [mine, setMine] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const inspectionTab = tab.startsWith(INSPECTION_TAB) ? tab.slice(INSPECTION_TAB.length) : "";
  const pageVisible = usePageVisible();
  const { data, isLoading, isFetching, isError } = useGetOnboardingListQuery(
    {
      page,
      limit: PAGE_SIZE,
      search,
      mine,
      due: tab === "due",
      inspection: inspectionTab || undefined,
      status: tab !== "all" && tab !== "due" && !inspectionTab ? tab : undefined,
    },
    // Customers answer from the app; keep the list current while it is open.
    { pollingInterval: pageVisible ? 60000 : 0 }
  );
  const { data: summary } = useGetOnboardingSummaryQuery();

  const items = data?.items || [];
  const counts = data?.counts || {};
  const inspectionCounts = data?.inspection_counts || {};
  const chooseTab = (key) => {
    setTab((current) => (current === key ? "all" : key));
    setPage(1);
  };

  const columns = [
    {
      title: "Customer",
      key: "customer",
      width: "17%",
      render: (row) => (
        <div className="sos-customer-cell">
          <span className="sos-customer-name">{row.name || "—"}</span>
          <span className="sos-customer-phone">{row.phone_number}</span>
        </div>
      ),
    },
    {
      title: "Cars",
      key: "cars",
      width: "5%",
      render: (row) => <span className="onb-cell-muted">{row.vehicles_count || "—"}</span>,
    },
    {
      title: "Status",
      key: "status",
      width: "12%",
      render: (row) => <StatusBadge status={row.status} />,
    },
    {
      title: "Free inspection",
      key: "inspection",
      width: "15%",
      render: (row) =>
        !row.inspection_status || row.inspection_status === "none" ? (
          <span className="onb-cell-muted">Not offered</span>
        ) : (
          <InspectionBadge status={row.inspection_status} />
        ),
    },
    {
      title: "Follow-up",
      key: "followUp",
      width: "11%",
      render: (row) => {
        if (!row.follow_up_at) return <span className="onb-cell-muted">—</span>;
        const due = row.status !== "not_interested" && isDue(row.follow_up_at);
        return (
          <span className={due ? "onb-due" : undefined}>
            {formatDate(row.follow_up_at)}
            {due ? " · due" : ""}
          </span>
        );
      },
    },
    {
      title: "Last note",
      key: "lastNote",
      width: "13%",
      render: (row) => (
        <span className="onb-note-cell" title={row.last_note?.text || ""}>
          {row.last_note?.text || "—"}
        </span>
      ),
    },
    {
      title: "Added",
      key: "added",
      width: "10%",
      render: (row) => (
        <div className="sos-customer-cell">
          <span>{formatDate(row.created_at)}</span>
          <span className="sos-customer-phone">{row.created_by?.name || "—"}</span>
        </div>
      ),
    },
    {
      title: "Followed by",
      key: "owner",
      width: "9%",
      render: (row) => <span>{row.assigned_to?.name || "—"}</span>,
    },
    {
      title: "Action",
      key: "action",
      width: "8%",
      render: (row) => (
        <button className="sos-action-btn onb-open-btn" onClick={() => navigate(`/onboarding/${row.id}`)}>
          Open
        </button>
      ),
    },
  ];

  return (
    <div className="sos-inbox-container">
      <div className="sos-inbox-header-row">
        <div>
          <span className="sos-inbox-title">Customer Onboarding</span>
          <p className="sos-inbox-subtitle">
            Create the app account for an existing customer, follow up until they have signed in, and
            book their free inspection.
          </p>
        </div>
        <div className="sos-inbox-filters">
          <button className="jobs-add-btn" type="button" onClick={() => navigate("/onboarding/new")}>
            + Add customer
          </button>
        </div>
      </div>

      <section className="jobs-stats-panel" aria-label="Onboarding figures">
        <div className="jobs-stats-panel-header">
          <div>
            <h2 className="jobs-stats-panel-title">Where customers stand</h2>
            <p className="jobs-stats-panel-subtitle">
              {summaryLine(summary) || "Choose a card to list those customers."}
            </p>
          </div>
          <div className="jobs-stats-panel-actions">
            <label className="onb-toggle">
              <input
                type="checkbox"
                checked={mine}
                onChange={(event) => {
                  setMine(event.target.checked);
                  setPage(1);
                }}
              />
              Only customers I follow
            </label>
          </div>
        </div>
        <div className="jobs-stats-grid" role="group" aria-label="Customers by status">
          {CARDS.map((card) => {
            const value = counts[card.key] ?? 0;
            const active = tab === card.key;
            const variant = value > 0 && card.variant ? ` jobs-stat-chip--${card.variant}` : "";
            return (
              <button
                key={card.key}
                type="button"
                className={`jobs-stat-chip${variant}${active ? " jobs-stat-chip--active" : ""}`}
                onClick={() => chooseTab(card.key)}
                aria-pressed={active}
                title={card.hint}
              >
                <span className="jobs-stat-chip-label">{card.label}</span>
                <span className="jobs-stat-chip-value">{data ? value.toLocaleString() : "–"}</span>
                <span className="jobs-stat-chip-hint">{card.hint}</span>
              </button>
            );
          })}
        </div>
        <h3 className="onb-subhead">Free inspections</h3>
        <div className="jobs-stats-grid" role="group" aria-label="Customers by free inspection">
          {INSPECTION_CARDS.map((card) => {
            const value = inspectionCounts[card.key] ?? 0;
            const key = `${INSPECTION_TAB}${card.key}`;
            const active = tab === key;
            const variant = value > 0 && card.variant ? ` jobs-stat-chip--${card.variant}` : "";
            return (
              <button
                key={key}
                type="button"
                className={`jobs-stat-chip${variant}${active ? " jobs-stat-chip--active" : ""}`}
                onClick={() => chooseTab(key)}
                aria-pressed={active}
                title={card.hint}
              >
                <span className="jobs-stat-chip-label">{card.label}</span>
                <span className="jobs-stat-chip-value">{data ? value.toLocaleString() : "–"}</span>
                <span className="jobs-stat-chip-hint">{card.hint}</span>
              </button>
            );
          })}
        </div>
      </section>

      {isError ? (
        <div className="onb-alert onb-alert--error">
          The list could not be loaded. Check the connection and reload the page.
        </div>
      ) : (
        <DataTable
          columns={columns}
          data={items}
          loading={isLoading && !data}
          fetching={isFetching && !!data}
          onSearch={setSearchInput}
          searchValue={searchInput}
          searchPlaceholder="Search name or phone…"
          hideFilterIcon
          pagination={{
            current: page,
            total: data?.total || 0,
            pageSize: PAGE_SIZE,
            onChange: (next) => setPage(next),
          }}
          title="Customer Onboarding"
          hideTitle
        />
      )}

      {summary?.scope === "team" && summary.by_staff?.length > 0 && (
        <section className="onb-card onb-team">
          <h2 className="onb-card-title">By team member</h2>
          <table className="onb-table">
            <thead>
              <tr>
                <th>Team member</th>
                <th className="onb-num">Added</th>
                <th className="onb-num">Last 7 days</th>
                <th className="onb-num">Signed in</th>
                <th className="onb-num">Sign-in rate</th>
              </tr>
            </thead>
            <tbody>
              {summary.by_staff.map((person) => (
                <tr key={person.id || person.name}>
                  <td>
                    {person.name}
                    {person.role ? <span className="onb-cell-muted"> · {person.role}</span> : null}
                  </td>
                  <td className="onb-num">{person.added}</td>
                  <td className="onb-num">{person.added_week}</td>
                  <td className="onb-num">{person.signed_in}</td>
                  <td className="onb-num">
                    {person.signed_in_rate == null ? "—" : `${person.signed_in_rate}%`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}

export default Onboarding;
