import '../config/app_config.dart';

class EndPoints {
  static String get baseUrl => AppConfig.apiBaseUrl;

  //! Auth End Points
  static const String login = "/api/customers/login";
  // Sign in with a code by text message.
  static const String loginCodeSend = "/api/customers/login/otp/send";
  static const String loginCodeVerify = "/api/customers/login/otp/verify";
  static const String register = "/api/customers/register";
  // Sign up with only a phone number and the code.
  static const String quickRegister = "/api/customers/register/quick";
  static const String getProfile = "/api/customers/profile";
  static const String getMakes = "/api/vehicles/makes";
  static const String getModels = "/api/vehicles/models";
  static const String vehicles = "/api/vehicles";
  static const String deleteAccount = "/api/customers/delete";

  static const String forgetPassword = "/api/customers/forgot-password";
  static const String verifyResetOtp = "/api/customers/verify-reset-otp";
  static const String resetPassword = "/api/customers/reset-password";
  static const String changePassword = "/api/customers/update-password";
  static const String logout = "/api/customers/logout";
  static const String sendOtp = "/api/customers/otp/send";
  static const String verifyOtp = "/api/customers/otp/verify";
  static const String fcmToken = "/api/customers/fcm-token";
  static const String refreshToken = "/api/customers/token/refresh";
  static const String deleteCheck = "/api/customers/delete-check";
  static const String publicConfig = "/api/config/public";
  static String contactUsById(String id) => "/api/contact-us/$id";

  /// Tips/onboarding content not supported by API — ignore client-side
  static const String onBoarding = "/api/content/faqs";

  static const String contactUs = "/api/contact-us";
  static const String faqs = "/api/content/faqs";
  static const String termsConditions = "/api/content/terms-and-conditions";
  static const String privacyPolicy = "/api/content/privacy-policy";

  // Jobs
  static const String jobs = "/api/jobs";
  static String skipcashSession(String id) => "/api/jobs/$id/skipcash/session";
  static String skipcashStatus(String id) => "/api/jobs/$id/skipcash/status";
  static String inspectionFeeSession(String id) =>
      "/api/jobs/$id/inspection-fee/session";
  static String inspectionFeeStatus(String id) =>
      "/api/jobs/$id/inspection-fee/status";
  static String inspectionFeeReceiptDownload(String id) =>
      "/api/jobs/$id/inspection-fee/receipt/download";

  static const String launchFlags = "/api/launch-flags";
  static const String paymentCards = "/api/payment-cards";
  static String paymentCard(String id) => "/api/payment-cards/$id";
  static const String membershipPlans = "/api/membership/plans";
  static const String membershipMe = "/api/membership/me";
  static const String membershipCheckout = "/api/membership/checkout";
  static String membershipStatus(String id) => "/api/membership/$id/status";
  static String membershipCancel(String id) => "/api/membership/$id/cancel";

  // Service requests (non-SOS)
  static const String serviceRequests = "/api/service-requests";
  static const String serviceRequestsActive = "/api/service-requests/active";
  static String cancelServiceRequest(String id) =>
      "/api/service-requests/$id/cancel";
  static const String serviceRequestSlots = "/api/service-requests/slots";
  static String rescheduleServiceRequest(String id) =>
      "/api/service-requests/$id/reschedule";
  static String serviceRequestPhotos(String id) =>
      "/api/service-requests/$id/photos";
  // The free inspection staff offer a customer they brought into the app
  static const String freeInspection = "/api/free-inspection";
  static const String freeInspectionConfirm = "/api/free-inspection/confirm";
  static const String freeInspectionRequestTime =
      "/api/free-inspection/request-time";
  static String cancelJobByCustomer(String id) =>
      "/api/jobs/$id/cancel-customer";

  /// The customer sends an SOS over plain HTTP, when the socket is down.
  static const String createSos = "/api/sos";

  /// The customer cancels an SOS over plain HTTP, when the socket is down.
  static String cancelSos(String id) => "/api/sos/$id/cancel";

  static const String notifications = "/api/notifications/customer";
  static const String notificationsUnreadCount =
      "/api/notifications/customer/unread-count";
  static const String notificationsMarkAllRead =
      "/api/notifications/customer/mark-all-read";

  static String payCash(String jobId) => "/api/jobs/$jobId/pay-cash";
  static String receiptDownload(String receiptId) =>
      "/api/receipts/$receiptId/download";
  static String jobReceiptDownload(String jobId) =>
      "/api/receipts/job/$jobId/download";
}
