import React from "react";
import { Sheet, amount, slashDate } from "./Letterhead.jsx";

// The salary advance request form. The HR portal and the finance portal have
// the same file, so the form looks the same in both: change them together.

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

const longDay = (iso) => slashDate(String(iso || "").slice(0, 10));

/** One signer: signed in the app, approved in a portal, or a line to sign by hand. */
function FormSignature({ en, ar, name, image = "", day = "", stamp = null }) {
  return (
    <div className="doc-form-signer">
      <div className="doc-form-sign-label">
        <span>{en}</span>
        <span dir="rtl" lang="ar">
          {ar}
        </span>
      </div>
      <div className="doc-form-sign-space">
        {image ? <img className="doc-form-sign-image" src={image} alt={`Signature of ${name}`} /> : null}
        {stamp ? (
          <div className="doc-form-stamp">
            <strong>{stamp.en}</strong>
            <span dir="rtl" lang="ar">
              {stamp.ar}
            </span>
          </div>
        ) : null}
      </div>
      <div className="doc-sign-line" />
      <div className="doc-form-sign-name">{name || "\u00a0"}</div>
      <div className="doc-form-date">
        <span>Date</span>
        {day ? <strong>{day}</strong> : <span className="doc-form-date-line" />}
        <span dir="rtl" lang="ar">
          التاريخ
        </span>
      </div>
    </div>
  );
}

/** What HR or finance answered, for the form's second signature. */
function stampOf(approval, currency) {
  if (!approval) return null;
  if (approval.status === "approved") return { en: `Approved: ${currency} ${amount(approval.amount)}`, ar: "تمت الموافقة" };
  return { en: "Not approved", ar: "لم تتم الموافقة" };
}

/** The salary advance request form: the employee's declaration, to sign. */
export default function SalaryAdvanceForm({ letter }) {
  const { data } = letter;
  const { company, employee, advance } = data;
  // A form signed from version 2 on carries its own wording.
  const wording = data.wording || ADVANCE_FORM[1];
  const { signature, approval } = data;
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
        <FormSignature
          en="Employee Signature"
          ar="توقيع الموظف"
          name={employee.name}
          image={signature?.image || ""}
          day={signature?.signed_at ? longDay(signature.signed_at) : ""}
        />
        <FormSignature
          en="Authorized Approval"
          ar="الموافقة المعتمدة"
          name={approval ? [approval.name, approval.role].filter(Boolean).join(", ") : ""}
          day={approval?.on ? longDay(approval.on) : ""}
          stamp={stampOf(approval, data.currency)}
        />
      </div>
    </Sheet>
  );
}
