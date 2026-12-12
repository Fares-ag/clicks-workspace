/// Moving a job to another technician: what the window tells the dispatcher,
/// and when it needs their "yes, take it" (server rules of 12 Dec 2026, the
/// same as the website's Reassign window).
///
/// The server refuses a move
/// - when the job is no longer with the technician this window showed
///   (another dispatcher, a stale screen): code JOB_CHANGED, so the app sends
///   `expected_technician_id`;
/// - when that technician is on the way or at the customer and the
///   dispatcher did not tick the box: code TECHNICIAN_ON_THE_WAY, so the app
///   sends `confirm_on_the_way: true` once they have.
library;

/// Steps where the technician is on the road or with the customer
/// (clicks-shared/services/jobReassign.js ON_THE_WAY_STATUSES).
const kOnTheWayStatuses = {'en_route', 'arrived'};

bool isOnTheWay(String? status) => kOnTheWayStatuses.contains(status);

/// "12 min", "1 h 5 min", "less than a minute"; empty when there is no time.
String forHowLong(Object? since, {DateTime? now}) {
  final at = since == null ? null : DateTime.tryParse(since.toString());
  if (at == null) return '';
  final minutes = (now ?? DateTime.now()).difference(at).inMinutes;
  if (minutes < 0) return '';
  if (minutes < 1) return 'less than a minute';
  if (minutes < 60) return '$minutes min';
  return '${minutes ~/ 60} h ${minutes % 60} min';
}

/// Where the current technician is with the job, in words; [warn] when moving
/// the job takes it from someone already working it. Null for other steps.
({String text, bool warn})? reassignStep(
  Map<String, dynamic> job,
  String name, {
  DateTime? now,
}) {
  switch (job['job_status']?.toString()) {
    case 'assigned':
      return (text: '$name has not accepted it yet.', warn: false);
    case 'accepted':
      final ago = forHowLong(job['accepted_at'], now: now);
      return (
        text: '$name accepted it${ago.isEmpty ? '' : ' $ago ago'}.',
        warn: false,
      );
    case 'en_route':
      final long = forHowLong(job['en_route_at'], now: now);
      return (
        text:
            '$name is already on the way to this customer'
            '${long.isEmpty ? '' : ' (for $long)'}.',
        warn: true,
      );
    case 'arrived':
      final long = forHowLong(job['arrived_at'], now: now);
      return (
        text:
            '$name is already at the customer'
            '${long.isEmpty ? '' : ' (for $long)'}.',
        warn: true,
      );
    default:
      return null;
  }
}
