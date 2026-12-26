import React from "react";
import { useParams } from "react-router-dom";
import { get } from "../api.js";
import { Loaded, useLoad } from "../components/ui.jsx";
import { Addressee, DocPage, Sheet, Signature, amount, longMonth, slashDate } from "../components/Letterhead.jsx";
import SalaryAdvance from "../components/SalaryAdvanceForm.jsx";

/** The sentence's full stop, left out when the company name already ends in one ("W.L.L."). */
const stop = (name) => (/\.\s*$/.test(String(name || "")) ? "" : ".");

// A letter HR issued, printed on the company letterhead exactly as it was
// issued: everything on it comes from the copy kept with its reference
// number, not from the staff file as it is today.

// The name, nationality and job title are as the QID (or the passport) prints
// them, when its scan was read; letters issued before that show the staff
// file's, and no passport row.
function EmployeeRows({ employee, extra = [] }) {
  return (
    <>
      <tr>
        <td className="doc-label">Full Name</td>
        <td>{employee.name}</td>
      </tr>
      {employee.name_ar ? (
        <tr>
          <td className="doc-label">Name in Arabic</td>
          <td dir="rtl" lang="ar">
            {employee.name_ar}
          </td>
        </tr>
      ) : null}
      <tr>
        <td className="doc-label">Nationality</td>
        <td>{employee.nationality}</td>
      </tr>
      <tr>
        <td className="doc-label">Qatari ID (QID)</td>
        <td>{employee.qid}</td>
      </tr>
      {employee.passport ? (
        <tr>
          <td className="doc-label">Passport Number</td>
          <td>{employee.passport}</td>
        </tr>
      ) : null}
      <tr>
        <td className="doc-label">Position / Job Title</td>
        <td>
          {employee.job_title}
          {employee.job_title_ar ? (
            <>
              {employee.job_title ? " · " : ""}
              <bdi dir="rtl" lang="ar">
                {employee.job_title_ar}
              </bdi>
            </>
          ) : null}
        </td>
      </tr>
      <tr>
        <td className="doc-label">Date of Joining</td>
        <td>{slashDate(employee.start_date)}</td>
      </tr>
      {extra}
    </>
  );
}

function TableHead({ left = "Employee Information Field", right = "Details / Value" }) {
  return (
    <thead>
      <tr>
        <th className="doc-label" style={{ color: "#fff" }}>
          {left}
        </th>
        <th>{right}</th>
      </tr>
    </thead>
  );
}

function SalaryCertificate({ letter }) {
  const { data } = letter;
  const { company } = data;
  return (
    <Sheet company={company}>
      <Addressee to={data.addressed_to || undefined} date={data.date} refNo={letter.ref_no} />
      <h1 className="doc-title">Salary Certificate</h1>
      <p>
        This is to certify that the employee specified below is currently employed by{" "}
        <strong>{company.legal_name}</strong> and continues to be an active staff member to date.
      </p>
      <p>
        We confirm that the employee&rsquo;s monthly salary will be transferred directly to their bank account
        starting from <strong>{longMonth(data.transfer_month)}</strong>, as per the bank details provided below:
      </p>

      <h2 className="doc-section">Designated Bank Account Details</h2>
      <table className="doc-table doc-table--boxed">
        <tbody>
          <tr>
            <td className="doc-label">Bank Name</td>
            <td>{data.bank.name}</td>
          </tr>
          <tr>
            <td className="doc-label">IBAN</td>
            <td>{data.bank.iban}</td>
          </tr>
        </tbody>
      </table>

      <h2 className="doc-section">Employee Profile &amp; Compensation Structure</h2>
      <table className="doc-table doc-table--striped">
        <TableHead />
        <tbody>
          <EmployeeRows
            employee={data.employee}
            extra={
              <tr className="doc-total">
                <td className="doc-label">Total Net Salary</td>
                <td>{amount(data.salary.total, data.currency)}</td>
              </tr>
            }
          />
        </tbody>
      </table>

      <p className="doc-closing">
        This certificate is issued upon the employee&rsquo;s explicit request for banking purposes. In the event of the
        employee&rsquo;s resignation or termination of employment, all final eligibility, dues, or outstanding
        end-of-service settlements will be transferred directly to the designated bank account without any
        obligation, liability, or financial recourse whatsoever on <strong>{company.legal_name}</strong>{stop(company.legal_name)}
      </p>
      <Signature company={company} />
    </Sheet>
  );
}

function EmploymentCertificate({ letter }) {
  const { data } = letter;
  const { company } = data;
  return (
    <Sheet company={company}>
      <Addressee to={data.addressed_to || undefined} date={data.date} refNo={letter.ref_no} />
      <h1 className="doc-title">Employment Certificate</h1>
      <p>
        This is to certify that the employee specified below is currently employed by{" "}
        <strong>{company.legal_name}</strong> and continues to be an active staff member to date.
      </p>

      <h2 className="doc-section">Employee Profile</h2>
      <table className="doc-table doc-table--striped">
        <TableHead />
        <tbody>
          <EmployeeRows employee={data.employee} />
        </tbody>
      </table>

      <p className="doc-closing">
        This certificate is issued upon the employee&rsquo;s request, without any obligation or liability whatsoever
        on <strong>{company.legal_name}</strong>{stop(company.legal_name)}
      </p>
      <Signature company={company} />
    </Sheet>
  );
}

