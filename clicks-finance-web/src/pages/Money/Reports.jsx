import React from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useGetMonthlyReportQuery } from "../../store/portalApi";
import { PAYMENT_METHOD_LABELS, formatMoney, qatarToday } from "../Jobs/jobFilters";
import { canOpenFeeJob, feeStateLabel, showFees } from "./inspectionFees.js";
import "./Money.css";
import { cur, tz } from "../../utils/market";

const shiftMonth = (month, by) => {
  const [year, m] = month.split("-").map(Number);
  const at = new Date(Date.UTC(year, m - 1 + by, 1));
  return `${at.getUTCFullYear()}-${String(at.getUTCMonth() + 1).padStart(2, "0")}`;
};

const monthLabel = (month) => {
  const [year, m] = month.split("-").map(Number);
  return new Date(Date.UTC(year, m - 1, 1)).toLocaleDateString(undefined, {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
};

const paidOn = (raw) => {
  const at = new Date(raw);
  if (Number.isNaN(at.getTime())) return "—";
  return at.toLocaleString(undefined, {
    timeZone: tz(),
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
};

/** Inspection fees paid by card: income apart from the jobs, matched to SkipCash. */
function InspectionFees({ fees }) {
  const rows = fees.rows || [];
  return (
    <div className="money-card">
      <div className="money-card-head">
        <h2>Inspection fees</h2>
      </div>
      <div className="money-tiles four flat">
        <Tile
          label="Paid by card"
          value={`${cur()} ${formatMoney(fees.collected)}`}
          sub={`${fees.payments.toLocaleString()} payment${fees.payments === 1 ? "" : "s"} through SkipCash`}
        />
        <Tile
          label="Refunded"
          value={`${cur()} ${formatMoney(fees.refunded)}`}
          sub={
            fees.refunds_waiting > 0
              ? `and ${cur()} ${formatMoney(fees.refunds_waiting)} waiting to be refunded`
              : ""
          }
          tone={fees.refunds_waiting > 0 ? "negative" : ""}
        />
        <Tile
          label="Kept"
          value={`${cur()} ${formatMoney(fees.net)}`}
          sub="Paid − refunded"
          tone={fees.net > 0 ? "positive" : ""}
        />
        <Tile
          label="Put on the bill"
          value={fees.on_bill.count}
          sub={
            fees.on_bill.count
              ? `${cur()} ${formatMoney(fees.on_bill.amount)}, already in those jobs' bills`
              : "Jobs confirmed without the card payment"
          }
        />
      </div>
      <p className="money-hint">
        A fee paid by card is taken before the job has a bill. It is not in any job's revenue
        and is never cash a technician holds, so it is added to the month's profit here. Match
        the payments below to the SkipCash statement.
        {fees.rows_truncated ? " Only the newest 300 payments are listed." : ""}
      </p>
      <div className="money-table-wrap">
        <table className="money-table">
          <thead>
            <tr>
              <th>Paid on</th>
              <th>Job</th>
              <th>Customer</th>
              <th className="num">Amount</th>
              <th className="num">Refunded</th>
              <th>Status</th>
              <th>SkipCash reference</th>
              <th>Receipt</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={8} className="money-empty">
                  No inspection fees were paid by card this month.
                </td>
              </tr>
            ) : (
              rows.map((row) => (
                <tr key={row.attempt_id}>
                  <td>{paidOn(row.paid_at)}</td>
                  <td>
                    {canOpenFeeJob(row) ? (
                      <Link to={`/jobs/${row.job_id}`} className="money-link">
                        {row.job_reference || "Open job"}
                      </Link>
                    ) : (
                      row.job_reference || "—"
                    )}
                  </td>
                  <td>{row.customer || "—"}</td>
                  <td className="num">{formatMoney(row.amount)}</td>
                  <td className="num">{row.refunded ? formatMoney(row.refunded) : "—"}</td>
                  <td>{feeStateLabel(row)}</td>
                  <td>{row.reference || "—"}</td>
                  <td>{row.receipt_number || "—"}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Tile({ label, value, sub, tone = "" }) {
  return (
    <div className={`money-tile${tone ? ` ${tone}` : ""}`}>
      <span className="money-tile-label">{label}</span>
      <strong>{value}</strong>
      {sub ? <span className="money-tile-sub">{sub}</span> : null}
    </div>
  );
}

/** One page that answers "how did the month go?". */
function Reports() {
  const [searchParams, setSearchParams] = useSearchParams();
  const thisMonth = qatarToday().slice(0, 7);
  const month = /^\d{4}-\d{2}$/.test(searchParams.get("month") || "")
    ? searchParams.get("month")
    : thisMonth;
  const { currentData: report, isFetching, isError } = useGetMonthlyReportQuery(month);
  const setMonth = (next) => setSearchParams(next === thisMonth ? {} : { month: next }, { replace: true });

  const jobs = report?.jobs;
  const settled = report?.settlements;
  const fees = report?.inspection_fees;
  const feesShown = showFees(fees);
  const jobsLink = report ? `/jobs?from=${report.from}&to=${report.to}` : "/jobs";

  return (
    <div className="money-page">
      <div className="money-header">
        <div>
          <h1 className="money-title">Monthly report</h1>
          <p className="money-subtitle">
            {monthLabel(month)}: jobs completed in the month, what they brought in and what they
            cost.
          </p>
        </div>
        <div className="money-header-actions">
          <button type="button" className="settlement-secondary-btn" onClick={() => setMonth(shiftMonth(month, -1))}>
            ← Previous
          </button>
          <input
            type="month"
            aria-label="Month"
            value={month}
            max={thisMonth}
            onChange={(e) => e.target.value && setMonth(e.target.value)}
          />
          <button
            type="button"
            className="settlement-secondary-btn"
            disabled={month >= thisMonth}
            onClick={() => setMonth(shiftMonth(month, 1))}
          >
            Next →
          </button>
          <button type="button" className="settlement-secondary-btn" onClick={() => window.print()}>
            Print
          </button>
        </div>
      </div>

      {isError ? <p className="money-error">Could not load the report. Try again.</p> : null}
      {!report && isFetching ? <p className="money-hint">Adding up the month…</p> : null}

      {report ? (
        <>
          <div className="money-tiles three">
            <Tile
              label="Revenue"
              value={`${cur()} ${formatMoney(jobs.revenue)}`}
              sub={
                jobs.refunded + jobs.waived > 0
                  ? `after ${cur()} ${formatMoney(jobs.refunded)} refunded and ${cur()} ${formatMoney(jobs.waived)} waived`
                  : `${jobs.completed.toLocaleString()} completed job${jobs.completed === 1 ? "" : "s"}`
              }
            />
            <Tile label="Job costs" value={`${cur()} ${formatMoney(jobs.cost)}`} sub="Parts, purchases and other costs on the jobs" />
            <Tile
              label="Gross profit"
              value={`${cur()} ${formatMoney(jobs.gross_profit)}`}
              sub="Revenue − job costs"
              tone={jobs.gross_profit < 0 ? "negative" : "positive"}
            />
          </div>
          <div className="money-tiles three">
            <Tile
              label="Running costs"
              value={`${cur()} ${formatMoney(report.running_costs)}`}
              sub="Petrol and work expenses in settlements closed this month"
            />
            <Tile
              label="Profit after running costs"
              value={`${cur()} ${formatMoney(report.profit_after_running_costs)}`}
              sub={
                feesShown
                  ? `Gross profit + ${cur()} ${formatMoney(fees.net)} inspection fees − running costs`
                  : "Gross profit − running costs"
              }
              tone={report.profit_after_running_costs < 0 ? "negative" : "positive"}
            />
            <Tile
              label="Jobs audited"
              value={`${jobs.audited.toLocaleString()} of ${jobs.completed.toLocaleString()}`}
              sub={
                jobs.not_audited > 0 ? (
                  <Link to={`${jobsLink}&status=pending`} className="money-link">
                    {jobs.not_audited.toLocaleString()} still to audit
                  </Link>
                ) : (
                  "All audited"
                )
              }
            />
          </div>
          <p className="money-hint">
            Figures for jobs not yet audited use the costs entered so far, so they can still
            change. Salaries, rent and other overheads are not recorded in the portal and are not
            in these figures.
            {jobs.truncated ? " More than 10,000 jobs: only the newest 10,000 were added up." : ""}
            {report.cancelled.count
              ? ` ${report.cancelled.count} job${report.cancelled.count === 1 ? " was" : "s were"} cancelled this month${
                  report.cancelled.fee_due ? `, ${report.cancelled.fee_due} with a cancellation fee due` : ""
                }.`
              : ""}
          </p>

          <div className="money-grid">
            <div className="money-card">
              <div className="money-card-head">
                <h2>By technician</h2>
              </div>
              <div className="money-table-wrap">
                <table className="money-table">
                  <thead>
                    <tr>
                      <th>Technician</th>
                      <th className="num">Jobs</th>
                      <th className="num">Revenue</th>
                      <th className="num">Costs</th>
                      <th className="num">Gross profit</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.by_technician.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="money-empty">
                          No completed jobs this month.
                        </td>
                      </tr>
                    ) : (
                      report.by_technician.map((row) => (
                        <tr key={row.technician_id || row.name}>
                          <td>
                            {row.technician_id ? (
                              <Link to={`${jobsLink}&tech=${row.technician_id}`} className="money-link">
                                {row.name}
                              </Link>
                            ) : (
                              row.name
                            )}
                          </td>
                          <td className="num">{row.jobs}</td>
                          <td className="num">{formatMoney(row.revenue)}</td>
                          <td className="num">{formatMoney(row.cost)}</td>
                          <td className="num strong">{formatMoney(row.gross_profit)}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="money-stack">
              <div className="money-card">
                <div className="money-card-head">
                  <h2>How customers paid</h2>
                </div>
                <div className="money-table-wrap">
                  <table className="money-table">
                    <thead>
                      <tr>
                        <th>Paid by</th>
                        <th className="num">Jobs</th>
                        <th className="num">Revenue</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.by_method.map((row) => (
                        <tr key={row.method || "none"}>
                          <td>{PAYMENT_METHOD_LABELS[row.method] || row.method || "Not recorded"}</td>
                          <td className="num">{row.jobs}</td>
                          <td className="num">{formatMoney(row.revenue)}</td>
                        </tr>
                      ))}
                      {report.by_method.length === 0 ? (
                        <tr>
                          <td colSpan={3} className="money-empty">
                            Nothing this month.
                          </td>
                        </tr>
                      ) : null}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="money-card">
                <div className="money-card-head">
                  <h2>Bought from vendors</h2>
                </div>
                <div className="money-table-wrap">
                  <table className="money-table">
                    <thead>
                      <tr>
                        <th>Vendor</th>
                        <th className="num">Purchases</th>
                        <th className="num">Discount</th>
                        <th className="num">Spent</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.by_vendor.map((row) => (
                        <tr key={row.vendor_id || row.name}>
                          <td>{row.name}</td>
                          <td className="num">{row.lines}</td>
                          <td className="num">{row.discount ? formatMoney(row.discount) : "—"}</td>
                          <td className="num strong">{formatMoney(row.spend)}</td>
                        </tr>
                      ))}
                      {report.by_vendor.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="money-empty">
                            No vendor purchases on this month's jobs.
                          </td>
                        </tr>
                      ) : null}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>

          {feesShown ? <InspectionFees fees={fees} /> : null}

          <div className="money-card">
            <div className="money-card-head">
              <h2>Cash from technicians</h2>
              <Link to="/cash-box" className="money-link">
                Open the cash box
              </Link>
            </div>
            <div className="money-tiles five flat">
              <Tile
                label="Settlements closed"
                value={settled.closed}
                sub={`${cur()} ${formatMoney(settled.cash_to_collect)} to collect`}
              />
              <Tile label="Received" value={`${cur()} ${formatMoney(settled.received)}`} />
              <Tile
                label="Short"
                value={`${cur()} ${formatMoney(settled.short)}`}
                sub={settled.over ? `and ${cur()} ${formatMoney(settled.over)} over` : ""}
                tone={settled.short > 0 ? "negative" : ""}
              />
              <Tile label="Deposited to the bank" value={`${cur()} ${formatMoney(report.cash.deposited)}`} />
              <Tile
                label="Kept in hand this month"
                value={`${cur()} ${formatMoney(report.cash.in_hand)}`}
                sub="Received − deposited + adjustments"
              />
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}

export default Reports;
