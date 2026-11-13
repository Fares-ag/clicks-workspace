import 'package:easy_localization/easy_localization.dart';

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
