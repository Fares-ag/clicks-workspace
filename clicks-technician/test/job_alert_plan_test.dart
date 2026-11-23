import 'package:clicks_technician/core/notifications/job_notification_service.dart';
import 'package:flutter_test/flutter_test.dart';

/// On an Android phone the alert repeats its own sound until it is removed.
JobAlertPlan android({
  required bool appOnScreen,
  bool alertOnDisplay = false,
  bool sameJob = false,
}) =>
    planJobAlert(
      appOnScreen: appOnScreen,
      alertOnDisplay: alertOnDisplay,
      sameJob: sameJob,
      alertRepeatsSound: true,
    );

void main() {
  group('one job, one alert, one sound (Android)', () {
    test('app closed or behind: the alert is posted and is the only sound', () {
      final plan = android(appOnScreen: false);
      expect(plan.post, isTrue);
      expect(plan.clearFirst, isFalse);
      expect(plan.ringtone, isFalse);
    });

    test('the same job again (live event and push): nothing is posted twice',
        () {
      final plan = android(
        appOnScreen: false,
        alertOnDisplay: true,
        sameJob: true,
      );
      expect(plan.post, isFalse);
      expect(plan.clearFirst, isFalse);
      expect(plan.ringtone, isFalse);
    });

    test('app on screen: no alert, the app rings', () {
      final plan = android(appOnScreen: true);
      expect(plan.post, isFalse);
      expect(plan.ringtone, isTrue);
    });

    test('app opened by the alert, which is still up: the app stays quiet', () {
      final plan = android(
        appOnScreen: true,
        alertOnDisplay: true,
        sameJob: true,
      );
      expect(plan.post, isFalse);
      expect(plan.clearFirst, isFalse);
      expect(plan.ringtone, isFalse);
    });
  });

  group('a second job while the first is still unanswered', () {
    test('the old alert is taken down and a new one posted, to wake the screen',
        () {
      final plan = android(
        appOnScreen: false,
        alertOnDisplay: true,
        sameJob: false,
      );
      expect(plan.clearFirst, isTrue);
      expect(plan.post, isTrue);
      expect(plan.ringtone, isFalse);
    });
  });

  test('iPhone: the alert sounds once, so the app keeps ringing as before', () {
    for (final appOnScreen in [true, false]) {
      final plan = planJobAlert(
        appOnScreen: appOnScreen,
        alertOnDisplay: false,
        sameJob: false,
        alertRepeatsSound: false,
      );
      expect(plan.ringtone, isTrue);
      expect(plan.post, !appOnScreen);
    }
  });
}
