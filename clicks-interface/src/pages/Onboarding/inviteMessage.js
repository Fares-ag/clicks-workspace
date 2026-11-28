/**
 * The invite a specialist sends after creating the account. The customer
 * taps "Sign in" and enters their number: the code sent to their phone is
 * what hands the prepared account over to them (owner, 27 Nov 2026: the
 * message says sign in, not sign up). Signing in with a code needs customer
 * app 1.3.0 or later; an older app asks for a password the customer does
 * not have.
 */

export const CUSTOMER_APP_LINK =
  import.meta.env.VITE_CUSTOMER_APP_LINK ||
  "https://play.google.com/store/apps/details?id=com.roya.clicks_user";

const ARABIC_DIGITS = "٠١٢٣٤٥٦٧٨٩";

function arabicDigits(text) {
  return String(text).replace(/\d/g, (d) => ARABIC_DIGITS[Number(d)]);
}

/** "+97455512345" -> "5551 2345" for a Qatar number, otherwise unchanged. */
export function readablePhone(phone) {
  const digits = String(phone || "").replace(/\D/g, "");
  if (digits.startsWith("974") && digits.length === 11) {
    return `${digits.slice(3, 7)} ${digits.slice(7)}`;
  }
  return String(phone || "");
}

export function inviteMessage({ firstName, phone, language = "en" }) {
  const number = readablePhone(phone);
  if (language === "ar") {
    return [
      `مرحباً ${firstName}، معكم سند.`,
      "حسابكم في تطبيق سند جاهز.",
      `حمّلوا التطبيق، اختاروا «تسجيل الدخول» وأدخلوا رقمكم ${arabicDigits(number)}. سيصلكم رمز تحقق برسالة نصية لإتمام الدخول.`,
      CUSTOMER_APP_LINK,
    ].join("\n");
  }
  return [
    `Hello ${firstName}, this is Sanad RSA.`,
    "Your Sanad account is ready.",
    `Download the app, tap Sign in and enter your number ${number}. You will get a code by text message to finish signing in.`,
    CUSTOMER_APP_LINK,
  ].join("\n");
}

/** "Saturday 28 November at 12:40 PM", or in Arabic with Arabic digits. */
function visitTime(value, language) {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) return "";
  if (language === "ar") {
    const day = date.toLocaleDateString("ar-u-nu-arab", { weekday: "long", day: "numeric", month: "long" });
    const time = date.toLocaleTimeString("ar-u-nu-arab", { hour: "numeric", minute: "2-digit" });
    return `${day} الساعة ${time}`;
  }
  const day = date.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
  const time = date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  return `${day} at ${time}`;
}

/**
 * A message to a customer who is already in the app (no invite): a reminder
 * of a booked free inspection, a nudge to confirm one that was offered, or
 * just the greeting for staff to finish. Staff can change it before sending.
 */
export function customerMessage({ firstName, language = "en", inspection = null }) {
  const status = inspection?.status;
  const when = visitTime(inspection?.booking?.scheduled_for || inspection?.proposed_for, language);
  const place = inspection?.booking?.address || "";
  if (language === "ar") {
    const lines = [`مرحباً ${firstName}، معكم سند.`];
    if (status === "confirmed" && when) {
      lines.push(`نذكّركم بموعد الفحص المجاني لسيارتكم يوم ${when}${place ? ` في ${place}` : ""}.`);
      lines.push("إذا احتجتم موعداً آخر يمكنكم تغييره من تطبيق سند أو الرد على هذه الرسالة.");
    } else if ((status === "proposed" || status === "time_requested") && when) {
      lines.push(`عرضنا عليكم فحصاً مجانياً لسيارتكم يوم ${when}.`);
      lines.push("يرجى تأكيده من تطبيق سند، أو الرد بالموعد المناسب لكم.");
    } else {
      lines.push("");
    }
    return lines.join("\n");
  }
  const lines = [`Hello ${firstName}, this is Sanad RSA.`];
  if (status === "confirmed" && when) {
    lines.push(`A reminder of your free car inspection on ${when}${place ? ` in ${place}` : ""}.`);
    lines.push("If you need another time, you can change it in the Sanad app or reply to this message.");
  } else if ((status === "proposed" || status === "time_requested") && when) {
    lines.push(`We have offered you a free car inspection on ${when}.`);
    lines.push("Please confirm it in the Sanad app, or reply with a time that suits you.");
  } else {
    lines.push("");
  }
  return lines.join("\n");
}

export function whatsappLink(phone, text) {
  const digits = String(phone || "").replace(/\D/g, "");
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}
