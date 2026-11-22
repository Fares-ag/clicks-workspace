import 'package:clicks_technician/core/helper/notification_time.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  final now = DateTime(2026, 11, 22, 15, 0);

  String at(DateTime local) =>
      notificationWhen(local.toUtc().toIso8601String(), now: now);

  test('today, yesterday and older days read differently', () {
    expect(at(DateTime(2026, 11, 22, 14, 5)), 'Today, 2:05 PM');
    expect(at(DateTime(2026, 11, 21, 9, 30)), 'Yesterday, 9:30 AM');
    expect(at(DateTime(2026, 11, 18, 16, 10)), '18 Nov, 4:10 PM');
    expect(at(DateTime(2025, 12, 30, 8, 0)), '30 Dec 2025, 8:00 AM');
  });

  test('just before midnight yesterday is not today', () {
    expect(at(DateTime(2026, 11, 21, 23, 59)), 'Yesterday, 11:59 PM');
  });

  test('a missing or broken time shows nothing', () {
    expect(notificationWhen(null, now: now), '');
    expect(notificationWhen('not a date', now: now), '');
  });
}
