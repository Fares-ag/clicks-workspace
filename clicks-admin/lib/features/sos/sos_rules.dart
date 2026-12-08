/// The SOS Inbox's rules and words, as the website has them
/// (pages/SOSInbox/SOSInbox.jsx, utils/cancelReasonLabels.js and
/// store/sosApi.js sosErrorMessage). Pure Dart, so it is tested.
library;

import '../../core/constants/job_status_labels.dart';

/// Status colours: (label or null for the job label, text, background, border).
/// The app draws round pills without an outline (design version 1), so it
/// reads the text and background only. Pending is the drawing's amber, darker
/// than the website's orange so it reads on a phone in the sun.
const sosStatusStyles = <String, (String?, int, int, int)>{
  'pending': ('Pending', 0xFF92400E, 0xFFFEF3C7, 0xFFFCD34D),
  'in_call': ('In Call', 0xFF0D6EFD, 0xFFE8F7FF, 0xFFB8E6FF),
  'expired': ('Expired', 0xFFD92D20, 0xFFFEF3F2, 0xFFFECDCA),
  'accepted': ('Accepted', 0xFF12B76A, 0xFFECFDF5, 0xFFA6F4C5),
  'cancelled': ('Cancelled', 0xFF475467, 0xFFF2F4F7, 0xFFD0D5DD),
  'completed': ('Completed', 0xFF027A48, 0xFFECFDF5, 0xFFA6F4C5),
  'scheduled': ('Booked for later', 0xFF3538CD, 0xFFEEF4FF, 0xFFC7D7FE),
  'not_a_job': ('Not a job', 0xFF475467, 0xFFF2F4F7, 0xFFD0D5DD),
  'assigned': (null, 0xFF5925DC, 0xFFF4F3FF, 0xFFD9D6FE),
  'en_route': (null, 0xFF175CD3, 0xFFEFF8FF, 0xFFB2DDFF),
  'arrived': (null, 0xFF026AA2, 0xFFF0F9FF, 0xFFB9E6FE),
  'in_progress': (null, 0xFFC4320A, 0xFFFFF6ED, 0xFFFDDCAB),
};

/// The status a row shows: the job's once a job exists.
String sosDisplayStatus(Map<String, dynamic> row) {
  for (final k in ['display_status', 'job_status', 'status']) {
    final v = (row[k] ?? '').toString();
    if (v.isNotEmpty) return v;
  }
  return '';
}

/// (label, text, background, border) for a shown status. A job status takes
/// the job's label, as the website's StatusBadge does.
(String, int, int, int) sosStatusStyle(String status) {
  final s = sosStatusStyles[status] ?? sosStatusStyles['pending']!;
  final label =
      JobStatusLabels.labels.containsKey(status)
          ? JobStatusLabels.labelFor(status)
          : (s.$1 ?? JobStatusLabels.labelFor(status));
  return (label, s.$2, s.$3, s.$4);
}

/// The status menu ('' = every request).
const sosFilterOptions = <(String, String)>[
  ('', 'All requests'),
  ('pending', 'Pending'),
  ('in_call', 'In Call'),
  ('expired', 'Expired'),
  ('accepted', 'Accepted'),
  ('scheduled', 'Booked for later'),
  ('not_a_job', 'Not a job'),
  ('cancelled', 'Cancelled'),
  ('completed', 'Completed'),
];

bool isSosFilter(String? v) => sosFilterOptions.any((o) => o.$1 == v);

/// The live queue (pending or in call) is read oldest first.
bool isSosQueueFilter(String status) =>
    status == 'pending' || status == 'in_call';

/// GET /sos query, as the website builds it.
Map<String, String> sosListQuery({String search = '', String status = ''}) => {
  'search': search.trim(),
  if (status.isNotEmpty) 'status': status,
  if (isSosQueueFilter(status)) 'sort': 'oldest',
};

/// Still to be worked: pending or in call, and no job made from it yet.
bool isSosRowOpen(Map<String, dynamic> row) {
  final s = row['status'];
  final job = (row['job_id'] ?? '').toString();
  return (s == 'pending' || s == 'in_call') && job.isEmpty;
}

const sosAgeWarnSeconds = 2 * 60;
const sosAgeUrgentSeconds = 5 * 60;

