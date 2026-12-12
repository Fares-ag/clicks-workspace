import 'package:intl/intl.dart';

/// How a job's id, times and status groups are written on every screen.
class JobFormat {
  JobFormat._();

  /// The short id shown to people: the last 8 characters, upper case, after
  /// a #. The full id is still what the app sends to the server.
  static String shortId(String id) {
    if (id.isEmpty) return '';
    final tail = id.length > 8 ? id.substring(id.length - 8) : id;
    return '#${tail.toUpperCase()}';
  }

  /// The job's own time ("dateTime"), or when it was created.
  static DateTime? when(Map<String, dynamic> job, [String key = 'dateTime']) {
    final raw = job[key] ?? (key == 'dateTime' ? job['createdAt'] : null);
    if (raw == null) return null;
    return DateTime.tryParse(raw.toString())?.toLocal();
  }

  /// "Dec 10, 2026 - 2:56 PM".
  static String full(DateTime dt) =>
      DateFormat('MMM d, yyyy - h:mm a', 'en_US').format(dt);

  /// "Today - 2:56 PM", "Yesterday - 9:10 AM", otherwise the full date.
  static String relative(DateTime dt, {DateTime? now}) {
    final today = now ?? DateTime.now();
    final day = DateTime(dt.year, dt.month, dt.day);
    final d0 = DateTime(today.year, today.month, today.day);
    final time = DateFormat('h:mm a', 'en_US').format(dt);
    if (day == d0) return 'Today - $time';
    if (day == d0.subtract(const Duration(days: 1))) return 'Yesterday - $time';
    return full(dt);
  }

  /// A step of the status timeline: "Dec 10 - 1:44 PM".
  static String step(DateTime dt) =>
      DateFormat('MMM d - h:mm a', 'en_US').format(dt);

  /// Words like "unpaid" or "partially_paid" as "Unpaid", "Partially paid".
  static String sentence(String raw) {
    final s = raw.replaceAll('_', ' ').trim();
    if (s.isEmpty) return s;
    return s[0].toUpperCase() + s.substring(1).toLowerCase();
  }
}

/// The status chips above the Jobs list. Each one groups the statuses a
/// business partner thinks of together; Cancelled jobs show under All only.
enum JobFilter {
  all('All', {}),
  pending('Pending', {'pending', 'on_hold'}),
  enRoute('En route', {'assigned', 'accepted', 'confirmed', 'en_route'}),
  inProgress('In progress', {'arrived', 'in_progress'}),
  completed('Completed', {'completed', 'paid'});

  const JobFilter(this.label, this.statuses);

  final String label;
  final Set<String> statuses;

  bool matches(Map<String, dynamic> job) {
    if (this == JobFilter.all) return true;
    final status = job['job_status']?.toString().trim().toLowerCase() ?? '';
    return statuses.contains(status);
  }
}
