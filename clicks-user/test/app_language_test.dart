import 'package:clicks_user/core/helper/app_language.dart';
import 'package:clicks_user/core/helper/date_labels.dart';
import 'package:clicks_user/core/helper/service_labels.dart';
import 'package:clicks_user/features/notifications/models/notification_model.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:intl/date_symbol_data_local.dart';
import 'package:intl/intl.dart';

void main() {
  setUpAll(() async {
    await initializeDateFormatting('en');
    await initializeDateFormatting('ar');
  });
  tearDown(() => Intl.defaultLocale = null);

  group('dates follow the app language, not the phone language', () {
    test('Arabic app: Arabic month and time', () {
      Intl.defaultLocale = 'ar';
      expect(shortMonthName(11), isNot('Nov'));
      expect(shortMonthName(11), contains('نوفمبر'));
      final clock = formatClock(DateTime(2026, 11, 13, 14, 30));
      expect(clock, isNot(contains('PM')));
    });

    test('English app: English month and time', () {
      Intl.defaultLocale = 'en';
      expect(shortMonthName(11), 'Nov');
      expect(formatClock(DateTime(2026, 11, 13, 14, 30)), contains('PM'));
      expect(formatDateTimeLabel(DateTime(2026, 11, 13, 14, 30)), startsWith('Nov 13, 2026 - '));
    });
  });

  group('notifications in the app language', () {
    final row = {
      '_id': 'n1',
      'title': 'Technician assigned',
      'body': 'Omar is on the way',
      'data': {'title_ar': 'تم تعيين فني', 'body_ar': 'عمر في الطريق'},
    };

    test('Arabic app reads the Arabic pair', () {
      Intl.defaultLocale = 'ar';
      final n = NotificationModel.fromJson(row);
      expect(n.title, 'تم تعيين فني');
      expect(n.message, 'عمر في الطريق');
    });

    test('English app reads the English pair', () {
      Intl.defaultLocale = 'en';
      final n = NotificationModel.fromJson(row);
      expect(n.title, 'Technician assigned');
      expect(n.message, 'Omar is on the way');
    });

    test('Arabic app falls back to English when no Arabic was sent', () {
      Intl.defaultLocale = 'ar';
      final n = NotificationModel.fromJson({'_id': 'n2', 'title': 'Hello', 'message': 'Legacy body'});
      expect(n.title, 'Hello');
      expect(n.message, 'Legacy body');
    });
  });

  test('a phone number is wrapped so it reads left to right in Arabic', () {
    final wrapped = ltrText('+97470919191');
    expect(wrapped.runes.first, 0x2066);
    expect(wrapped.runes.last, 0x2069);
    expect(wrapped, contains('+97470919191'));
    expect(ltrText(''), '');
  });

  test('durations are built from translated parts, largest first', () {
    // Without loaded translations .tr() returns the key, which shows the order.
    expect(formatDurationMinutes(0), '');
    expect(formatDurationMinutes(45), 'common.duration_minutes');
    expect(formatDurationMinutes(120), 'common.duration_hours');
    expect(formatDurationMinutes(90), 'common.duration_hours common.duration_minutes');
    expect(
      formatDurationMinutes(26 * 60 + 5),
      'common.duration_days common.duration_hours common.duration_minutes',
    );
  });

  test('an unknown service type is tidied, never shown as snake_case', () {
    expect(serviceTypeLabel('keyless_car_opening'), 'keyless car opening');
    expect(serviceTypeLabel('custom', fallbackLabel: 'Custom job'), 'Custom job');
    expect(serviceTypeLabel(null), '');
  });
}
