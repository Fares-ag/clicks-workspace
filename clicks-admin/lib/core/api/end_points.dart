import '../config/app_config.dart';

class EndPoints {
  static String get baseUrl => '${AppConfig.apiBaseUrl}/api';

  // Auth
  static const String login = '/auth/login';
  static const String refreshToken = '/auth/refresh-token';
  static const String me = '/auth/me';
  static const String fcmToken = '/auth/fcm-token';
  static const String forgotPassword = '/auth/forgot-password';

  // SOS
  static const String sos = '/sos';
  static String sosOne(String id) => '/sos/$id';
  static String sosClaim(String id) => '/sos/$id/claim';
  static String sosClaimRenew(String id) => '/sos/$id/claim/renew';
  static String sosRelease(String id) => '/sos/$id/release';
  static String sosTakeover(String id) => '/sos/$id/takeover';
  static String sosClose(String id) => '/sos/$id/close';
  static String sosSchedule(String id) => '/sos/$id/schedule';
  static const String sosClaimNext = '/sos/claim-next';

  // Bookings (service requests)
  static const String serviceRequests = '/service-requests';
  static String serviceRequest(String id) => '/service-requests/$id';
  static String serviceRequestDecline(String id) =>
      '/service-requests/$id/decline';
  static String leadByServiceRequest(String id) =>
      '/leads/by-service-request/$id';
  static String offerOpenLead(String offerId) =>
      '/service-requests/offers/$offerId/open-lead';

  // Leads
  static const String leads = '/leads';
  static String lead(String id) => '/leads/$id';
  static String leadLost(String id) => '/leads/$id/lost';
  static String leadConvert(String id) => '/leads/$id/convert';

  // Jobs
  static const String jobs = '/jobs';
  static String job(String id) => '/jobs/$id';
  static String jobCancel(String id) => '/jobs/$id/cancel';
  static String jobHold(String id) => '/jobs/$id/hold';
  static String jobResume(String id) => '/jobs/$id/resume';
  static String jobGarage(String id) => '/jobs/$id/garage';
  static String jobGarageReady(String id) => '/jobs/$id/garage/ready';
  static String jobComplete(String id) => '/jobs/$id/complete';
  static String jobReassign(String id) => '/jobs/$id/reassign';
  static String jobHoldRequestApprove(String id) =>
      '/jobs/$id/hold-request/approve';
  static String jobHoldRequestReject(String id) =>
      '/jobs/$id/hold-request/reject';
  static String jobInspectionFeeWaive(String id) =>
      '/jobs/$id/inspection-fee/waive';
  static const String inspectionFeeSetting = '/jobs/inspection-fee/setting';
  static const String resolveLocation = '/jobs/resolve-location';

  // Technicians
  static const String assignmentRoster = '/technicians/assignment-roster';
  static const String techniciansLiveMap = '/technicians/live-map';

  // Lookups
  static const String sources = '/sources';
  static const String vehicleMakes = '/vehicle-makes';
  static const String vehicleModels = '/vehicle-models';
}
