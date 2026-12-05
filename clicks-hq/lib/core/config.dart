/// Where the app points. Everything can be changed at build time with
/// --dart-define, so a test build can read a local or demo server.
class Config {
  Config._();

  static const appName = 'QTree HQ';

  /// The live admin API, the same one super.clicks.qa reads.
  static const apiBase = String.fromEnvironment('API_BASE_URL', defaultValue: 'https://clicks-admin-api-production.up.railway.app/api');

  static const headOfficeWebsite = String.fromEnvironment('HQ_WEBSITE', defaultValue: 'https://super.clicks.qa');
  static const countryAdminWebsite = String.fromEnvironment('ADMIN_WEBSITE', defaultValue: 'https://admin.clicks.qa');

  /// Google Maps needs a key in the Android build (MAPS_API_KEY in
  /// android/local.properties). Without one the app draws its own plain map.
  static const mapsEnabled = bool.fromEnvironment('MAPS_ENABLED', defaultValue: false);

  /// Firebase for pushes. Left empty, the app runs without pushes.
  static const fbApiKey = String.fromEnvironment('FB_API_KEY');
  static const fbAppId = String.fromEnvironment('FB_APP_ID');
  static const fbSenderId = String.fromEnvironment('FB_SENDER_ID');
  static const fbProjectId = String.fromEnvironment('FB_PROJECT_ID');
  static bool get pushConfigured => fbApiKey.isNotEmpty && fbAppId.isNotEmpty && fbSenderId.isNotEmpty && fbProjectId.isNotEmpty;

  /// Lock again after this long in the background.
  static const lockAfter = Duration(minutes: 5);

  static const appVersion = '1.0.0';
}
