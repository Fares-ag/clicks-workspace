/// Paths match the admin website, so a link means the same in both.
class Routes {
  Routes._();

  static const splash = '/';
  static const login = '/login';

  /// "Which country?" for a login that works in several countries.
  /// Arguments `{'switching': true}` when opened from inside the app.
  static const chooseCountry = '/choose-country';

  static const sos = '/sos';
  static const serviceRequests = '/service-requests';
  static const jobs = '/jobs';
  static const jobNew = '/jobs/new';
  static const leads = '/leads';
  static const leadNew = '/leads/new';
  static const liveMap = '/live-map';

  /// Every page that is not a tab, with the profile and Logout (the app's
  /// own page: the website has its sidebar instead).
  static const more = '/more';

  /// Where the app opens after sign-in.
  static const home = sos;

  static String jobDetailPath(String id) => '/jobs/$id';
  static String jobEditPath(String id) => '/jobs/$id/edit';
  static String leadDetailPath(String id) => '/leads/$id';
  static String leadEditPath(String id) => '/leads/$id/edit';
  static String leadConvertPath(String id) => '/leads/$id/convert';
}
