import 'package:clicks_user/core/helper/app_language.dart';
import 'package:easy_localization/easy_localization.dart';

const _englishMonths = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

String shortMonthName(int month) {
  final m = month.clamp(1, 12);
  try {
    return DateFormat.MMM().format(DateTime(2000, m));
  } catch (_) {
    return _englishMonths[m - 1];
  }
}

String formatClock(DateTime time) {
  try {
    return DateFormat.jm().format(time);
  } catch (_) {
    final h = time.hour % 12 == 0 ? 12 : time.hour % 12;
    final m = time.minute.toString().padLeft(2, '0');
    return '$h:$m ${time.hour >= 12 ? 'PM' : 'AM'}';
  }
}

String formatDayLabel(DateTime time) => appIsArabic
    ? '${time.day} ${shortMonthName(time.month)} ${time.year}'
    : '${shortMonthName(time.month)} ${time.day}, ${time.year}';

String formatDateTimeLabel(DateTime time) =>
    '${formatDayLabel(time)} - ${formatClock(time)}';

String formatWeekdayDateTime(DateTime time) {
  String weekday;
  try {
    weekday = DateFormat.E().format(time);
  } catch (_) {
    weekday = const ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
        [time.weekday - 1];
  }
  return appIsArabic
      ? '$weekday ${time.day} ${shortMonthName(time.month)} · ${formatClock(time)}'
      : '$weekday, ${shortMonthName(time.month)} ${time.day} · ${formatClock(time)}';
}

String formatShortDateTime(DateTime time) => appIsArabic
    ? '${time.day} ${shortMonthName(time.month)}، ${formatClock(time)}'
    : '${shortMonthName(time.month)} ${time.day}, ${formatClock(time)}';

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
