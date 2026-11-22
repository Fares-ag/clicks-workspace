import 'package:intl/intl.dart';

/// When a notification was sent, for the Notifications list: "Today, 2:05 PM",
/// "Yesterday, 9:30 AM" or "18 Nov, 4:10 PM", in the phone's own time.
/// Empty when the server sent no usable time.
String notificationWhen(Object? createdAt, {DateTime? now}) {
  final sent = DateTime.tryParse(createdAt?.toString() ?? '')?.toLocal();
  if (sent == null) return '';
  final today = now ?? DateTime.now();
  final time = DateFormat('h:mm a').format(sent);
  final days = DateTime(today.year, today.month, today.day)
      .difference(DateTime(sent.year, sent.month, sent.day))
      .inDays;
  if (days == 0) return 'Today, $time';
  if (days == 1) return 'Yesterday, $time';
  final date = sent.year == today.year
      ? DateFormat('d MMM').format(sent)
      : DateFormat('d MMM yyyy').format(sent);
  return '$date, $time';
}
