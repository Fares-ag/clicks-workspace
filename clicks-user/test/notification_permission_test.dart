import 'package:clicks_user/core/services/notification_permission.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  final original = NotificationPermission.request;

  setUp(NotificationPermission.resetForTest);
  tearDown(() => NotificationPermission.request = original);

  test('asks once per app run, however many moments call it', () async {
    var asked = 0;
    NotificationPermission.request = () async => asked++;

    NotificationPermission.askWhenItMatters();
    NotificationPermission.askWhenItMatters();
    NotificationPermission.askWhenItMatters();
    await Future<void>.delayed(Duration.zero);

    expect(asked, 1);
  });

  test('a failed request never throws and is retried at the next moment',
      () async {
    var calls = 0;
    NotificationPermission.request = () async {
      calls++;
      if (calls == 1) throw StateError('no firebase');
    };

    NotificationPermission.askWhenItMatters();
    await Future<void>.delayed(Duration.zero);
    NotificationPermission.askWhenItMatters();
    await Future<void>.delayed(Duration.zero);
    NotificationPermission.askWhenItMatters();
    await Future<void>.delayed(Duration.zero);

    expect(calls, 2);
  });

  test('without Firebase the real request fails quietly', () async {
    // The default request touches FirebaseMessaging, which is not set up in
    // tests (or in a build missing its Firebase config).
    NotificationPermission.askWhenItMatters();
    await Future<void>.delayed(Duration.zero);
  });
}
