import React from "react";
import { useParams } from "react-router-dom";
import { get } from "../api.js";
import { Loaded, useLoad } from "../components/ui.jsx";
import { DocPage, Sheet, amount, longDate, longMonth, slashDate } from "../components/Letterhead.jsx";

// One person's payslip for one month, on the company letterhead, in English
// and Arabic. It is read from the payroll's own copy, so a payslip from a
// locked month always prints the same.

const maskIban = (iban) => {
  const clean = String(iban || "").replace(/\s+/g, "");
  return clean.length > 8 ? `${clean.slice(0, 4)} •••• •••• ${clean.slice(-4)}` : clean;
};


/**
 * What did not come off this month's pay and why: the law's limits, a
 * salary advance paid back a part each month, or an advance still owed
 * after the final pay.
 */
function carriedText(carried = [], currency) {
  const list = (rows) => rows.map((c) => `${c.label} ${amount(c.amount, currency, { decimals: 2 })}`).join(", ");
  const limited = carried.filter((c) => !["instalment", "advance", "final_pay"].includes(c.why));
  const advances = carried.filter((c) => c.why === "instalment" || c.why === "advance");
  const owed = carried.filter((c) => c.why === "final_pay");
  const lines = [];
  if (limited.length) {
    lines.push(
      `Moved to next month, because deductions are limited by law to half of the month’s pay (advances to a tenth): ${list(limited)}.`
    );
  }
  if (advances.length) lines.push(`Still to be paid back from the next months’ pay: ${list(advances)}.`);
  if (owed.length) lines.push(`Still owed after the final pay: ${list(owed)}.`);
  return lines;
}
function Lines({ title, titleAr, lines, total, totalLabel, totalLabelAr, currency }) {
  return (
    <table className="doc-table doc-table--striped" style={{ marginBottom: "4mm" }}>
      <thead>
        <tr>
          <th>{title}</th>
          <th className="doc-ar">{titleAr}</th>
          <th className="doc-amount">Amount ({currency})</th>
        </tr>
      </thead>
      <tbody>
        {lines.length ? (
          lines.map((line, i) => (
            <tr key={`${line.code}-${i}`}>
              <td>
                {line.label}
                {line.reason ? <span className="doc-small"> · {line.reason}</span> : null}
              </td>
              <td className="doc-ar">{line.labelAr}</td>
              <td className="doc-amount">{amount(line.amount, "", { decimals: 2 })}</td>
            </tr>
          ))
        ) : (
          <tr>
            <td>None</td>
            <td className="doc-ar">لا يوجد</td>
            <td className="doc-amount">{amount(0, "", { decimals: 2 })}</td>
          </tr>
        )}
        <tr className="doc-total">
          <td>{totalLabel}</td>
          <td className="doc-ar">{totalLabelAr}</td>
          <td className="doc-amount">{amount(total, "", { decimals: 2 })}</td>
        </tr>
      </tbody>
    </table>
  );
}

/** A payslip is a draft until finance has approved its month. */
export const isDraft = (run) => run?.status !== "approved";

/** One payslip on the letterhead: the sheet alone, without the screen around it. */
export function PayslipSheet({ payslip, run, company }) {
  const who = payslip.snapshot;
  const currency = who.currency || "QAR";
  const draft = isDraft(run);
  return (
    <Sheet company={company}>
      <div className="doc-to">
        <span className="doc-to-whom">{who.name}</span>
        <span className="doc-date">
          <strong>Pay period:</strong> {longMonth(payslip.month)}
        </span>
      </div>
      <h1 className="doc-title">
        Payslip{draft ? " (draft)" : ""}
        <span className="doc-ar" style={{ float: "right", fontSize: "16pt", fontFamily: "inherit" }} lang="ar" dir="rtl">
          قسيمة الراتب
        </span>
      </h1>

      <table className="doc-table doc-table--boxed" style={{ marginBottom: "5mm" }}>
        <tbody>
          <tr>
            <td className="doc-label" style={{ width: "19%" }}>Staff No</td>
            <td style={{ width: "31%" }}>{who.staffNo}</td>
            <td className="doc-label" style={{ width: "19%" }}>Job Title</td>
            <td style={{ width: "31%" }}>{who.jobTitle}</td>
          </tr>
          <tr>
            <td className="doc-label">Qatari ID (QID)</td>
            <td>{who.qid}</td>
            <td className="doc-label">Date of Joining</td>
            <td>{slashDate(who.startDate)}</td>
          </tr>
          <tr>
            <td className="doc-label">Bank</td>
            <td>{who.bankName}</td>
            <td className="doc-label">IBAN</td>
            <td>{maskIban(who.iban)}</td>
          </tr>
          <tr>
            <td className="doc-label">Days Paid</td>
            <td>
              {payslip.days.paid} of {payslip.days.month}
            </td>
            <td className="doc-label">Days Not Paid</td>
            <td>{(payslip.days.unpaid || 0) + (payslip.days.absent || 0)}{payslip.days.half ? ` · ${payslip.days.half} on half pay` : ""}</td>
          </tr>
        </tbody>
      </table>

      <Lines
        title="Earnings"
        titleAr="المستحقات"
        lines={payslip.earnings}
        total={payslip.total_earnings}
        totalLabel="Total Earnings"
        totalLabelAr="إجمالي المستحقات"
        currency={currency}
      />
      <Lines
        title="Deductions"
        titleAr="الاستقطاعات"
        lines={payslip.deductions}
        total={payslip.total_deductions}
        totalLabel="Total Deductions"
        totalLabelAr="إجمالي الاستقطاعات"
        currency={currency}
      />

      <table className="doc-table">
        <thead>
          <tr>
            <th>Net Pay</th>
            <th className="doc-ar">صافي الراتب</th>
            <th className="doc-amount">{amount(payslip.net, currency, { decimals: 2 })}</th>
          </tr>
        </thead>
      </table>

      {carriedText(payslip.carried, currency).map((line) => (
        <p key={line} className="doc-small" style={{ marginTop: "4mm" }}>
          {line}
        </p>
      ))}
      {payslip.commission.percent > 0 && payslip.commission.jobs > 0 ? (
        <p className="doc-small" style={{ marginTop: "3mm" }}>
          Commission is {payslip.commission.percent}% of {amount(payslip.commission.profit, currency, { decimals: 2 })}{" "}
          gross profit on {payslip.commission.jobs} jobs audited by finance.
        </p>
      ) : null}
      <p className="doc-small" style={{ marginTop: "8mm" }}>
        This payslip is produced by the HR system of <strong>{company.legal_name}</strong> and is valid without
        a signature. Net pay is transferred to the bank account shown above.
      </p>
    </Sheet>
  );
}

function Payslip() {
  const { id } = useParams();
  const state = useLoad(() => get(`/payroll/payslips/${id}`), [id]);
  return (
    <Loaded state={state}>
      {({ payslip, run, company }) => {
        const note = isDraft(run)
          ? "Draft: this month is not approved yet, so the figures can still change"
          : run.paid_at
            ? `Paid ${longDate(String(run.paid_at).slice(0, 10))}`
            : "Approved by finance";
        return (
          <DocPage back={run ? `/payroll/${run.id}` : "/payroll"} note={note}>
            <PayslipSheet payslip={payslip} run={run} company={company} />
          </DocPage>
        );
      }}
    </Loaded>
  );
}

export default Payslip;
