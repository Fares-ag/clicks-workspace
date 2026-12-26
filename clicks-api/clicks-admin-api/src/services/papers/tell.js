/**
 * Tells a technician about their papers or their salary advance: a row in
 * the app's Notifications, then the live event and the push through the
 * technician API (outbox: it never fails finance's action).
 *
 * Both languages go with every message, so an app in Arabic shows Arabic.
 */
const { Notification } = require("../../../../clicks-shared/models");
const { currentCountryCode, currentCurrency } = require("../../../../clicks-shared/utils/countryContext");
const { captureHandledError } = require("../../../../clicks-shared/middleware/sentry");
const { postToTechApi } = require("../../utils/techApiNotify");

const arabicDigits = (value) => String(value).replace(/\d/g, (d) => "٠١٢٣٤٥٦٧٨٩"[Number(d)]);

const CURRENCY_AR = { QAR: "ر.ق", EGP: "ج.م", AED: "د.إ" };
function amountText(value) {
  const currency = currentCurrency("QAR");
  const number = Number(value) || 0;
  const plain = Number.isInteger(number) ? number.toLocaleString("en-US") : number.toFixed(2);
  return { en: `${currency} ${plain}`, ar: `${arabicDigits(plain).replace(/,/g, "٬").replace(/\./g, "٫")} ${CURRENCY_AR[currency] || currency}` };
}

const PAPER_WORDS = {
  job_card: { en: "job card", ar: "بطاقة العمل" },
  invoice: { en: "invoice", ar: "الفاتورة" },
  card_slip: { en: "card slip", ar: "إيصال البطاقة" },
  fawran_shot: { en: "Fawran screenshot", ar: "صورة تحويل فورا" },
  receipt: { en: "receipt", ar: "الإيصال" },
};
const REASON_WORDS = {
  not_clear: { en: "It is not clear.", ar: "الصورة غير واضحة." },
  cut_off: { en: "Part of the page is cut.", ar: "جزء من الصفحة غير ظاهر." },
  wrong_paper: { en: "It is the wrong paper.", ar: "هذه ورقة أخرى." },
  not_filled_in: { en: "Something is not filled in.", ar: "هناك خانة غير معبأة." },
  same_receipt: { en: "This receipt was used before.", ar: "هذا الإيصال مستخدم من قبل." },
  wrong_total: { en: "The total is not right.", ar: "المبلغ غير صحيح." },
  other: { en: "", ar: "" },
};

async function tell({ technicianId, type, event, title, body, titleAr, bodyAr, data = {}, req = null }) {
  const payload = { ...data, title_ar: titleAr, body_ar: bodyAr };
  try {
    await Notification.create({
      countryCode: currentCountryCode() || "QA",
      audience: "technician",
      technician_id: technicianId,
      type,
      title,
      body: body.slice(0, 500),
      data: payload,
      read: false,
    });
  } catch (err) {
    captureHandledError(err, req);
  }
  await postToTechApi("/api/technicians/internal/notice", {
    technician_id: String(technicianId),
    type,
    event,
    title,
    body: body.slice(0, 300),
    title_ar: titleAr,
    body_ar: bodyAr.slice(0, 300),
    data,
  });
}

/** "Job 4821: please take the job card photo again. It is not clear." */
async function tellSentBack({ technicianId, jobId, reference, what, note = "", req }) {
  const [first] = what;
  const paper = PAPER_WORDS[first.what] || PAPER_WORDS.receipt;
  const reason = REASON_WORDS[first.reason] || REASON_WORDS.other;
  const more = what.length > 1 ? { en: ` And ${what.length - 1} more.` , ar: ` و${arabicDigits(what.length - 1)} غيرها.` } : { en: "", ar: "" };
  await tell({
    technicianId,
    type: "job_papers",
    event: "jobPapersUpdated",
    title: "Please take a photo again",
    body: `Job ${reference}: please take the ${paper.en} photo again. ${reason.en || note}${more.en}`.trim(),
    titleAr: "صوّر الورقة مرة أخرى",
    bodyAr: `المهمة ${arabicDigits(reference)}: يرجى تصوير ${paper.ar} مرة أخرى. ${reason.ar || note}${more.ar}`.trim(),
    data: { job_id: String(jobId), status: "sent_back" },
    req,
  });
}

async function tellVanReceiptBack({ technicianId, receiptId, total, reason, note = "", req }) {
  const amount = amountText(total);
  const why = REASON_WORDS[reason] || REASON_WORDS.other;
  await tell({
    technicianId,
    type: "job_papers",
    event: "jobPapersUpdated",
    title: "Please take a photo again",
    body: `Van receipt ${amount.en}: please take the photo again. ${why.en || note}`.trim(),
    titleAr: "صوّر الورقة مرة أخرى",
    bodyAr: `إيصال الفان ${amount.ar}: يرجى تصويره مرة أخرى. ${why.ar || note}`.trim(),
    data: { van_receipt_id: String(receiptId), status: "sent_back" },
    req,
  });
}

