/**
 * The invite a specialist sends after creating the account. The customer must
 * use "Sign up" (not "Sign in"): the code sent to their phone is what hands
 * the prepared account over to them, and they choose their own password.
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
      `حمّلوا التطبيق، اختاروا «إنشاء حساب» وأدخلوا رقمكم ${arabicDigits(number)}. سيصلكم رمز تحقق، ثم تختارون كلمة المرور الخاصة بكم.`,
      CUSTOMER_APP_LINK,
    ].join("\n");
  }
  return [
    `Hello ${firstName}, this is Sanad RSA.`,
    "Your Sanad account is ready.",
    `Download the app, tap Sign up and enter your number ${number}. You will get a code by text message, then you choose your own password.`,
    CUSTOMER_APP_LINK,
  ].join("\n");
}

export function whatsappLink(phone, text) {
  const digits = String(phone || "").replace(/\D/g, "");
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}