/// Seconds since the SOS was raised (counted here, not frozen at load).
int sosAgeSeconds(Map<String, dynamic> row, DateTime now) {
  final created = DateTime.tryParse('${row['createdAt'] ?? ''}');
  if (created != null) {
    final s = (now.difference(created).inMilliseconds / 1000).round();
    return s < 0 ? 0 : s;
  }
  final a = row['age_seconds'];
  return a is num && a.isFinite ? a.toInt() : 0;
}

/// "4:07".
String formatSosAge(int seconds) {
  final s = seconds < 0 ? 0 : seconds;
  return '${s ~/ 60}:${(s % 60).toString().padLeft(2, '0')}';
}

/// 0 calm, 1 warn (2 min), 2 urgent (5 min).
int sosAgeLevel(int seconds) =>
    seconds >= sosAgeUrgentSeconds
        ? 2
        : seconds >= sosAgeWarnSeconds
        ? 1
        : 0;

const cancelReasonLabels = {
  'no_longer_needed': 'Issue resolved on my own',
  'switching': 'Accidentally made the request',
  'privacy': 'Changed my mind',
  'foundanotherserviceprovider': 'Found another provider',
  'other': 'Other',
  'cancelled_by_customer': 'Cancelled by customer',
};

/// The customer's cancel reason in words ("—" when none).
String formatCancelReason(dynamic reason) {
  final r = (reason is String ? reason : '').trim();
  if (r.isEmpty) return '—';
  return cancelReasonLabels[r] ?? r;
}

/// The Reason column: the cancel reason, or why it was not a job.
String sosReason(Map<String, dynamic> row) {
  final status = row['status'];
  if (status == 'cancelled') return formatCancelReason(row['cancel_reason']);
  final outcome = (row['outcome_reason'] ?? '').toString().trim();
  if (status == 'not_a_job' && outcome.isNotEmpty) return outcome;
  return '';
}

/// The Updated column: last change, else when it expires.
dynamic sosUpdatedAt(Map<String, dynamic> row) =>
    row['updatedAt'] ?? row['expires_at'];

/// "#6B143268".
String sosShortId(Map<String, dynamic> row) {
  final id = (row['sos_id'] ?? row['_id'] ?? row['id'] ?? '').toString();
  if (id.isEmpty) return '#';
  return '#${(id.length > 8 ? id.substring(id.length - 8) : id).toUpperCase()}';
}

/// Who holds an SOS in a call: "With you" / "With Sara" (or '' when none).
String sosHolderLabel(Map<String, dynamic> row, String? myId) {
  final h = row['claimed_by'];
  if (row['status'] != 'in_call' || h is! Map) return '';
  final id = (h['id'] ?? h['_id'] ?? '').toString();
  if (id.isNotEmpty && id == myId) return 'With you';
  final name = (h['name'] ?? '').toString().trim();
  return 'With ${name.isEmpty ? 'another dispatcher' : name}';
}

/// The website's words for an SOS refusal (sosErrorMessage).
String sosErrorMessage(
  dynamic data, [
  String fallback = 'Something went wrong with this SOS',
]) {
  final d = data is Map ? data : const {};
  switch (d['code']?.toString()) {
    case 'SOS_ALREADY_CLAIMED':
      final by = d['claimed_by'];
      final name = by is Map ? (by['name'] ?? '').toString() : '';
      return name.isNotEmpty
          ? '$name is already working on this SOS.'
          : 'Another dispatcher is already working on this SOS.';
    case 'SOS_NOT_CLAIMED':
      return 'You no longer hold this SOS. It went back to the queue.';
    case 'SOS_ALREADY_HANDLED':
      return 'A job already exists for this SOS.';
    case 'SOS_UNAVAILABLE':
    case 'SOS_NOT_CLOSABLE':
      return 'This SOS is closed and can no longer be worked on.';
    case 'SOS_QUEUE_EMPTY':
      return 'No unclaimed pending SOS.';
    case 'SOS_NOT_FOUND':
      return 'This SOS no longer exists.';
  }
  final msg = (d['error'] ?? d['message'] ?? '').toString();
  return msg.isNotEmpty ? msg : fallback;
}
