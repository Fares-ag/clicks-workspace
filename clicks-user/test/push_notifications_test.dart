// Push notification rules found on a real device run (2026-11-14):
//  - a push for the job already on screen must not also pop up as a banner,
//    even after that job's screen was re-opened over itself;
//  - one tray slot per job, shared by the push the system shows while the app
//    is closed and the one the app shows while it is open;
//  - the app tells the server its language, so the lock screen can be Arabic.
import 'package:clicks_user/core/routing/routes.dart';
import 'package:clicks_user/core/services/fcm_notification_service.dart';
import 'package:clicks_user/core/services/session_sync.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:intl/intl.dart';

void main() {
  setUp(ActiveSessionScreen.resetForTest);
  tearDown(() {
    debugDefaultTargetPlatformOverride = null;
    Intl.defaultLocale = null;
  });

  group('which job is on screen', () {
    test('the same job re-opened over itself stays registered', () {
      final oldScreen = Object();
      final newScreen = Object();
      ActiveSessionScreen.enter(
          Routes.technicianTracking, 'job1', () => true, oldScreen);
      // A notification tap or a resync opens the same job again: the new
      // screen's initState runs before the old screen's dispose.
      ActiveSessionScreen.enter(
          Routes.technicianTracking, 'job1', () => true, newScreen);
      ActiveSessionScreen.leave(Routes.technicianTracking, 'job1', oldScreen);

      expect(ActiveSessionScreen.route, Routes.technicianTracking);
      expect(ActiveSessionScreen.isOnTop, isTrue);
      expect(ActiveSessionScreen.shows(jobId: 'job1'), isTrue);
    });

    test('the screen that registered last can leave', () {
      final screen = Object();
      ActiveSessionScreen.enter(
          Routes.technicianTracking, 'job1', () => true, screen);
      ActiveSessionScreen.leave(Routes.technicianTracking, 'job1', screen);
      expect(ActiveSessionScreen.route, isNull);
      expect(ActiveSessionScreen.shows(jobId: 'job1'), isFalse);
    });

    test('a screen whose id changed after it registered can still leave', () {
      final screen = Object();
      ActiveSessionScreen.enter(Routes.timerSos, null, () => true, screen);
      ActiveSessionScreen.updateId(Routes.timerSos, 'sos9');
      // The SOS screen leaves with the id it learned later.
      ActiveSessionScreen.leave(Routes.timerSos, 'sos9', screen);
      expect(ActiveSessionScreen.route, isNull);
    });

    test('without an owner, route and id still decide', () {
      ActiveSessionScreen.enter(Routes.technicianTracking, 'job1', () => true);
      ActiveSessionScreen.leave(Routes.technicianTracking, 'job2');
      expect(ActiveSessionScreen.shows(jobId: 'job1'), isTrue);
      ActiveSessionScreen.leave(Routes.technicianTracking, 'job1');
      expect(ActiveSessionScreen.route, isNull);
    });
  });

  group('tray slot', () {
    test('the group comes from the server, else from the job or SOS', () {
      expect(customerNotificationGroupFor({'group': 'job_a', 'job_id': 'b'}),
          'job_a');
      expect(customerNotificationGroupFor({'job_id': 'a'}), 'job_a');
      expect(customerNotificationGroupFor({'sos_id': 's', 'job_id': ''}),
          'sos_s');
      expect(customerNotificationGroupFor({}), 'clicks');
    });

    test('Android uses the slot the system uses for a closed app: id 0', () {
      debugDefaultTargetPlatformOverride = TargetPlatform.android;
      expect(customerNotificationIdFor({'job_id': 'a'}), 0);
      expect(customerNotificationIdFor({'job_id': 'b'}), 0);
    });

    test('iOS has no tag: the id carries the job', () {
      debugDefaultTargetPlatformOverride = TargetPlatform.iOS;
      final a = customerNotificationIdFor({'job_id': 'a'});
      expect(a, customerNotificationIdFor({'group': 'job_a'}));
      expect(a, isNot(customerNotificationIdFor({'job_id': 'b'})));
      expect(a, greaterThanOrEqualTo(0));
    });
  });

  group('token registration', () {
    test('sends the app language with the token', () {
      Intl.defaultLocale = 'ar';
      expect(pushRegistrationBody('tok'),
          {'fcm_token': 'tok', 'language': 'ar'});
      Intl.defaultLocale = 'en';
      expect(pushRegistrationBody('tok'),
          {'fcm_token': 'tok', 'language': 'en'});
      Intl.defaultLocale = null;
      expect(pushRegistrationBody('tok')['language'], 'en');
    });
  });
}
