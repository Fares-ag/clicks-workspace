import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:intl/intl.dart';

/// When a notification was sent, for the Notifications list: "Today, 2:05 PM",
/// "Yesterday, 9:30 AM" or "18 Nov, 4:10 PM", in the phone's own time and
/// the app's language ("اليوم، ٢:٠٥ م"). Empty when the server sent no
/// usable time.
String notificationWhen(Object? createdAt, {DateTime? now}) {
  final sent = DateTime.tryParse(createdAt?.toString() ?? '')?.toLocal();
  if (sent == null) return '';
  final today = now ?? DateTime.now();
  final time = DateFormat('h:mm a').format(sent);
  final days = DateTime(today.year, today.month, today.day)
      .difference(DateTime(sent.year, sent.month, sent.day))
      .inDays;
  if (days == 0) return t('Today, {time}', {'time': time});
  if (days == 1) return t('Yesterday, {time}', {'time': time});
  final date = sent.year == today.year
      ? DateFormat('d MMM').format(sent)
      : DateFormat('d MMM yyyy').format(sent);
  return t('{date}, {time}', {'date': date, 'time': time});
}

/// A date and time as the job screens write it: "Nov 22, 2026 - 2:05 PM" in
/// English, day first in Arabic ("٢٢ نوفمبر ٢٠٢٦ - ٢:٠٥ م"), in the phone's
/// own time. "—" when [raw] is not a usable time.
String jobDateTimeLabel(Object? raw) {
  final at = raw is DateTime ? raw : DateTime.tryParse(raw?.toString() ?? '');
  if (at == null) return '—';
  final pattern = appIsArabic ? 'd MMM yyyy - h:mm a' : 'MMM d, yyyy - h:mm a';
  return localDigits(DateFormat(pattern).format(at.toLocal()));
}

