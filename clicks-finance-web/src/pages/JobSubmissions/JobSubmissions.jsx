import React, { useEffect, useState } from "react";
import { Link, Navigate, useSearchParams } from "react-router-dom";
import { useListTechniciansQuery } from "../../store/portalApi";
import {
  useGetPapersCountsQuery,
  useGetPapersSettingsQuery,
  useListPaperJobsQuery,
  useRemindAllMutation,
  useRemindTechnicianMutation,
  useSavePapersSettingsMutation,
} from "../../store/papersApi";
import { Building, Check, Loaded, Notice, Ok, PageHead, Pager, PapersTabs, Pill, Tiles } from "./parts.jsx";
import { ORIGINS, errorText, papersText, plural, submissionState, when } from "./papersUi";
import "../Settlements/Settlements.css";
import "../Money/Money.css";
import "../MoneyRequests/MoneyRequests.css";
import "./JobSubmissions.css";

const VIEWS = ["waiting", "not_submitted", "to_check", "sent_back", "checked"];
const EMPTY = {
  waiting: "Nothing to do. Every paid job has its papers.",
  not_submitted: "Every technician has sent their papers.",
  to_check: "Nothing to check now.",
  sent_back: "Nothing was sent back.",
  checked: "Nothing is checked yet.",
};

function JobRow({ row, office, onNotice }) {
  const [remind, { isLoading: reminding }] = useRemindTechnicianMutation();
  const [tone, words] = submissionState(row);
  const waiting = ["none", "open", "sent_back"].includes(row.papers.status);
  const send = async () => {
    try {
      await remind(row.job.id).unwrap();
      onNotice({ text: `${row.technician.name} was reminded about job ${row.job.reference}.` });
    } catch (err) {
      onNotice({ error: true, text: errorText(err) });
    }
  };
  return (
    <tr>
      <td className="jp-id">
        <Link to={`/job-submissions/${row.job.id}`} className="money-link">
          {row.job.reference}
        </Link>
      </td>
      <td data-label="Technician">{row.technician.name}</td>
      <td data-label="Came from">{ORIGINS[row.job.origin] || "—"}</td>
      <td data-label="Completed" className="jp-nowrap">{when(row.job.completed_at)}</td>
      <td data-label="Submission">{tone === "ok" ? <Ok>{words}</Ok> : <Pill tone={tone}>{words}</Pill>}</td>
      <td data-label="Papers">{papersText(row)}</td>
      <td data-label="Originals">
        {row.originals === "received" ? <Ok>Received</Ok> : <span className="jp-muted">With technician</span>}
      </td>
      <td className="jp-actions-cell">
        <div className="jp-row-actions">
          {waiting ? (
            <>
              <button type="button" className="settlement-secondary-btn" disabled={reminding} onClick={send}>
                Remind
              </button>
              {office ? (
                <Link to={`/job-submissions/${row.job.id}`} className="settlement-secondary-btn">
                  Handed in
                </Link>
              ) : (
                <Link to={`/job-submissions/${row.job.id}`} className="settlement-secondary-btn">
                  Open
                </Link>
              )}
            </>
          ) : row.papers.status === "accepted" ? (
            <Link to={`/job-submissions/${row.job.id}`} className="settlement-secondary-btn">
              Open
            </Link>
          ) : (
            <Link to={`/job-submissions/${row.job.id}`} className="jp-btn">
              Check
            </Link>
          )}
        </div>
      </td>
    </tr>
  );
}