function NoObjection({ letter }) {
  const { data } = letter;
  const { company } = data;
  const since = data.employee.start_date ? (
    <>
      {" "}
      since <strong>{slashDate(data.employee.start_date)}</strong>
    </>
  ) : null;
  return (
    <Sheet company={company}>
      <Addressee to={data.addressed_to || undefined} date={data.date} refNo={letter.ref_no} />
      <h1 className="doc-title">No Objection Certificate</h1>
      <p>
        This is to certify that the employee specified below is employed by <strong>{company.legal_name}</strong>
        {since} and continues to be an active staff member to date.
      </p>
      <p>
        <strong>{company.legal_name}</strong> has no objection to {String(data.purpose || "").replace(/\.\s*$/, "")}.
      </p>

      <h2 className="doc-section">Employee Profile</h2>
      <table className="doc-table doc-table--striped">
        <TableHead />
        <tbody>
          <EmployeeRows employee={data.employee} />
        </tbody>
      </table>

      <p className="doc-closing">
        This letter is issued upon the employee&rsquo;s request, without any obligation or liability whatsoever on{" "}
        <strong>{company.legal_name}</strong>{stop(company.legal_name)}
      </p>
      <Signature company={company} />
    </Sheet>
  );
}

function EndOfService({ letter }) {
  const { data } = letter;
  const { company, end_of_service: eos } = data;
  const money = (value) => amount(value, data.currency, { decimals: 2 });
  return (
    <Sheet company={company}>
      <Addressee to="End of Service" date={data.date} refNo={letter.ref_no} />
      <h1 className="doc-title">End of Service Statement</h1>
      <p>
        This statement sets out the end-of-service dues of the employee specified below on leaving{" "}
        <strong>{company.legal_name}</strong>{stop(company.legal_name)}
      </p>

      <h2 className="doc-section">Employee Profile</h2>
      <table className="doc-table doc-table--striped">
        <TableHead />
        <tbody>
          <EmployeeRows
            employee={data.employee}
            extra={
              <tr>
                <td className="doc-label">Last Working Day</td>
                <td>{slashDate(data.employee.last_working_day)}</td>
              </tr>
            }
          />
        </tbody>
      </table>

      <h2 className="doc-section">End of Service Dues</h2>
      <table className="doc-table doc-table--striped">
        <TableHead left="Item" right="Details / Value" />
        <tbody>
          <tr>
            <td className="doc-label">Basic Salary</td>
            <td>{money(eos.basic)} a month</td>
          </tr>
          <tr>
            <td className="doc-label">Length of Service</td>
            <td>{eos.years} years</td>
          </tr>
          <tr>
            <td className="doc-label">End of Service Gratuity</td>
            <td>
              {eos.qualifies ? `${money(eos.gratuity)} (${money(eos.per_year)} for each year)` : "None: less than one year of service"}
            </td>
          </tr>
          <tr>
            <td className="doc-label">Unused Annual Leave</td>
            <td>
              {money(eos.leave_pay)} ({eos.leave_days} days)
            </td>
          </tr>
          <tr className="doc-total">
            <td className="doc-label">Total Due</td>
            <td>{money(eos.total)}</td>
          </tr>
        </tbody>
      </table>

      <p className="doc-closing">
        The total above is paid with the employee&rsquo;s final salary to the bank account on file. Salary for the
        final month, and any amount the employee still owes, are shown on the final payslip.
      </p>
      <div className="doc-sign">
        <div className="doc-sign-row">
          <div>
            <div className="doc-sign-line" />
            <div className="doc-sign-name">{company.signatory_name}</div>
            <div className="doc-sign-title">{company.signatory_title}</div>
          </div>
          <div>
            <div className="doc-sign-line" />
            <div className="doc-sign-name">{data.employee.name}</div>
            <div className="doc-sign-title">Received and agreed</div>
          </div>
        </div>
      </div>
    </Sheet>
  );
}

const KINDS = {
  salary_certificate: SalaryCertificate,
  employment_certificate: EmploymentCertificate,
  end_of_service: EndOfService,
  no_objection: NoObjection,
  salary_advance: SalaryAdvance,
};

function Letter() {
  const { id } = useParams();
  const state = useLoad(() => get(`/letters/${id}`), [id]);
  return (
    <Loaded state={state}>
      {({ letter }) => {
        const Kind = KINDS[letter.type];
        return (
          <DocPage
            back={`/staff/${letter.employee_id}?tab=${letter.type === "salary_advance" ? "advances" : "letters"}`}
            note={`Reference ${letter.ref_no} · issued by ${letter.issued_by}`}
          >
            <Kind letter={letter} />
          </DocPage>
        );
      }}
    </Loaded>
  );
}

export default Letter;
