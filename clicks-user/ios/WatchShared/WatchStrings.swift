import Foundation

/// Every line of wording, from the spec's `strings-en.xml` / `strings-ar.xml`
/// (keys kept, `%1$s` → `%@`). Chosen by the phone app's language, not the
/// watch's.
enum WatchStrings {
  static let en: [String: String] = [
    "app_name": "Sanad RSA",
    "tile_label": "Sanad SOS",
    "brand": "Sanad RSA",
    "hold_for_help": "Hold for help",
    "tap_for_help": "Tap for help",
    "keep_holding": "Keep holding",
    "locating_title": "Getting your location",
    "locating_body": "From the watch's GPS",
    "your_location": "Your location",
    "accurate_to": "Accurate to %@ m",
    "send_help_here": "Send help here",
    "fix_on_phone": "Fix on phone",
    "which_car": "Which car?",
    "skip_vehicle": "Skip",
    "sending": "Sending your request",
    "finding_title": "Finding a technician",
    "cancel": "Cancel",
    "your_technician": "Your technician",
    "on_the_way": "On the way",
    "min": "min",
    "coming_named": "%@ is coming to you",
    "coming": "Your technician is coming to you",
    "arrived_named": "%@ has arrived",
    "arrived": "Your technician has arrived",
    "at_your_location": "At your location",
    "in_progress_title": "Service in progress",
    "working_named": "%@ is working on your car",
    "working": "Your technician is working on your car",
    "on_hold_title": "Your job is paused",
    "on_hold_body": "We will update you as soon as it resumes.",
    "complete_title": "Service complete",
    "complete_body": "Thank you for using Sanad.",
    "done": "Done",
    "cancelled_title": "Request cancelled",
    "cancelled_body": "Hold the button again if you still need help.",
    "outside_title": "We don't cover this place yet",
    "outside_body": "Call us and we will help.",
    "call_sanad": "Call Sanad",
    "no_location_title": "Can't get your location",
    "no_location_body": "Move to open sky, or use the phone.",
    "try_again": "Try again",
    "location_off_title": "Location is off",
    "location_off_body": "Turn it on in the watch's settings.",
    "permission_title": "Allow location",
    "permission_body": "Sanad needs it to send help to you.",
    "allow": "Allow",
    "no_connection_title": "No connection",
    "no_connection_body": "The watch and the phone are both offline.",
    "pay_title": "Pay on your phone",
    "pay_body": "%@ inspection fee. Then we send your technician.",
    "open_on_phone": "Open on phone",
    "payment_due_title": "Payment due",
    "payment_due_body": "Finish your last payment on the phone.",
    "cancel_title": "Cancel the request?",
    "cancel_body": "We will stop looking for a technician.",
    "no": "No",
    "yes_cancel": "Yes, cancel",
    "cancel_failed_title": "Could not cancel",
    "cancel_failed_body": "A technician may already be on the way.",
    "opened_on_phone": "Opened on your phone",
    "phone_not_reached": "Phone not reached",
    "sign_in_title": "Sign in on your phone",
    "sign_in_body": "Open Sanad on your phone once, then come back.",
    "throttled_title": "Too many requests",
    "throttled_body": "Call us if you still need help.",
    "busy_title": "A request is already open",
    "busy_body": "Open it on your phone.",
    "failed_title": "Request not sent",
    "failed_body": "Try again, or call us.",
    "sos_off_title": "SOS is not available now",
    "sos_off_body": "Call us and we will help.",
    "call": "Call",
    "continue_on_iphone": "Continue on your iPhone",
    "cancelling": "Cancelling your request",
    "offline": "Offline",
  ]

