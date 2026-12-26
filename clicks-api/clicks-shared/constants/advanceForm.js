/**
 * The wording of the salary advance request form. A new wording is a new
 * version; the wording a form was signed with is kept on the form itself, so
 * the app, the HR portal and finance all print the same words.
 *
 * Version 1 (HR portal, 14 Dec 2026) lives in clicks-hr-web (Letter.jsx).
 * Version 2: HR or finance approves, whoever is first (owner, Dec 2026).
 */
const ADVANCE_FORM_VERSION = 2;

const ADVANCE_FORM_WORDING = {
  terms: [
    {
      en: "Eligibility",
      text: "Salary advances are considered only for confirmed employees who have completed at least three months of continuous service.",
      ar: "الأهلية",
      textAr: "لا تُدرس طلبات السلفة على الراتب إلا للموظفين المثبَّتين الذين أتمّوا ثلاثة أشهر على الأقل من الخدمة المتواصلة.",
    },
    {
      en: "Maximum Advance Amount",
      text: "The advance granted may not exceed one month’s basic salary, and is subject to final approval by HR or Finance.",
      ar: "الحد الأقصى لمبلغ السلفة",
      textAr: "لا يجوز أن تتجاوز السلفة الممنوحة راتبَ شهرٍ أساسيٍّ واحد، وتخضع للموافقة النهائية من إدارة الموارد البشرية أو الإدارة المالية.",
    },
    {
      en: "Repayment via Salary Deduction",
      text: "The approved amount will be deducted directly from the employee’s monthly salary until it is fully repaid.",
      ar: "السداد بالخصم من الراتب",
      textAr: "يُخصم المبلغ المعتمد مباشرةً من الراتب الشهري للموظف حتى يتم سداده بالكامل.",
    },
    {
      en: "One Advance at a Time",
      text: "No new advance will be approved while a previous advance remains outstanding, except in cases approved at the Company’s sole discretion.",
      ar: "سلفة واحدة في كل مرة",
      textAr: "لا تُعتمد سلفة جديدة ما دامت سلفة سابقة غير مسدَّدة، إلا في الحالات التي توافق عليها الشركة وفق تقديرها المطلق.",
    },
    {
      en: "Final Settlement",
      text: "Should employment end before the advance is fully repaid, any outstanding balance will be deducted in full from the employee’s final settlement.",
      ar: "التسوية النهائية",
      textAr: "إذا انتهت الخدمة قبل سداد السلفة بالكامل، يُخصم أي رصيد متبقٍّ كاملاً من مستحقات التسوية النهائية للموظف.",
    },
  ],
  acknowledgement:
    "By signing below, the Employee confirms that the information provided above is accurate and authorizes the Company to deduct the amount from monthly salary until the advance is fully repaid.",
  acknowledgementAr:
    "بالتوقيع أدناه، يؤكد الموظف أن المعلومات الواردة أعلاه صحيحة، ويفوّض الشركة بخصم المبلغ من راتبه الشهري حتى سداد السلفة بالكامل.",
};

module.exports = { ADVANCE_FORM_VERSION, ADVANCE_FORM_WORDING };
