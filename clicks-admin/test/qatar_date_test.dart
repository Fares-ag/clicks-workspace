import 'package:flutter_test/flutter_test.dart';

import 'package:clicks_admin/core/helper/qatar_date.dart';

void main() {
  test('a server time is read on the phone clock and sent back unchanged', () {
    const server = '2026-12-05T09:30:00.000Z';
    final local = QatarDate.parse(server)!;
    expect(local.isUtc, isFalse);
    expect(QatarDate.toServer(local), server);
  });

  test('a picked local time is sent as UTC (no three-hour shift)', () {
    final picked = DateTime(2026, 12, 5, 12, 0);
    final sent = DateTime.parse(QatarDate.toServer(picked));
    expect(sent.isUtc, isTrue);
    expect(sent.toLocal(), picked);
  });

  test('calendar days round-trip', () {
    final day = QatarDate.parseLocalDate('2026-12-31')!;
    expect(QatarDate.toLocalDateString(day), '2026-12-31');
    expect(QatarDate.parseLocalDate('2026-13-01'), isNull);
    expect(QatarDate.parseLocalDate(''), isNull);
  });

  test('age label counts minutes and hours', () {
    final now = DateTime(2026, 12, 5, 10, 0, 0);
    expect(
      QatarDate.ageLabel(now.subtract(const Duration(seconds: 247)), now: now),
      '4:07',
    );
    expect(
      QatarDate.ageLabel(
        now.subtract(const Duration(hours: 1, minutes: 2, seconds: 9)),
        now: now,
      ),
      '1:02:09',
    );
    expect(
      QatarDate.ageLabel(now.add(const Duration(seconds: 5)), now: now),
      '0:00',
    );
  });

  test('formatDay keeps a date-only value on its own calendar day', () {
    expect(QatarDate.formatDay('2026-12-07T00:00:00.000Z'), '7 Dec 2026');
    expect(QatarDate.formatDay(null), '—');
  });
}
