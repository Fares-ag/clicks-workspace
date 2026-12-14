import React from "react";
import { useParams } from "react-router-dom";
import { get } from "../api.js";
import { Loaded, useLoad } from "../components/ui.jsx";
import { Addressee, DocPage, Sheet, Signature, amount, longMonth, slashDate } from "../components/Letterhead.jsx";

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

// ------------------------------------------------------ salary advance --

const CURRENCY_AR = { QAR: "ر.ق", SAR: "ر.س", AED: "د.إ", KWD: "د.ك", BHD: "د.ب", OMR: "ر.ع", EGP: "ج.م", JOD: "د.أ" };
const AR_DIGITS = "٠١٢٣٤٥٦٧٨٩";
const arNumber = (n) => String(n).replace(/\d/g, (d) => AR_DIGITS[d]);

// The wording of the form, version 1 (Dec 2026). A form keeps the version it
// was printed with: a new wording is added as version 2, never written over
// this one, so a signed form prints the same years later.
const ADVANCE_FORM = {
  1: {
    terms: [
      {
        en: "Eligibility",
        text: "Salary advances are considered only for confirmed employees who have completed at least three months of continuous service.",
        ar: "الأهلية",
        textAr: "لا تُدرس طلبات السلفة على الراتب إلا للموظفين المثبَّتين الذين أتمّوا ثلاثة أشهر على الأقل من الخدمة المتواصلة.",
      },
      {
        en: "Maximum Advance Amount",
        text: "The advance granted may not exceed one month\u2019s basic salary, and is subject to final approval by HR and Finance.",
        ar: "الحد الأقصى لمبلغ السلفة",
        textAr: "لا يجوز أن تتجاوز السلفة الممنوحة راتبَ شهرٍ أساسيٍّ واحد، وتخضع للموافقة النهائية من إدارتَي الموارد البشرية والمالية.",
      },
      {
        en: "Repayment via Salary Deduction",
        text: "The approved amount will be deducted directly from the employee\u2019s monthly salary until it is fully repaid.",
        ar: "السداد بالخصم من الراتب",
        textAr: "يُخصم المبلغ المعتمد مباشرةً من الراتب الشهري للموظف حتى يتم سداده بالكامل.",
      },
      {
        en: "One Advance at a Time",
        text: "No new advance will be approved while a previous advance remains outstanding, except in cases approved at the Company\u2019s sole discretion.",
        ar: "سلفة واحدة في كل مرة",
        textAr: "لا تُعتمد سلفة جديدة ما دامت سلفة سابقة غير مسدَّدة، إلا في الحالات التي توافق عليها الشركة وفق تقديرها المطلق.",
      },
      {
        en: "Final Settlement",
        text: "Should employment end before the advance is fully repaid, any outstanding balance will be deducted in full from the employee\u2019s final settlement.",
        ar: "التسوية النهائية",
        textAr: "إذا انتهت الخدمة قبل سداد السلفة بالكامل، يُخصم أي رصيد متبقٍّ كاملاً من مستحقات التسوية النهائية للموظف.",
      },
    ],
    acknowledgement:
      "By signing below, the Employee confirms that the information provided above is accurate and authorizes the Company to deduct the amount from monthly salary until the advance is fully repaid.",
    acknowledgementAr:
      "بالتوقيع أدناه، يؤكد الموظف أن المعلومات الواردة أعلاه صحيحة، ويفوّض الشركة بخصم المبلغ من راتبه الشهري حتى سداد السلفة بالكامل.",
  },
};

function FormSection({ en, ar, children }) {
  return (
    <section className="doc-form-section">
      <div className="doc-form-bar">
        <span>{en}</span>
        <span dir="rtl" lang="ar">
          {ar}
        </span>
      </div>
      {children}
    </section>
  );
}

function FormRow({ en, ar, children }) {
  return (
    <tr>
      <td className="doc-label">{en}</td>
      <td>{children}</td>
      <td className="doc-ar" dir="rtl" lang="ar">
        {ar}
      </td>
    </tr>
  );
}

