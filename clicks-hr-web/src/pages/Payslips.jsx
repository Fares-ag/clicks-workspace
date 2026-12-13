import React from "react";
import { useParams } from "react-router-dom";
import { get } from "../api.js";
import { Empty, Loaded, useLoad } from "../components/ui.jsx";
import { DocPage, longMonth } from "../components/Letterhead.jsx";
import { PayslipSheet, isDraft } from "./Payslip.jsx";

// Every payslip of one month, each on its own page, so HR prints the month
// in one go and hands the payslips out.

function Payslips() {
  const { id } = useParams();
  const state = useLoad(() => get(`/payroll/runs/${id}/payslips`), [id]);
  return (
    <Loaded state={state}>
      {({ month, payslips, run, company }) => {
        const count = `${payslips.length} ${payslips.length === 1 ? "payslip" : "payslips"}, ${longMonth(month)}`;
        const note = isDraft(run) ? `${count} · drafts: the month is not approved yet` : `${count} · one page each`;
        return (
          <DocPage back={`/payroll/${id}`} note={note}>
            {payslips.length ? (
              payslips.map((payslip) => <PayslipSheet key={payslip.id} payslip={payslip} run={run} company={company} />)
            ) : (
              <Empty>This month has no payslips</Empty>
            )}
          </DocPage>
        );
      }}
    </Loaded>
  );
}

export default Payslips;
