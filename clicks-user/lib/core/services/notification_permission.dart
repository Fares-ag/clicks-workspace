import 'dart:async';

import 'fcm_notification_service.dart';

/// Asks for notification permission at a moment the customer can see why:
/// right after they raise an SOS, make a booking, or come back to a live job.
///
/// The app used to ask on first launch, before login, when the prompt has no
/// context and is most often refused (and Apple asks apps not to do that).
/// The OS shows its prompt once; later calls return the saved answer.
class NotificationPermission {
  NotificationPermission._();

  static bool _askedThisRun = false;

  /// Replaced in tests; the real one needs Firebase.
  static Future<void> Function() request =
      () => FCMNotificationService.instance.requestPermission();

  /// Fire-and-forget: never delays or fails the SOS it follows.
  static void askWhenItMatters() {
    if (_askedThisRun) return;
    _askedThisRun = true;
    unawaited(() async {
      try {
        await request();
      } catch (_) {
        // Firebase missing or the plugin failed: let a later moment retry.
        _askedThisRun = false;
      }
    }());
  }

  static void resetForTest() => _askedThisRun = false;
}
