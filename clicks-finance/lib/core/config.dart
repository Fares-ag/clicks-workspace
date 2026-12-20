/// Where the app points. Everything can be changed at build time with
/// --dart-define, so a test build can read a local or demo server.
class Config {
  Config._();

  static const appName = 'Sanad Finance';

  /// The live admin API: the finance website (finance.clicks.qa) reads the
  /// same one, under /api/finance.
  static const apiBase = String.fromEnvironment('API_BASE_URL', defaultValue: 'https://clicks-admin-api-production.up.railway.app/api');

  static const financeWebsite = String.fromEnvironment('FINANCE_WEBSITE', defaultValue: 'https://finance.clicks.qa');

  /// Firebase for alerts. Left empty, the app runs without alerts and says so
  /// under More. Built with --dart-define-from-file=firebase.env.json.
  static const fbApiKey = String.fromEnvironment('FB_API_KEY');
  static const fbAppId = String.fromEnvironment('FB_APP_ID');
  static const fbSenderId = String.fromEnvironment('FB_SENDER_ID');
  static const fbProjectId = String.fromEnvironment('FB_PROJECT_ID');
  static bool get pushConfigured => fbApiKey.isNotEmpty && fbAppId.isNotEmpty && fbSenderId.isNotEmpty && fbProjectId.isNotEmpty;

  /// Lock again after this long in the background.
  static const lockAfter = Duration(minutes: 5);

  /// The drawn design (10 Dec 2026): a 4-digit PIN.
  static const pinLength = 4;

  /// Wrong PINs in a row before the phone is signed out.
  static const pinTries = 5;

  static const appVersion = '1.0.2';
}
