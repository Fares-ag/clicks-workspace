import 'package:intl/intl.dart';

/// Date helpers. Times from the server are UTC ("...Z"); everything shown or
/// picked on the phone is the phone's own clock, and everything sent back is
/// UTC again. Mixing the two is what made the old date picker open three
/// hours early on a prefilled time (21 Nov QA).
class QatarDate {
  QatarDate._();

  /// `yyyy-MM-dd` of the phone's calendar day (for date filters).
  static String toLocalDateString(DateTime date) {
    final d = date.isUtc ? date.toLocal() : date;
    return DateFormat('yyyy-MM-dd').format(d);
  }

  /// Parses `yyyy-MM-dd` as a local calendar day; null if empty or invalid.
  static DateTime? parseLocalDate(String? raw) {
    final s = raw?.trim() ?? '';
    final m = RegExp(r'^(\d{4})-(\d{2})-(\d{2})$').firstMatch(s);
    if (m == null) return null;
    final y = int.parse(m.group(1)!);
    final mo = int.parse(m.group(2)!);
    final d = int.parse(m.group(3)!);
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    return DateTime(y, mo, d);
  }

  /// Reads a server time and returns it on the phone's clock.
  static DateTime? parse(dynamic raw) {
    if (raw == null) return null;
    final dt = DateTime.tryParse(raw.toString());
    return dt?.toLocal();
  }

  /// Sends a picked (phone clock) time to the server as UTC ISO-8601.
  static String toServer(DateTime local) => local.toUtc().toIso8601String();

  static String formatDateTime(dynamic raw, {String empty = '—'}) {
    final dt = raw is DateTime ? raw.toLocal() : parse(raw);
    if (dt == null) return empty;
    return DateFormat('d MMM y, h:mm a').format(dt);
  }

  static String formatShort(dynamic raw, {String empty = '—'}) {
    final dt = raw is DateTime ? raw.toLocal() : parse(raw);
    if (dt == null) return empty;
    final now = DateTime.now();
    final sameDay =
        dt.year == now.year && dt.month == now.month && dt.day == now.day;
    return sameDay
        ? 'Today ${DateFormat('h:mm a').format(dt)}'
        : DateFormat('d MMM, h:mm a').format(dt);
  }

  /// A day with no time of its own, such as a hold's return day. The server
  /// keeps "2026-12-07" as midnight UTC, which is 3 AM in Qatar: showing that
  /// time would invent one nobody chose, so only the calendar day is shown.
  static String formatDay(dynamic raw, {String empty = '—'}) {
    final parsed =
        raw is DateTime ? raw : DateTime.tryParse(raw?.toString() ?? '');
    if (parsed == null) return empty;
    final utcMidnight =
        parsed.isUtc &&
        parsed.hour == 0 &&
        parsed.minute == 0 &&
        parsed.second == 0 &&
        parsed.millisecond == 0;
    final day =
        utcMidnight
            ? DateTime(parsed.year, parsed.month, parsed.day)
            : parsed.toLocal();
    return DateFormat('d MMM y').format(day);
  }

  /// "4:07" or "1:02:09" since [from].
  static String ageLabel(DateTime from, {DateTime? now}) {
    var seconds = (now ?? DateTime.now()).difference(from).inSeconds;
    if (seconds < 0) seconds = 0;
    final h = seconds ~/ 3600;
    final m = (seconds % 3600) ~/ 60;
    final s = seconds % 60;
    final mm = m.toString().padLeft(h > 0 ? 2 : 1, '0');
    final ss = s.toString().padLeft(2, '0');
    return h > 0 ? '$h:$mm:$ss' : '$mm:$ss';
  }
}
