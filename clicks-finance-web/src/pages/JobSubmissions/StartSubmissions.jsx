import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useGetPapersSettingsQuery, useListVanBatteriesQuery, useSavePapersSettingsMutation } from "../../store/papersApi";
import { qatarToday } from "../Jobs/jobFilters";
import { AddBatteriesDialog } from "./VanBatteries.jsx";
import { Check, Field, Loaded, Notice, Ok, PageHead, Pill } from "./parts.jsx";
import { dayText, errorText, plain, plural } from "./papersUi";
import "../Settlements/Settlements.css";
import "../Money/Money.css";
import "../MoneyRequests/MoneyRequests.css";
import "./JobSubmissions.css";

const COUNTRIES = { QA: "Qatar", EG: "Egypt", AE: "UAE" };

function StartPage({ settings, canChange }) {
  const navigate = useNavigate();
  const [day, setDay] = useState(settings.start_day || qatarToday());
  const [advance, setAdvance] = useState(settings.enabled ? settings.salary_advance : true);
  const [notice, setNotice] = useState(null);
  const [adding, setAdding] = useState("");
  const [skipped, setSkipped] = useState([]);
  const [save, { isLoading }] = useSavePapersSettingsMutation();
  const batteries = useListVanBatteriesQuery();
  const vans = batteries.data;
  const left = (vans?.not_counted_yet || []).filter((t) => !skipped.includes(t.id));
  const people = [
    ...new Map([...(vans?.rows || []).map((r) => [r.technician_id, r.technician.name]), ...(vans?.not_counted_yet || []).map((t) => [t.id, t.name])]),
  ].map(([id, name]) => ({ id, name }));
  const allVans = people.length;
  const change = async (body, then) => {
    setNotice(null);
    try {
      await save(body).unwrap();
      then?.();
    } catch (err) {
      setNotice({ error: true, text: errorText(err) });
    }
  };
  return (
    <div className="money-page jp-page">
      <PageHead
        title={settings.enabled ? "Job submissions: set-up" : "Start job submissions"}
        sub={settings.enabled ? `On since ${dayText(settings.start_day)}.` : "You do this once, before the first day."}
        back={
          settings.enabled ? (
            <Link to="/job-submissions" className="jp-back">
              ← Job submissions
            </Link>
          ) : null
        }
      >
        <button
          type="button"
          className="jp-btn"
          disabled={!canChange || !day || isLoading}
          onClick={() => change({ enabled: true, start_day: day, salary_advance: advance }, () => navigate("/job-submissions"))}
        >
          {settings.enabled ? "Save" : `Start on ${dayText(day)}`}
        </button>
      </PageHead>
      <Notice notice={notice} onClose={() => setNotice(null)} />
      <div className="jp-check-page">
        <div className="jp-column">
          <section className="jp-card">
            <div className="jp-card-head">
              <h2>1. First day</h2>
            </div>
            <Field label="Ask for papers from">
              <input type="date" value={day} onChange={(e) => setDay(e.target.value)} />
            </Field>
            <p className="jp-hint">
              Jobs completed before this day are never shown as “to submit”. You audit them the way you do today.
            </p>
          </section>
          <section className="jp-card">
            <div className="jp-card-head">
              <h2>3. Where it works</h2>
            </div>
            <dl className="jp-lines">
              {Object.entries(COUNTRIES).map(([code, name]) => (
                <div key={code}>
                  <dt>
                    <strong>{name}</strong>
                  </dt>
                  <dd>
                    {settings.country === code && settings.allowed ? (
                      <Pill tone="green">{settings.enabled ? "On" : "Starts here"}</Pill>
                    ) : (
                      <Pill>Off</Pill>
                    )}
                  </dd>
                </div>
              ))}
            </dl>
            <p className="jp-hint">Technicians in the other countries see no change in their app.</p>
          </section>
          <section className="jp-card">
            <Check
              checked={advance}
              onChange={setAdvance}
              disabled={!canChange}
              label="Salary advance in the app"
              hint="Technicians ask on their Earnings page. HR or finance answers."
            />
          </section>
          {settings.enabled && canChange ? (
            <section className="jp-card">
              <p style={{ marginBottom: 12 }}>
                <strong>Stop job submissions.</strong> Technicians are not asked for papers any more, and audits do not wait
                for them. Nothing that was sent is removed.
              </p>
              <button type="button" className="settlement-danger-btn" disabled={isLoading} onClick={() => change({ enabled: false })}>
                Stop asking for papers
              </button>
            </section>
          ) : null}
        </div>
        <section className="jp-card">
          <div className="jp-card-head">
            <h2>2. First battery count</h2>
            <span className="jp-muted">{vans ? (left.length ? `${left.length} of ${plural(allVans, "van")} left` : "All vans are counted") : ""}</span>
          </div>
          <p style={{ marginBottom: 12 }}>Count what is in each van today, with the price paid.</p>
          <Loaded query={batteries}>
            {(data) => (
              <dl className="jp-lines">
                {data.rows.flatMap((row) =>
                  row.lots.map((lot) => (
                    <div key={lot.id}>
                      <dt>
                        <strong>{row.technician.name}</strong>
                        {` · ${row.size} · ${lot.left} at ${plain(lot.unit_cost)}`}
                      </dt>
                      <dd>
                        <Ok>Counted</Ok>
                      </dd>
                    </div>
                  ))
                )}
                {data.not_counted_yet.map((tech) => (
                  <div key={tech.id} style={{ alignItems: "center" }}>
                    <dt>
                      <strong>{tech.name}</strong> · {skipped.includes(tech.id) ? "No batteries" : "Not counted yet"}
                    </dt>
                    <dd className="jp-row-actions">
                      {skipped.includes(tech.id) ? null : (
                        <button type="button" className="settlement-secondary-btn" onClick={() => setSkipped([...skipped, tech.id])}>
                          None
                        </button>
                      )}
                      <button type="button" className="settlement-secondary-btn" onClick={() => setAdding(tech.id)}>
                        Count
                      </button>
                    </dd>
                  </div>
                ))}
              </dl>
            )}
          </Loaded>
          {vans?.rows.length ? (
            <button type="button" className="mr-link-btn" style={{ marginTop: 12 }} onClick={() => setAdding("any")}>
              Add another size
            </button>
          ) : null}
        </section>
      </div>
      {adding ? (
        <AddBatteriesDialog
          technicians={people}
          start={adding === "any" ? "" : adding}
          onClose={() => setAdding("")}
          onDone={() => setAdding("")}
        />
      ) : null}
    </div>
  );
}

export default function StartSubmissions() {
  const query = useGetPapersSettingsQuery();
  return (
    <Loaded query={query}>
      {(data) =>
        data.settings.allowed ? (
          <StartPage key={String(data.settings.enabled)} settings={data.settings} canChange={data.can_change} />
        ) : (
          <div className="money-page jp-page">
            <PageHead title="Job submissions" sub="Not available in this country yet." />
          </div>
        )
      }
    </Loaded>
  );
}