function FormSignature({ en, ar, name }) {
  return (
    <div className="doc-form-signer">
      <div className="doc-form-sign-label">
        <span>{en}</span>
        <span dir="rtl" lang="ar">
          {ar}
        </span>
      </div>
      <div className="doc-form-sign-space" />
      <div className="doc-sign-line" />
      <div className="doc-form-sign-name">{name || "\u00a0"}</div>
      <div className="doc-form-date">
        <span>Date</span>
        <span className="doc-form-date-line" />
        <span dir="rtl" lang="ar">
          التاريخ
        </span>
      </div>
    </div>
  );
}

/** The salary advance request form: the employee's declaration, to sign. */
function SalaryAdvance({ letter }) {
  const { data } = letter;
  const { company, employee, advance } = data;
  const wording = ADVANCE_FORM[data.form] || ADVANCE_FORM[1];
  const position = [employee.team, employee.job_title].filter(Boolean).join(" / ");
  const currencyAr = CURRENCY_AR[data.currency] || data.currency;
  return (
    <Sheet company={company} className="doc-sheet--form">
      <div className="doc-form-meta">
        <span>
          Doc Ref: <strong>{letter.ref_no}</strong>
        </span>
        <span>Issued by: {company.legal_name} &mdash; HR &amp; Operations</span>
      </div>
      <h1 className="doc-form-title">
        <span>
          Salary Advance Request Form <span className="doc-form-title-sub">&mdash; Employee Declaration</span>
        </span>
        <span dir="rtl" lang="ar">
          طلب سلفة على الراتب &mdash; إقرار الموظف
        </span>
      </h1>

      <FormSection en="Employee Details" ar="بيانات الموظف">
        <table className="doc-table doc-table--boxed doc-form-table">
          <tbody>
            <FormRow en="Employer" ar="صاحب العمل">
              {company.legal_name}
              {company.legal_name_ar ? (
                <div className="doc-form-value-ar" dir="rtl" lang="ar">
                  {company.legal_name_ar}
                </div>
              ) : null}
            </FormRow>
            <FormRow en="Employee name" ar="اسم الموظف">
              {employee.name}
              {employee.name_ar ? (
                <div className="doc-form-value-ar" dir="rtl" lang="ar">
                  {employee.name_ar}
                </div>
              ) : null}
            </FormRow>
            <FormRow en="Employee ID" ar="رقم الموظف">
              {employee.staff_no}
            </FormRow>
            <FormRow en="Department / Position" ar="القسم / المسمى الوظيفي">
              {position}
              {employee.job_title_ar ? (
                <div className="doc-form-value-ar" dir="rtl" lang="ar">
                  {employee.job_title_ar}
                </div>
              ) : null}
            </FormRow>
          </tbody>
        </table>
      </FormSection>

      <FormSection en="Advance Request Details" ar="تفاصيل طلب السلفة">
        <table className="doc-table doc-table--boxed doc-form-table">
          <tbody>
            <FormRow en={`Amount requested (${data.currency})`} ar={`المبلغ المطلوب (${currencyAr})`}>
              <strong>{amount(advance.amount)}</strong>
            </FormRow>
            <FormRow en="Date of request" ar="تاريخ الطلب">
              {slashDate(advance.requested_on)}
            </FormRow>
          </tbody>
        </table>
      </FormSection>

      <FormSection en="Terms & Conditions of the Advance" ar="شروط وأحكام السلفة">
        <table className="doc-table doc-table--boxed doc-terms">
          <tbody>
            {wording.terms.map((term, index) => (
              <tr key={term.en}>
                <td>
                  <strong>
                    {index + 1}. {term.en}
                  </strong>
                  {term.text}
                </td>
                <td className="doc-terms-ar" dir="rtl" lang="ar">
                  <strong>
                    {arNumber(index + 1)}. {term.ar}
                  </strong>
                  {term.textAr}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </FormSection>

      <FormSection en="Acknowledgement" ar="إقرار">
        <div className="doc-form-ack">
          <p>{wording.acknowledgement}</p>
          <p dir="rtl" lang="ar">
            {wording.acknowledgementAr}
          </p>
        </div>
      </FormSection>

      <div className="doc-form-sign">
        <FormSignature en="Employee Signature" ar="توقيع الموظف" name={employee.name} />
        <FormSignature en="Authorized Approval" ar="الموافقة المعتمدة" />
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
