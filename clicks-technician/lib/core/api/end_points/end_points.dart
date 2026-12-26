import '../../config/app_config.dart';

class EndPoints {
  static String get baseUrl => AppConfig.apiBaseUrl;

  //! Auth
  static const String login = "/api/technicians/login";
  static const String forgotPassword = "/api/technicians/forgot-password";
  static const String verifyResetOtp = "/api/technicians/verify-reset-otp";
  static const String resetPassword = "/api/technicians/reset-password";

  //! Registration / OTP
  static const String register = "/api/technicians/register";
  static const String sendOtp = "/api/technicians/otp/send";
  static const String verifyOtp = "/api/technicians/otp/verify";
  static const String applicationStatus = "/api/technicians/application-status";

  //! Profile / dashboard
  static const String profile = "/api/technicians/profile";
  static const String vehicle = "/api/technicians/vehicle";
  static const String vehicleMakes = "/api/vehicles/makes";
  static String vehicleModels(String makeId) =>
      "/api/vehicles/models?makeId=$makeId";
  static const String dashboard = "/api/technicians/dashboard";
  static const String deleteAccount = "/api/technicians/delete";

  //! Status (Online / Offline)
  static const String status = "/api/technicians/status";

  //! Background location heartbeat (REST — always sent even when socket is down)
  static const String location = "/api/technicians/location";

  //! App lifecycle (background / foreground) so logs can tell force-quit from pause
  static const String lifecycle = "/api/technicians/lifecycle";

  //! Jobs (technician-scoped)
  static const String technicianJobs = "/api/technicians/jobs";
  static const String createTechnicianJob = "/api/technicians/jobs";
  static String acceptJob(String id) => "/api/technicians/jobs/$id/accept";
  /// The customer's number for a job, written to Technician Logs on each call.
  static String revealCustomerPhone(String id) =>
      "/api/technicians/jobs/$id/reveal-phone";
  static const String fcmToken = "/api/technicians/fcm-token";
  static const String homeHero = "/api/technicians/home-hero";
  static const String createSubscription = "/api/technicians/subscriptions";

  //! Jobs (shared job resource) — REST fallbacks when socket is down
  static String jobById(String id) => "/api/jobs/$id";
  static String jobActivityDetail(String id) => "/api/jobs/$id/activity-detail";
  static String updateJobStatus(String id) => "/api/jobs/$id/status";
  static String updateJobDetails(String id) => "/api/jobs/$id/details";
  static String uploadSignature(String id) => "/api/jobs/$id/signature";
  static String markArrived(String id) => "/api/jobs/$id/arrive";
  static String startJob(String id) => "/api/jobs/$id/start";
  static String completeJob(String id) => "/api/jobs/$id/complete";
  static String cancelJob(String id) => "/api/jobs/$id/cancel";
  static String confirmPayment(String id) => "/api/jobs/$id/payment";
  static String requestHold(String id) => "/api/jobs/$id/hold-request";
  static String resumeJob(String id) => "/api/jobs/$id/resume";
  static String addRepair(String id) => "/api/jobs/$id/repairs";
  static String jobTotal(String id) => "/api/jobs/$id/total";
  static String receiptByJob(String id) => "/api/receipts/job/$id";

  //! Session resume
  static const String technicianSession = "/api/jobs/technician/session";
  static const String technicianActiveJob = "/api/jobs/technician/active";

  //! Public content (no auth)
  static const String faqs = "/api/content/faqs";
  static const String privacyPolicy = "/api/content/privacy-policy";
  static const String termsConditions = "/api/content/terms-and-conditions";

  //! Maps proxy (server-side Google Directions / Geocoding)
  static const String mapsDirections = "/api/maps/directions";
  static const String mapsGeocode = "/api/maps/geocode";

  //! Money requests: purchase money asked from finance (sent by Fawran).
  static const String moneyRequests = "/api/technicians/money-requests";
  static const String moneyRequestVendors =
      "/api/technicians/money-requests/vendors";
  static String moneyRequest(String id) => "/api/technicians/money-requests/$id";
  static String moneyRequestPhoto(String id) =>
      "/api/technicians/money-requests/$id/photo";
  static String cancelMoneyRequest(String id) =>
      "/api/technicians/money-requests/$id/cancel";

  //! Job papers: photos of a completed job's papers, sent to finance.
  static const String papersSummary = "/api/technicians/papers/summary";
  static const String papersJobs = "/api/technicians/papers/jobs";
  static String papersJob(String id) => "/api/technicians/papers/jobs/$id";
  static const String papersPhotos = "/api/technicians/papers/photos";
  static String papersPhoto(String clientId) =>
      "/api/technicians/papers/photos/$clientId";
  static const String papersVanReceipts =
      "/api/technicians/papers/van-receipts";
  static String papersVanReceiptPhoto(String id) =>
      "/api/technicians/papers/van-receipts/$id/photo";
  static const String papersQuestions = "/api/technicians/papers/questions";
  static String papersQuestion(int number) =>
      "/api/technicians/papers/questions/$number";

  //! Salary advance (Earnings)
  static const String salaryAdvance = "/api/technicians/salary-advance";
  static String cancelSalaryAdvance(String id) =>
      "/api/technicians/salary-advance/$id/cancel";
  static String salaryAdvanceForm(String id) =>
      "/api/technicians/salary-advance/$id/form";

  //! Package sales (Settings > Sell a package)
  static const String packageSales = "/api/technicians/package-sales";
  static const String packageSalesSummary =
      "/api/technicians/package-sales/summary";
  static const String packageSaleCustomer =
      "/api/technicians/package-sales/customer";
  static const String packageSaleCustomers =
      "/api/technicians/package-sales/customers";
  static String packageSaleCustomerCars(String customerId) =>
      "/api/technicians/package-sales/customers/$customerId/vehicles";
  static const String packageSalePlans = "/api/technicians/package-sales/plans";
  static String packageSale(String id) => "/api/technicians/package-sales/$id";
  static String packageSaleCancel(String id) =>
      "/api/technicians/package-sales/$id/cancel";

  //! Notifications (thin technician stubs)
  static const String technicianNotifications = "/api/notifications/technician";
  static const String technicianNotificationsUnread =
      "/api/notifications/technician/unread-count";
  static const String technicianNotificationsMarkRead =
      "/api/notifications/technician/mark-all-read";
}
