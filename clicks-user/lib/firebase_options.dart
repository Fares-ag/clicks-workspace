// Firebase config for clicks-customer (com.roya.clicks_user / com.roya.clicksUser).
// ignore_for_file: type=lint
import 'package:firebase_core/firebase_core.dart' show Firebase, FirebaseOptions;
import 'package:flutter/foundation.dart'
    show defaultTargetPlatform, kIsWeb, TargetPlatform;

class DefaultFirebaseOptions {
  static const androidApiKey =
      String.fromEnvironment('FIREBASE_ANDROID_API_KEY');
  static const iosApiKey = String.fromEnvironment('FIREBASE_IOS_API_KEY');

  static FirebaseOptions get currentPlatform {
    if (kIsWeb) {
      throw UnsupportedError(
        'DefaultFirebaseOptions have not been configured for web.',
      );
    }
    switch (defaultTargetPlatform) {
      case TargetPlatform.android:
        return android;
      case TargetPlatform.iOS:
        return ios;
      case TargetPlatform.macOS:
        throw UnsupportedError(
          'DefaultFirebaseOptions have not been configured for macos.',
        );
      case TargetPlatform.windows:
        throw UnsupportedError(
          'DefaultFirebaseOptions have not been configured for windows.',
        );
      case TargetPlatform.linux:
        throw UnsupportedError(
          'DefaultFirebaseOptions have not been configured for linux.',
        );
      default:
        throw UnsupportedError(
          'DefaultFirebaseOptions are not supported for this platform.',
        );
    }
  }

  static FirebaseOptions get android => FirebaseOptions(
    apiKey: androidApiKey,
    appId: '1:405834083597:android:24b476e22d2a639bcd1444',
    messagingSenderId: '405834083597',
    projectId: 'clicks-customer',
    storageBucket: 'clicks-customer.firebasestorage.app',
  );

  static FirebaseOptions get ios => FirebaseOptions(
    apiKey: iosApiKey,
    appId: '1:405834083597:ios:71760a0df6eba119cd1444',
    messagingSenderId: '405834083597',
    projectId: 'clicks-customer',
    storageBucket: 'clicks-customer.firebasestorage.app',
    iosBundleId: 'com.roya.clicksUser',
  );
}

/// Android: prefer `google-services.json` (Gradle plugin) so a build without
/// `--dart-define=FIREBASE_ANDROID_API_KEY` still gets a real FCM token.
/// Passing options with an empty apiKey is what killed customer push.
class FirebaseBootstrap {
  static Future<void> initialize() async {
    if (Firebase.apps.isNotEmpty) return;
    if (kIsWeb) {
      throw UnsupportedError(
        'DefaultFirebaseOptions have not been configured for web.',
      );
    }
    if (defaultTargetPlatform == TargetPlatform.android) {
      if (DefaultFirebaseOptions.androidApiKey.isNotEmpty) {
        await Firebase.initializeApp(
          options: DefaultFirebaseOptions.android,
        );
      } else {
        await Firebase.initializeApp();
      }
      return;
    }
    await Firebase.initializeApp(
      options: DefaultFirebaseOptions.currentPlatform,
    );
  }
}
