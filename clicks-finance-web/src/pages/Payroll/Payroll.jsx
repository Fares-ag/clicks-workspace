import React from "react";
import { Link, useLocation } from "react-router-dom";
import { useListPayrollRunsQuery } from "../../store/payrollApi";
import { amount, monthName, payrollError, runStatus } from "./payrollUi";
import "../Money/Money.css";
import "./Payroll.css";

/**
 * The months HR has sent for approval and the ones already approved, newest
 * first. Finance approves or sends back; it never changes a payroll.
 */
function Payroll() {
  const location = useLocation();
  const { data, isLoading, error } = useListPayrollRunsQuery();
  const runs = data?.runs || [];
  // Set by the month page after a month was sent back to HR.
  const notice = location.state?.notice || "";

  return (
    <div className="money-page">
      <div className="money-header">
        <div>
          <h1 className="money-title">Payroll</h1>
          <p className="money-subtitle">
            The monthly pay HR sends for approval. Approve a month to lock it, then download the
            bank file and mark it paid.
          </p>
        </div>
      </div>

      {notice ? <p className="payroll-notice">{notice}</p> : null}

      {error ? (
        <div className="money-card">
          <p className="payroll-refused">{payrollError(error, "Could not load the payroll.")}</p>
        </div>
      ) : (
        <div className="money-card">
          <div className="money-table-wrap">
            <table className="money-table">
              <thead>
                <tr>
                  <th>Month</th>
                  <th>Status</th>
                  <th className="num">People</th>
                  <th className="num">Total pay</th>
                  <th className="num">Deductions</th>
                  <th className="num">Net to pay</th>
                  <th className="num">Warnings</th>
                </tr>
              </thead>
              <tbody>
                {isLoading ? (
                  <tr>
                    <td colSpan={7} className="money-empty">
                      Loading…
                    </td>
                  </tr>
                ) : runs.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="money-empty">
                      Nothing yet. A month appears here when HR sends it for approval.
                    </td>
                  </tr>
                ) : (
                  runs.map((run) => {
                    const status = runStatus(run);
                    return (
                      <tr key={run.id}>
                        <td>
                          <Link to={`/payroll/${run.id}`} className="money-link">
                            {monthName(run.month)}
                          </Link>
                        </td>
                        <td>
                          <span className={`payroll-pill ${status.tone}`}>{status.label}</span>
                        </td>
                        <td className="num">{run.totals?.people ?? 0}</td>
                        <td className="num">{amount(run, run.totals?.earnings)}</td>
                        <td className="num">{amount(run, run.totals?.deductions)}</td>
                        <td className="num strong">{amount(run, run.totals?.net)}</td>
                        <td className="num">
                          {run.warnings > 0 ? (
                            <span className="payroll-warn-count">{run.warnings}</span>
                          ) : (
                            "—"
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

export default Payroll;
