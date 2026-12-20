import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import 'app_root.dart';
import 'core/api/dio_helper.dart';
import 'core/config/app_config.dart';
import 'core/helper/app_navigator.dart';
import 'core/helper/cache_helper.dart';
import 'core/notifications/admin_notification_service.dart';
import 'core/routing/routes.dart';
import 'core/session/alert_center.dart';
import 'core/session/dispatch_session.dart';
import 'features/country/country_session.dart';
import 'features/main/dispatch_notification_overlay.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  AppConfig.validateReleaseConfig();
  SystemChrome.setPreferredOrientations([DeviceOrientation.portraitUp]);

  await CacheHelper.init();
  DioHelper.init();
  // Only a refused refresh token gets here (see DioHelper).
  DioHelper.onUnauthorized = () async {
    AlertCenter.instance.stop();
    await DispatchSession.instance.stop(clearPushToken: false);
    navigatorKey.currentState?.pushNamedAndRemoveUntil(
      Routes.login,
      (_) => false,
    );
  };
  // 403 COUNTRY_NOT_ALLOWED: the chosen country was taken off this login.
  DioHelper.onCountryNotAllowed = CountrySession.instance.countryRefused;

  FirebaseMessaging.onBackgroundMessage(adminFirebaseBackgroundHandler);
  await AdminNotificationService.instance.init();
  AdminNotificationService.instance.onOpened = openAlertPayload;

  runApp(const AppRoot());
}