/** One reminder, for one job or for all of them together. */
async function tellReminder({ technicianId, count, reference = "", jobId = null, req }) {
  const one = count === 1 && reference;
  await tell({
    technicianId,
    type: "job_papers",
    event: "jobPapersUpdated",
    title: one ? `Submit job ${reference}` : `${count} jobs to submit`,
    body: one
      ? "Finance is waiting for the photos of the papers."
      : "Finance is waiting for the photos of the papers. Please send them before your next settlement.",
    titleAr: one ? `أرسل أوراق المهمة ${arabicDigits(reference)}` : `مهام بانتظار الأوراق: ${arabicDigits(count)}`,
    bodyAr: one ? "المالية بانتظار صور الأوراق." : "المالية بانتظار صور الأوراق. يرجى إرسالها قبل التسوية القادمة.",
    data: { status: "reminder", ...(jobId ? { job_id: String(jobId) } : {}) },
    req,
  });
}

async function tellHandedIn({ technicianId, reference, jobId, req }) {
  await tell({
    technicianId,
    type: "job_papers",
    event: "jobPapersUpdated",
    title: `Job ${reference}: papers received`,
    body: "Finance has the papers. You do not need to send photos.",
    titleAr: `المهمة ${arabicDigits(reference)}: وصلت الأوراق`,
    bodyAr: "الأوراق عند المالية. لا حاجة لإرسال الصور.",
    data: { job_id: String(jobId), status: "handed_in" },
    req,
  });
}

async function tellSkippedNumber({ technicianId, number, req }) {
  await tell({
    technicianId,
    type: "job_papers",
    event: "jobPapersUpdated",
    title: `What happened to job card ${number}?`,
    body: "This number never came in. Tap to answer.",
    titleAr: `ماذا حدث لبطاقة العمل ${arabicDigits(number)}؟`,
    bodyAr: "هذا الرقم لم يصل. اضغط للإجابة.",
    data: { status: "question", number: String(number) },
    req,
  });
}

/** QAR 300 comes off your next money request: one 80Ah battery is missing. */
async function tellMissingBattery({ technicianId, value, size, quantity, req }) {
  const amount = amountText(value);
  await tell({
    technicianId,
    type: "job_papers",
    event: "jobPapersUpdated",
    title: "A battery is missing from your van",
    body: `${amount.en} comes off your next money request: ${quantity === 1 ? `one ${size} battery is` : `${quantity} ${size} batteries are`} missing.`,
    titleAr: "بطارية ناقصة من الفان",
    bodyAr: `سيُخصم ${amount.ar} من طلب المال القادم: ${quantity === 1 ? "بطارية واحدة ناقصة" : `بطاريات ناقصة: ${arabicDigits(quantity)}`} (${arabicDigits(size)}).`,
    data: { status: "missing_battery" },
    req,
  });
}

const HOW = {
  fawran: { en: "by Fawran", ar: "عبر فورا" },
  bank_transfer: { en: "by bank transfer", ar: "بتحويل بنكي" },
  cash: { en: "in cash", ar: "نقدًا" },
};

/** An advance asked for in the app: approved, refused, or the money sent. */
async function tellTechnicianAboutAdvance(advance, req, { paid = false } = {}) {
  if (!advance.technician) return;
  const asked = amountText(advance.amount);
  const got = amountText(advance.approvedAmount);
  let words;
  if (paid) {
    const how = HOW[advance.paid?.method] || HOW.fawran;
    words = {
      title: "Money sent",
      body: `We sent you ${got.en} ${how.en} (salary advance).`,
      titleAr: "أُرسل المال",
      bodyAr: `أرسلنا لك ${got.ar} ${how.ar} (سلفة على الراتب).`,
    };
  } else if (advance.status === "approved") {
    const less = advance.approvedAmount < advance.amount;
    words = {
      title: "Salary advance approved",
      body: less ? `You asked for ${asked.en}. You get ${got.en}.` : `You get ${got.en}. Finance will send you the money.`,
      titleAr: "تمت الموافقة على السلفة",
      bodyAr: less ? `طلبت ${asked.ar}، وستحصل على ${got.ar}.` : `ستحصل على ${got.ar}. سترسل المالية المبلغ إليك.`,
    };
  } else if (advance.status === "refused") {
    words = {
      title: "Salary advance not approved",
      body: advance.decisionNote || "Speak to HR if you have questions.",
      titleAr: "لم تتم الموافقة على السلفة",
      bodyAr: advance.decisionNote || "تحدث مع الموارد البشرية إذا كان لديك سؤال.",
    };
  } else return;
  await tell({
    technicianId: advance.technician,
    type: "salary_advance",
    event: "salaryAdvanceUpdated",
    ...words,
    data: { advance_id: String(advance._id), status: paid ? "paid" : advance.status },
    req,
  });
}

module.exports = {
  amountText,
  tellSentBack,
  tellVanReceiptBack,
  tellReminder,
  tellHandedIn,
  tellSkippedNumber,
  tellMissingBattery,
  tellTechnicianAboutAdvance,
};