  static let ar: [String: String] = [
    "app_name": "سند",
    "tile_label": "نجدة سند",
    "brand": "سند",
    "hold_for_help": "اضغط مطولًا للمساعدة",
    "tap_for_help": "اضغط لطلب المساعدة",
    "keep_holding": "استمر في الضغط",
    "locating_title": "جارٍ تحديد موقعك",
    "locating_body": "عبر GPS الساعة",
    "your_location": "موقعك",
    "accurate_to": "الدقة %@ م",
    "send_help_here": "أرسل إلى هنا",
    "fix_on_phone": "عدّل من الهاتف",
    "which_car": "أي سيارة؟",
    "skip_vehicle": "تخطي",
    "sending": "جارٍ إرسال طلبك",
    "finding_title": "جارٍ البحث عن فني",
    "cancel": "إلغاء",
    "your_technician": "الفني المكلّف بطلبك",
    "on_the_way": "في الطريق",
    "min": "دقيقة",
    "coming_named": "%@ في طريقه إليك",
    "coming": "الفني في طريقه إليك",
    "arrived_named": "وصل %@",
    "arrived": "وصل الفني",
    "at_your_location": "في موقعك",
    "in_progress_title": "الخدمة جارية",
    "working_named": "%@ يعمل على سيارتك",
    "working": "الفني يعمل على سيارتك",
    "on_hold_title": "طلبك متوقف مؤقتًا",
    "on_hold_body": "سنبلغك فور استئنافه.",
    "complete_title": "اكتملت الخدمة",
    "complete_body": "شكرًا لاستخدامك سند.",
    "done": "تم",
    "cancelled_title": "تم إلغاء الطلب",
    "cancelled_body": "اضغط الزر مطولًا مرة أخرى إذا احتجت المساعدة.",
    "outside_title": "لا نغطي هذا المكان بعد",
    "outside_body": "اتصل بنا وسنساعدك.",
    "call_sanad": "اتصل بسند",
    "no_location_title": "تعذّر تحديد موقعك",
    "no_location_body": "انتقل إلى مكان مكشوف أو استخدم الهاتف.",
    "try_again": "حاول مجددًا",
    "location_off_title": "خدمة الموقع متوقفة",
    "location_off_body": "شغّلها من إعدادات الساعة.",
    "permission_title": "اسمح بالموقع",
    "permission_body": "يحتاجه سند ليرسل المساعدة إليك.",
    "allow": "اسمح",
    "no_connection_title": "لا يوجد اتصال",
    "no_connection_body": "الساعة والهاتف غير متصلين بالإنترنت.",
    "pay_title": "ادفع من هاتفك",
    "pay_body": "رسوم الفحص %@. ثم نرسل الفني إليك.",
    "open_on_phone": "افتح على الهاتف",
    "payment_due_title": "دفعة مستحقة",
    "payment_due_body": "أكمل دفعتك الأخيرة من الهاتف.",
    "cancel_title": "إلغاء الطلب؟",
    "cancel_body": "سنتوقف عن البحث عن فني.",
    "no": "لا",
    "yes_cancel": "نعم، ألغِ",
    "cancel_failed_title": "تعذّر الإلغاء",
    "cancel_failed_body": "قد يكون الفني في طريقه إليك.",
    "opened_on_phone": "فُتح على هاتفك",
    "phone_not_reached": "تعذّر الوصول إلى الهاتف",
    "sign_in_title": "سجّل الدخول من هاتفك",
    "sign_in_body": "افتح سند على هاتفك مرة واحدة ثم عد.",
    "throttled_title": "طلبات كثيرة",
    "throttled_body": "اتصل بنا إذا ما زلت بحاجة إلى المساعدة.",
    "busy_title": "لديك طلب مفتوح",
    "busy_body": "افتحه من هاتفك.",
    "failed_title": "لم يُرسل الطلب",
    "failed_body": "حاول مجددًا أو اتصل بنا.",
    "sos_off_title": "خدمة النجدة غير متاحة الآن",
    "sos_off_body": "اتصل بنا وسنساعدك.",
    "call": "اتصال",
    "continue_on_iphone": "تابع على هاتفك iPhone",
    "cancelling": "جارٍ إلغاء طلبك",
    "offline": "غير متصل",
  ]
}

/// The app's language as the phone app last said (`en` / `ar`); until then,
/// the watch's own.
struct Lang: Equatable {
  let arabic: Bool

  init(code: String) {
    let c = code.isEmpty ? (Locale.preferredLanguages.first ?? "en") : code
    arabic = c.lowercased().hasPrefix("ar")
  }

  var code: String { arabic ? "ar" : "en" }
  var locale: Locale { Locale(identifier: arabic ? "ar@numbers=arab" : "en") }

  func s(_ key: String) -> String {
    (arabic ? WatchStrings.ar[key] : WatchStrings.en[key]) ?? WatchStrings.en[key] ?? key
  }

  func f(_ key: String, _ arg: String) -> String {
    s(key).replacingOccurrences(of: "%@", with: arg)
  }

  /// Arabic digits in Arabic (١٢), Latin otherwise.
  func num(_ value: Int) -> String {
    (arabic ? Self.arabicDigits : Self.latinDigits).string(from: NSNumber(value: value)) ?? "\(value)"
  }

  private static let arabicDigits = digits(Locale(identifier: "ar@numbers=arab"))
  private static let latinDigits = digits(Locale(identifier: "en"))

  private static func digits(_ locale: Locale) -> NumberFormatter {
    let formatter = NumberFormatter()
    formatter.locale = locale
    formatter.usesGroupingSeparator = false
    return formatter
  }
}
