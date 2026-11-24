import 'package:clicks_user/core/helper/app_language.dart';
import 'package:clicks_user/core/l10n/l10n.dart';

const _englishMonths = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

/// Short month name in the app's language ("Nov" / "نوفمبر"). The screens
/// used to print English names in the Arabic app. Falls back to English if
/// the locale's date data is not loaded.
String shortMonthName(int month) {
  final m = month.clamp(1, 12);
  try {
    return DateFormat.MMM().format(DateTime(2000, m));
  } catch (_) {
    return _englishMonths[m - 1];
  }
}

/// "2:30 PM" / "٢:٣٠ م" in the app's language.
String formatClock(DateTime time) {
  try {
    return localDigits(DateFormat.jm().format(time));
  } catch (_) {
    final h = time.hour % 12 == 0 ? 12 : time.hour % 12;
    final m = time.minute.toString().padLeft(2, '0');
    return '$h:$m ${time.hour >= 12 ? 'PM' : 'AM'}';
  }
}

/// "Nov 13, 2026" / "13 نوفمبر 2026". Arabic puts the day first and takes no
/// comma; printing the English order with Arabic words read as a translation
/// rather than as Arabic.
String formatDayLabel(DateTime time) => appIsArabic
    ? localDigits('${time.day} ${shortMonthName(time.month)} ${time.year}')
    : '${shortMonthName(time.month)} ${time.day}, ${time.year}';

/// "Nov 13, 2026 - 2:30 PM" / "13 نوفمبر 2026 - 2:30 م".
String formatDateTimeLabel(DateTime time) =>
    '${formatDayLabel(time)} - ${formatClock(time)}';

/// "Sun, Nov 15 · 2:30 PM" / "الأحد 15 نوفمبر · 2:30 م".
String formatWeekdayDateTime(DateTime time) {
  String weekday;
  try {
    weekday = DateFormat.E().format(time);
  } catch (_) {
    weekday = const ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
        [time.weekday - 1];
  }
  return appIsArabic
      ? '$weekday ${localDigits('${time.day}')} ${shortMonthName(time.month)} · ${formatClock(time)}'
      : '$weekday, ${shortMonthName(time.month)} ${time.day} · ${formatClock(time)}';
}

/// "Nov 15, 2:30 PM" / "15 نوفمبر، 2:30 م".
String formatShortDateTime(DateTime time) => appIsArabic
    ? '${localDigits('${time.day}')} ${shortMonthName(time.month)}، ${formatClock(time)}'
    : '${shortMonthName(time.month)} ${time.day}, ${formatClock(time)}';

/// "45 min", "2 h", "1 h 30 min", "1 d 2 h" — translated, never "hrs"/"min"
/// hard-coded in English.
String formatDurationMinutes(int minutes) {
  if (minutes <= 0) return '';
  final days = minutes ~/ (60 * 24);
  final hours = (minutes % (60 * 24)) ~/ 60;
  final mins = minutes % 60;
  final parts = <String>[
    if (days > 0) 'common.duration_days'.tr(namedArgs: {'n': '$days'}),
    if (hours > 0) 'common.duration_hours'.tr(namedArgs: {'n': '$hours'}),
    if (mins > 0) 'common.duration_minutes'.tr(namedArgs: {'n': '$mins'}),
  ];
  return parts.join(' ');
}
