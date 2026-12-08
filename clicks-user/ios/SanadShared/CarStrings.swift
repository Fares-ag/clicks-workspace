import Foundation

/// Words on the car widget, the Live Activity and the control. They follow
/// the language the customer chose in the app (as the watch does), not the
/// phone's, and Arabic shows Arabic digits.
struct CarStrings {
  let arabic: Bool

  init(language: String = SharedStore.language) {
    arabic = language.lowercased().hasPrefix("ar")
  }

  var locale: Locale { Locale(identifier: arabic ? "ar" : "en") }
  var layoutRightToLeft: Bool { arabic }

  private func t(_ en: String, _ ar: String) -> String { arabic ? ar : en }

  /// Western digits to Arabic-Indic digits in Arabic.
  func digits(_ text: String) -> String {
    guard arabic else { return text }
    let map: [Character: Character] = [
      "0": "٠", "1": "١", "2": "٢", "3": "٣", "4": "٤",
      "5": "٥", "6": "٦", "7": "٧", "8": "٨", "9": "٩",
    ]
    return String(text.map { map[$0] ?? $0 })
  }

  var brand: String { t("Sanad RSA", "سند") }
  var sos: String { "SOS" }
  var roadsideHelp: String { t("Roadside help", "مساعدة على الطريق") }
  var tapAgain: String { t("Tap again to send SOS", "اضغط مرة أخرى لإرسال الاستغاثة") }
  var sending: String { t("Sending…", "جارٍ الإرسال…") }
  var sosSent: String { t("SOS sent", "تم إرسال الاستغاثة") }
  var finding: String { t("Finding a technician", "نبحث عن فني") }
  var searching: String { t("Searching", "جارٍ البحث") }
  var safety: String { t("Hazard lights on. Stay somewhere safe.", "شغّل أضواء التحذير وابقَ في مكان آمن.") }
  var noGps: String { t("No GPS right now", "لا يوجد موقع حالياً") }
  var willCall: String { t("Sanad will call you.", "سيتصل بك سند.") }

  func onTheWay(_ name: String?) -> String {
    guard let name, !name.isEmpty else { return t("Technician on the way", "الفني في الطريق إليك") }
    return t("\(name) is on the way", "\(name) في الطريق إليك")
  }

  func arrived(_ name: String?) -> String {
    guard let name, !name.isEmpty else { return t("Technician has arrived", "وصل الفني") }
    return t("\(name) has arrived", "وصل \(name)")
  }

  /// The truck to look for: "Look for Toyota Hilux · 12345".
  func lookFor(_ vehicle: String) -> String { digits(t("Look for \(vehicle)", "ابحث عن \(vehicle)")) }

  /// "8 min" / "٨ د"
  func minutes(_ n: Int) -> String { digits(t("\(n) min", "\(n) د")) }
  var minuteUnit: String { t("min", "د") }

  var done: String { t("Done", "تمّ") }
  var doneDetail: String { t("Your job is complete", "اكتملت الخدمة") }
  var cancelled: String { t("Request cancelled", "أُلغي الطلب") }
  var closed: String { t("Request closed", "أُغلق الطلب") }
  var seeOnPhone: String { t("See Sanad on your iPhone", "تابع في سند على هاتفك") }
  var finishOnPhone: String { t("Finish on your iPhone when parked", "أكمل على هاتفك بعد التوقف") }
  var setUp: String { t("Set up SOS", "إعداد الاستغاثة") }
  var setUpDetail: String { t("Open Sanad on your iPhone and add your car.", "افتح سند على هاتفك وأضف سيارتك.") }
  var openSanad: String { t("Open Sanad on your iPhone", "افتح سند على هاتفك") }
  var notSent: String { t("SOS not sent", "لم تُرسل الاستغاثة") }
  func callSupport(_ phone: String) -> String { t("Call \(phone)", "اتصل على \(digits(phone))") }
  var noCar: String { t("No car selected", "لم تُحدَّد سيارة") }

  /// A Live Activity the server cannot reach (the customer never allowed
  /// it): say so instead of showing an old ETA.
  var notUpdating: String { t("Status not updating", "الحالة لا تتحدّث") }
  var openWhenParked: String { t("Open Sanad on your iPhone when parked", "افتح سند على هاتفك بعد التوقف") }

  /// The headline for a stage, never only a colour.
  func headline(_ s: StatusSnapshot) -> String {
    switch s.stage {
    case .finding: return sosSent
    case .onTheWay: return onTheWay(s.firstName)
    case .arrived: return arrived(s.firstName)
    case .done: return done
    case .cancelled: return cancelled
    case .closed: return closed
    case .actionNeeded: return finishOnPhone
    }
  }

  func detail(_ s: StatusSnapshot) -> String {
    switch s.stage {
    case .finding: return s.noGps ? "\(noGps) · \(willCall)" : finding
    case .onTheWay: return s.vehicle.map { digits($0) } ?? safety
    case .arrived: return s.vehicle.map(lookFor) ?? safety
    case .done: return doneDetail
    case .cancelled, .closed: return seeOnPhone
    case .actionNeeded: return brand
    }
  }
}
