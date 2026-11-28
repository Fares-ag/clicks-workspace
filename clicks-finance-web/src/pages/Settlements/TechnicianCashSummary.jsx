import React from "react";
import { Link } from "react-router-dom";
import { useGetTechnicianCashSummaryQuery } from "../../store/portalApi";
import { formatDay, formatMoney, formatPeriod } from "./settlementMath";
import { cur } from "../../utils/market";

/**
 * What a technician has to hand in, and what the company has received from
 * them: cash from jobs not settled yet, the last settlement's result, and the
 * total received so far. Shown when starting a settlement and above the list
 * when a technician is picked.
 */
function TechnicianCashSummary({ technicianId, from, to, compact = false }) {
  // currentData, not data: while another technician loads, `data` would still
  // show the previous technician's money.
  const { currentData, isFetching, isError } = useGetTechnicianCashSummaryQuery(
    { technician_id: technicianId, ...(from && to ? { from, to } : {}) },
    { skip: !technicianId }
  );
  if (!technicianId) return null;

  if (isError) {
    return <p className="cash-summary-note">Could not load this technician's cash figures.</p>;
  }
  if (!currentData) {
    return <p className="cash-summary-note">{isFetching ? "Working out the cash…" : ""}</p>;
  }

  const { unsettled, last_closed: last, open_draft: draft, window } = currentData;
  const carried = last && last.gap !== 0 ? last.gap : 0;
  // A shortfall last time is still owed; an overpayment comes off.
  const toSettle = unsettled.cash.amount - carried;
  const sinceText =
    window.basis === "since_last"
      ? `since ${formatDay(window.from)}`
      : window.basis === "last_30_days"
        ? "in the last 30 days"
        : formatPeriod(window.from, window.to);

  return (
    <div className={`cash-summary${compact ? " compact" : ""}`} aria-live="polite">
      <div className="cash-summary-tiles">
        <div className="cash-summary-tile main">
          <span className="cash-summary-label">Cash to settle</span>
          <strong>{cur()} {formatMoney(toSettle)}</strong>
          <span className="cash-summary-sub">
            {unsettled.cash.count
              ? `${unsettled.cash.count} cash job${unsettled.cash.count === 1 ? "" : "s"} ${sinceText}: ${cur()} ${formatMoney(unsettled.cash.amount)}`
              : `No unsettled cash jobs ${sinceText}`}
            {carried < 0 ? ` + ${cur()} ${formatMoney(-carried)} short on #${last.number}` : ""}
            {carried > 0 ? ` − ${cur()} ${formatMoney(carried)} overpaid on #${last.number}` : ""}
          </span>
        </div>

        <div className="cash-summary-tile">
          <span className="cash-summary-label">Last received</span>
          <strong>{last ? `${cur()} ${formatMoney(last.collected)}` : "—"}</strong>
          <span className="cash-summary-sub">
            {last ? (
              <>
                Settlement #{last.number}, {formatPeriod(last.period_from, last.period_to)}: {cur()}{" "}
                {formatMoney(last.cash_to_collect)} to collect
                {last.gap < 0 ? (
                  <span className="cash-summary-short"> · {cur()} {formatMoney(-last.gap)} short</span>
                ) : last.gap > 0 ? (
                  <span className="cash-summary-over"> · {cur()} {formatMoney(last.gap)} over</span>
                ) : (
                  " · balanced"
                )}
              </>
            ) : (
              "No closed settlement yet"
            )}
          </span>
        </div>

        <div className="cash-summary-tile">
          <span className="cash-summary-label">Received in total</span>
          <strong>{cur()} {formatMoney(currentData.received_total)}</strong>
          <span className="cash-summary-sub">
            {currentData.closed_count
              ? `Across ${currentData.closed_count} closed settlement${currentData.closed_count === 1 ? "" : "s"}`
              : "Nothing received yet"}
          </span>
        </div>
      </div>

      <p className="cash-summary-note">
        "Cash to settle" is the cash from jobs only. Transfers, petrol and other expenses are
        added inside the settlement and change the final figure.
        {unsettled.fawran.count + unsettled.card.count > 0
          ? ` Also ${sinceText}: ${unsettled.fawran.count + unsettled.card.count} job${
              unsettled.fawran.count + unsettled.card.count === 1 ? "" : "s"
            } paid by Fawran or card (${cur()} ${formatMoney(
              unsettled.fawran.amount + unsettled.card.amount
            )}), which went straight to the company.`
          : ""}
        {currentData.truncated ? " Only the first 2,000 jobs in this period were counted." : ""}
      </p>

      {draft ? (
        <p className="cash-summary-draft">
          Settlement #{draft.number} ({formatPeriod(draft.period_from, draft.period_to)}) is still
          open with {cur()} {formatMoney(draft.cash_to_collect)} to collect.{" "}
          <Link to={`/settlements/${draft._id}`}>Open it</Link>
        </p>
      ) : null}
    </div>
  );
}

export default TechnicianCashSummary;