function JobSubmissions() {
  const [params, setParams] = useSearchParams();
  const view = VIEWS.includes(params.get("view")) ? params.get("view") : "waiting";
  const technicianId = params.get("technician") || "";
  const [search, setSearch] = useState(params.get("q") || "");
  const [page, setPage] = useState(1);
  const [notice, setNotice] = useState(null);
  const { data: technicians } = useListTechniciansQuery();
  const { data: counts } = useGetPapersCountsQuery(undefined, { pollingInterval: 60000 });
  const settingsQuery = useGetPapersSettingsQuery();
  const settings = settingsQuery.data?.settings;
  const canChange = settingsQuery.data?.can_change;
  const query = useListPaperJobsQuery(
    { tab: view, technicianId, search: params.get("q") || "", page },
    { skip: !settings?.enabled, pollingInterval: 60000 }
  );
  const [remindAll, { isLoading: reminding }] = useRemindAllMutation();
  const [saveSettings, { isLoading: saving }] = useSavePapersSettingsMutation();

  const set = (patch) => {
    setPage(1);
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        Object.entries(patch).forEach(([key, value]) => (value ? next.set(key, value) : next.delete(key)));
        return next;
      },
      { replace: true }
    );
  };
  useEffect(() => {
    if (search === (params.get("q") || "")) return undefined;
    const timer = window.setTimeout(() => set({ q: search.trim() }), 350);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  if (settings && !settings.enabled) {
    if (canChange && settings.allowed) return <Navigate to="/job-submissions/start" replace />;
    return (
      <div className="money-page jp-page">
        <PageHead title="Job submissions" sub="This is not switched on yet. A finance admin starts it." />
      </div>
    );
  }

  const tile = (key) => ({ active: view === key, onClick: () => set({ view: view === key ? "" : key }) });
  const everyone = async () => {
    try {
      const done = await remindAll().unwrap();
      setNotice({
        text: done.jobs
          ? `${plural(done.technicians, "technician")} reminded about ${plural(done.jobs, "job")}.`
          : "Nobody has papers to send.",
      });
    } catch (err) {
      setNotice({ error: true, text: errorText(err) });
    }
  };
  const setOffice = async (office) => {
    try {
      await saveSettings({ office }).unwrap();
    } catch (err) {
      setNotice({ error: true, text: errorText(err) });
    }
  };

  return (
    <div className="money-page jp-page">
      <PageHead
        title="Job submissions"
        sub="Every completed job the customer paid for, online, office and own. A job can be audited once its papers are in."
      >
        <select aria-label="Technician" value={technicianId} onChange={(e) => set({ technician: e.target.value })}>
          <option value="">All technicians</option>
          {(technicians?.technicians || technicians || []).map((tech) => (
            <option key={tech._id || tech.id} value={tech._id || tech.id}>
              {tech.name || `${tech.firstName || ""} ${tech.lastName || ""}`.trim()}
            </option>
          ))}
        </select>
        <Link to="/job-submissions/van-batteries" className="settlement-secondary-btn">
          Van batteries
        </Link>
        <button type="button" className="jp-btn" disabled={reminding} onClick={everyone}>
          Remind all technicians
        </button>
      </PageHead>
      <Notice notice={notice} onClose={() => setNotice(null)} />
      <Tiles
        items={[
          { label: "Not submitted yet", value: counts?.not_submitted ?? "—", tone: "red", ...tile("not_submitted") },
          { label: "Ready to check", value: counts?.to_check ?? "—", ...tile("to_check") },
          { label: "Sent back", value: counts?.sent_back ?? "—", tone: "amber", ...tile("sent_back") },
          { label: "Checked this week", value: counts?.checked_week ?? "—", tone: "green", ...tile("checked") },
        ]}
      />
      <PapersTabs />
      {settings ? (
        <section className="jp-card jp-strip">
          <div>
            <Building />
            <p>
              <strong>Trial phase: the app or the office</strong>
              Technicians send papers in the app. In some cases they bring them to the office, and you mark the job as
              handed in.
            </p>
          </div>
          <Check
            checked={settings.office !== false}
            disabled={!canChange || saving}
            onChange={setOffice}
            label="Accept papers at the office"
          />
        </section>
      ) : null}
      <div className="jp-filters">
        <input
          type="search"
          className="jp-search"
          placeholder="Find a job number"
          aria-label="Find a job number"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        {view !== "waiting" ? (
          <button type="button" className="mr-link-btn" onClick={() => set({ view: "" })}>
            Show everything that is waiting
          </button>
        ) : null}
      </div>
      <Loaded query={query}>
        {(data) => (
          <>
            <section className="jp-card jp-card--table">
              <div className="money-table-wrap">
                <table className="money-table jp-table">
                  <thead>
                    <tr>
                      <th>Job</th>
                      <th>Technician</th>
                      <th>Came from</th>
                      <th>Completed</th>
                      <th>Submission</th>
                      <th>Papers</th>
                      <th>Originals</th>
                      <th aria-label="Actions" />
                    </tr>
                  </thead>
                  <tbody>
                    {data.rows.map((row) => (
                      <JobRow key={row.job.id} row={row} office={settings?.office !== false} onNotice={setNotice} />
                    ))}
                    {!data.rows.length ? (
                      <tr>
                        <td colSpan={8} className="money-empty">
                          {params.get("q") || technicianId ? "No job matches." : EMPTY[view]}
                        </td>
                      </tr>
                    ) : null}
                  </tbody>
                </table>
              </div>
            </section>
            <Pager page={data.page} total={data.total} limit={data.limit} onPage={setPage} />
          </>
        )}
      </Loaded>
    </div>
  );
}

export default JobSubmissions;
