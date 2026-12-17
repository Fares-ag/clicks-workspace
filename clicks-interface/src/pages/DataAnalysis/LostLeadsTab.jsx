import React, { useState } from "react";
import "./LostLeadsTab.css";
import { Link } from "react-router-dom";
import { useGetAnalysisLostLeadsQuery } from "../../store/dataAnalysisApi";
import { curCode, marketPlace } from "../../utils/market";
import {
  BarList,
  ChartCard,
  Empty,
  KpiTile,
  MatrixCard,
  TableSkeleton,
  formatNumber,
  shareColumn,
} from "./DataAnalysisCharts";

/**
 * Data Analysis > Lost leads. Every lost lead was read once (what the caller
 * wanted, why it was lost, whether it could have been won and what would
 * have saved it); this tab counts that reading for the chosen period.
 * Clicking a bar lists the leads behind it.
 */

function readDate(value) {
  if (!value) return "";
  return new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

/** A bar list that shows the top rows and can open to show every row. */
function LongBarList({ rows, shown = 20, ...props }) {
  const [open, setOpen] = useState(false);
  const all = rows || [];
  return (
    <>
      <BarList rows={all} limit={open ? all.length : shown} {...props} />
      {all.length > shown && (
        <button type="button" className="data-analysis-chip lost-more" onClick={() => setOpen(!open)}>
          {open ? `Show the top ${shown}` : `Show all ${formatNumber(all.length)}`}
        </button>
      )}
    </>
  );
}

function LostLeadsTab({ range }) {
  const [pick, setPick] = useState(null);
  const [page, setPage] = useState(1);
  const params = { ...range, ...(pick?.params || {}), page, limit: 25 };
  const { data, isLoading, isFetching, isError, error } = useGetAnalysisLostLeadsQuery(params);

  const choose = (title, next) => {
    setPick({ title, params: next });
    setPage(1);
    window.requestAnimationFrame(() =>
      document.getElementById("lost-leads-list")?.scrollIntoView({ behavior: "smooth", block: "start" })
    );
  };

  if (isLoading) return <TableSkeleton />;
  if (isError) {
    return <div className="data-analysis-error">{error?.data?.message || "Could not load the lost leads."}</div>;
  }
  if (!data?.review) {
    return (
      <div className="data-analysis-card">
        <Empty>The lost leads have not been read yet.</Empty>
      </div>
    );
  }

  const { review, totals } = data;
  const list = data.list || { rows: [], total: 0, page: 1, limit: 25 };
  const pages = Math.max(1, Math.ceil(list.total / list.limit));

  return (
    <div className={`lost-leads ${isFetching ? "is-updating" : ""}`}>
      <div className="data-analysis-hint">
        {formatNumber(review.leadsRead)} lost leads were read one by one by {review.readBy || "Claude"} on{" "}
        {readDate(review.readAt)}. Leads lost after that day are not in this tab until they are read again.
      </div>

      {review.findings?.length > 0 && (
        <section className="data-analysis-card lost-findings">
          <h2>What the lost leads tell us</h2>
          <ol className="lost-findings-grid">
            {review.findings.map((f, i) => (
              <li key={f.title}>
                <span className="lost-findings-num">{i + 1}</span>
                <div>
                  <strong>{f.title}</strong>
                  <p>{f.text}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>
      )}

      <div className="data-analysis-kpis">
        <KpiTile
          label="Lost leads"
          value={formatNumber(totals.lost)}
          note={`${totals.lostShare}% of ${formatNumber(totals.leadsInPeriod)} leads in these days`}
        />
        <KpiTile
          label="Real customers lost"
          value={formatNumber(totals.realCustomers)}
          note={`${formatNumber(totals.notCustomers)} were wrong numbers or wanted another company`}
        />
        <KpiTile
          label="Could have been won"
          value={formatNumber(totals.winnable)}
          note={`and ${formatNumber(totals.maybe)} more maybe`}
        />
        <KpiTile
          label="Given a price, then lost"
          value={formatNumber(totals.quoted)}
          note="Leads where staff wrote the price we quoted"
        />
        <KpiTile
          label="Came back later"
          value={formatNumber(totals.cameBack)}
          note="Booked a job with us after being lost"
        />
      </div>

      <ChartCard
        title="Everything they asked about"
        subtitle={`${formatNumber(totals.topics)} different things, as specific as the notes allow, with the kind of inquiry and the usual reason it was lost. Click one for the leads.`}
      >
        <LongBarList
          rows={data.topics}
          labelKey="label"
          labelTitle="Asked about"
          subKey="note"
          valueTitle="Leads"
          columns={[
            shareColumn,
            { key: "realCustomers", title: "Real customers", render: (row) => formatNumber(row.realCustomers) },
            { key: "winnable", title: "Could be won", render: (row) => formatNumber(row.winnable) },
          ]}
          shown={25}
          onRowClick={(row) => choose(`Asked about: ${row.label}`, { topic: row.key })}
        />
      </ChartCard>

      <div className="data-analysis-grid-2">
        <ChartCard
          title="Asked for things that aren't us"
          subtitle={`${formatNumber(totals.unrelated)} leads: wrong numbers, other companies and services we don't offer`}
        >
          <LongBarList
            rows={data.unrelated}
            labelKey="label"
            labelTitle="Asked about"
            subKey="topWhy"
            valueTitle="Leads"
            columns={[shareColumn]}
            shown={20}
            onRowClick={(row) => choose(`Not for us: ${row.label}`, { topic: row.key, unrelated: "true" })}
          />
        </ChartCard>
        <ChartCard
          title="Other companies they were looking for"
          subtitle={`${formatNumber(totals.withCompany)} leads named a dealer, brand or other business`}
        >
          <LongBarList
            rows={data.companies}
            labelKey="label"
            labelTitle="Company"
            subKey="topWhy"
            valueTitle="Leads"
            columns={[shareColumn]}
            shown={20}
            onRowClick={(row) => choose(`Looking for: ${row.label}`, { company: row.key })}
          />
        </ChartCard>
      </div>

      <div className="data-analysis-grid-2">
        <ChartCard title="Why leads were lost" subtitle="Every lost lead in these days. Click a bar for the leads.">
          <BarList
            rows={data.why}
            labelKey="label"
            labelTitle="Reason"
            valueTitle="Leads"
            columns={[shareColumn]}
            limit={13}
            onRowClick={(row) => choose(`Lost because: ${row.label}`, { why: row.key })}
          />
        </ChartCard>
        <ChartCard title="What they wanted" subtitle="With the reason that kind of inquiry is lost most often">
          <BarList
            rows={data.want}
            labelKey="label"
            labelTitle="Inquiry"
            subKey="topWhy"
            valueTitle="Leads"
            columns={[shareColumn]}
            limit={15}
            onRowClick={(row) => choose(`Wanted: ${row.label}`, { want: row.key })}
          />
        </ChartCard>
      </div>

      <div className="data-analysis-grid-2">
        <ChartCard
          title="What would have saved them"
          subtitle="For leads that could (or maybe could) have been won"
        >
          <BarList
            rows={data.fixes}
            labelKey="label"
            labelTitle="What would have helped"
            valueTitle="Leads"
            limit={12}
          />
        </ChartCard>
        <ChartCard title="Why real customers were lost" subtitle="Wrong numbers and other companies' callers left out">
          <BarList
            rows={data.realWhy}
            labelKey="label"
            labelTitle="Reason"
            valueTitle="Leads"
            columns={[shareColumn]}
            limit={11}
            onRowClick={(row) => choose(`Real customers lost because: ${row.label}`, { why: row.key, realOnly: "true" })}
          />
        </ChartCard>
      </div>

      <ChartCard
        title="Lost leads by line"
        subtitle="Lost leads against every lead the line received in these days"
        className="lost-lines"
      >
        <BarList
          rows={data.lines}
          labelKey="label"
          labelTitle="Line"
          valueKey="lost"
          valueTitle="Lost"
          columns={[
            { key: "realLost", title: "Real customers", render: (row) => formatNumber(row.realLost) },
            { key: "leads", title: "All leads", render: (row) => formatNumber(row.leads) },
            { key: "lossRate", title: "Lost %", render: (row) => (row.leads ? `${row.lossRate}%` : "—") },
          ]}
          limit={12}
          onRowClick={(row) => choose(`Line: ${row.label}`, { line: row.key })}
        />
      </ChartCard>

      <MatrixCard
        title="What they wanted × why they were lost"
        subtitle="Real customers only"
        data={data.wantWhy}
        rowLimit={10}
        colLimit={8}
        unit={["lead", "leads"]}
      />

      <div className="data-analysis-grid-2">
        <ChartCard title="Prices quoted before losing the lead" subtitle={`Average we quoted, in ${curCode()}`}>
          <BarList
            rows={data.prices}
            labelKey="label"
            labelTitle="Inquiry"
            valueKey="avgQuoted"
            valueTitle="Avg quoted"
            valueFormat={(v) => `${curCode()} ${formatNumber(v)}`}
            columns={[
              { key: "count", title: "Quoted", render: (row) => formatNumber(row.count) },
              { key: "lostOnPrice", title: "Lost on price", render: (row) => formatNumber(row.lostOnPrice) },
            ]}
          />
        </ChartCard>
        <ChartCard title="Could it have been won?" subtitle="Click for the leads">
          <BarList
            rows={data.winnable}
            labelKey="label"
            labelTitle="Judgement"
            valueTitle="Leads"
            columns={[shareColumn]}
            onRowClick={(row) => choose(row.label, { winnable: row.key })}
          />
        </ChartCard>
      </div>

      <div className="data-analysis-grid-2">
        <ChartCard title={`When real customers called (${marketPlace()} time)`} subtitle="Time of day the lost inquiry came in">
          <BarList rows={data.bands} labelKey="label" labelTitle="Time of day" valueTitle="Leads" limit={4} />
        </ChartCard>
        <ChartCard title="Day of week" subtitle="Real customers lost, by the day they called">
          <BarList rows={data.weekdays} labelKey="label" labelTitle="Day" valueTitle="Leads" limit={7} />
        </ChartCard>
      </div>

      <div className="data-analysis-grid-2">
        <ChartCard title="Month by month" subtitle="Lost leads, real customers among them, and those that could have been won">
          <BarList
            rows={data.months}
            labelKey="month"
            labelTitle="Month"
            valueKey="lost"
            valueTitle="Lost"
            columns={[
              { key: "real", title: "Real customers", render: (row) => formatNumber(row.real) },
              { key: "winnable", title: "Could be won", render: (row) => formatNumber(row.winnable) },
            ]}
            limit={24}
          />
        </ChartCard>
        <ChartCard title="Vehicle" subtitle="Trucks, bikes and boats are often services we don't offer">
          <BarList rows={data.vehicles} labelKey="label" labelTitle="Vehicle" valueTitle="Leads" columns={[shareColumn]} />
        </ChartCard>
      </div>

      <div className="data-analysis-grid-2">
        <ChartCard
          title="Car makes"
          subtitle={`The ${formatNumber(totals.withCar)} lost leads where the car was written down. Click one for the leads.`}
        >
          <LongBarList
            rows={data.makes}
            labelKey="label"
            labelTitle="Make"
            valueTitle="Leads"
            columns={[shareColumn]}
            shown={15}
            onRowClick={(row) => choose(`Car: ${row.label}`, { make: row.key })}
          />
        </ChartCard>
        <ChartCard title="Car models" subtitle="The 30 models that come up most">
          <LongBarList rows={data.models} labelKey="label" labelTitle="Model" valueTitle="Leads" shown={15} />
        </ChartCard>
      </div>

      <section className="data-analysis-card" id="lost-leads-list">
        <div className="data-analysis-card-head">
          <div>
            <h2>{pick ? pick.title : "All lost leads in these days"}</h2>
            <p className="data-analysis-chart-subtitle">
              {formatNumber(list.total)} leads, newest first. Open one to see it in full.
            </p>
          </div>
          {pick && (
            <button type="button" className="data-analysis-chip" onClick={() => { setPick(null); setPage(1); }}>
              Show all
            </button>
          )}
        </div>
        {list.rows.length ? (
          <table className="data-analysis-table">
            <thead>
              <tr>
                <th>Came in</th>
                <th>Line</th>
                <th>Asked about</th>
                <th>Car</th>
                <th>Why lost</th>
                <th>What happened</th>
                <th>Could be won</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {list.rows.map((row) => (
                <tr key={row.lead}>
                  <td className="lost-nowrap">{readDate(row.created)}</td>
                  <td>{row.line}</td>
                  <td>
                    {row.topic}
                    <div className="lost-fix">
                      {row.want}
                      {row.company ? ` · ${row.company}` : ""}
                    </div>
                  </td>
                  <td>{row.car || "—"}</td>
                  <td>{row.why}</td>
                  <td>
                    {row.summary}
                    {row.fix ? <div className="lost-fix">Would have helped: {row.fix}</div> : null}
                  </td>
                  <td className="lost-nowrap">{row.winnable}</td>
                  <td>
                    <Link to={`/leads/${row.lead}`}>Open</Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <Empty>No lost leads for this choice.</Empty>
        )}
        {pages > 1 && (
          <div className="lost-pager">
            <button type="button" className="data-analysis-chip" disabled={page <= 1} onClick={() => setPage(page - 1)}>
              Previous
            </button>
            <span>
              Page {page} of {pages}
            </span>
            <button type="button" className="data-analysis-chip" disabled={page >= pages} onClick={() => setPage(page + 1)}>
              Next
            </button>
          </div>
        )}
      </section>
    </div>
  );
}

export default LostLeadsTab;
