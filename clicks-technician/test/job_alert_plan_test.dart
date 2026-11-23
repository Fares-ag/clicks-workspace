import 'package:clicks_technician/core/notifications/job_notification_service.dart';
import 'package:flutter_test/flutter_test.dart';

// One job, one alert, one sound. The sound is always the app's alarm; the
// alert in the notification list is quiet while that alarm rings.
//
// Phone test, 23 Nov: with the alert as the only sound, a job that arrived
// with the app swiped away and the phone locked rang for a few seconds and
// then went silent, because Android cuts an alert's sound once the lock
// screen lights up. The alarm must not depend on the alert.
JobAlertPlan plan({
  required bool appOnScreen,
  bool alertOnDisplay = false,
  bool sameJob = false,
  bool alarmRinging = true,
}) =>
    planJobAlert(
      appOnScreen: appOnScreen,
      alertOnDisplay: alertOnDisplay,
      sameJob: sameJob,
      alarmRinging: alarmRinging,
    );

void main() {
  group('one job, one alert, one sound', () {
    test('app closed or behind: the alert is posted, quiet, while the alarm rings',
        () {
      final p = plan(appOnScreen: false);
      expect(p.post, isTrue);
      expect(p.clearFirst, isFalse);
      expect(p.quiet, isTrue);
    });

    test('the alarm could not start: the alert makes the sound itself', () {
      final p = plan(appOnScreen: false, alarmRinging: false);
      expect(p.post, isTrue);
      expect(p.quiet, isFalse);
    });

    test('the same job again (live event and push): nothing is posted twice',
        () {
      final p = plan(appOnScreen: false, alertOnDisplay: true, sameJob: true);
      expect(p.post, isFalse);
      expect(p.clearFirst, isFalse);
    });

    test('app on screen: nothing is posted', () {
      final p = plan(appOnScreen: true);
      expect(p.post, isFalse);
      expect(p.clearFirst, isFalse);
    });

    test('app opened by the alert, which is still up: the alert comes down',
        () {
      // The app shows the waiting job itself and the alarm carries on.
      final p = plan(appOnScreen: true, alertOnDisplay: true, sameJob: true);
      expect(p.post, isFalse);
      expect(p.clearFirst, isTrue);
    });
  });

  group('a second job while the first is still unanswered', () {
    test('the old alert is taken down and a new one posted, to wake the screen',
        () {
      final p = plan(appOnScreen: false, alertOnDisplay: true, sameJob: false);
      expect(p.clearFirst, isTrue);
      expect(p.post, isTrue);
      expect(p.quiet, isTrue);
    });
  });
}
