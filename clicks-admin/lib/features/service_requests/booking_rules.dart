/// The Service Requests page's rules and words, as the website has them
/// (pages/ServiceRequests/ServiceRequestsInbox.jsx). Pure Dart, so tested.
library;

/// A free inspection offered to a customer who has not confirmed it yet.
bool isBookingOffer(Map<String, dynamic> row) =>
    row['kind'] == 'free_inspection_offer';

/// Status words and colours: (label, text, background, border).
const bookingStatusStyles = <String, (String, int, int, int)>{
  'pending': ('Pending', 0xFFF79009, 0xFFFEF4E6, 0xFFFECF85),
  'assigned': ('Assigned', 0xFF12B76A, 0xFFECFDF5, 0xFFA6F4C5),
  'cancelled': ('Cancelled', 0xFF475467, 0xFFF2F4F7, 0xFFD0D5DD),
  'completed': ('Completed', 0xFF027A48, 0xFFECFDF5, 0xFFA6F4C5),
  'awaiting_customer': (
    'Waiting for customer',
    0xFF3538CD,
    0xFFEEF4FF,
    0xFFC7D7FE,
  ),
  'time_requested': (
    'Customer asked for another time',
    0xFF5925DC,
    0xFFF4F3FF,
    0xFFD9D6FE,
  ),
};

(String, int, int, int) bookingStatusStyle(String? status) =>
    bookingStatusStyles[status] ?? bookingStatusStyles['pending']!;

/// The status menu, in the website's words ('' = the default view).
const bookingStatusOptions = <(String, String)>[
  ('', 'Pending, assigned and waiting'),
  ('awaiting_customer', 'Waiting for customer'),
  ('pending', 'Pending'),
  ('assigned', 'Assigned'),
  ('cancelled', 'Cancelled'),
  ('completed', 'Completed'),
];

const bookingTimingOptions = <(String, String)>[
  ('', 'All timing'),
  ('immediate', 'Now'),
  ('scheduled', 'Scheduled'),
];

/// GET /service-requests query: search always, status and timing when set.
Map<String, String> bookingListQuery({
  String search = '',
  String status = '',
  String timing = '',
}) => {
  'search': search.trim(),
  if (status.isNotEmpty) 'status': status,
  if (timing.isNotEmpty) 'timing': timing,
};

/// Minutes a booking with no job has waited, counted from now (not frozen
/// at load). Null when it is not waiting.
int? bookingWaitingMinutes(Map<String, dynamic> row, DateTime now) {
  if (row['status'] != 'pending') return null;
  final job = row['job_id'];
  if (job != null && job.toString().isNotEmpty) return null;
  final created = DateTime.tryParse('${row['createdAt'] ?? ''}');
  if (created == null) {
    final w = row['waiting_minutes'];
    return w is num ? w.toInt() : null;
  }
  final m = now.difference(created).inMinutes;
  return m < 0 ? 0 : m;
}

/// "12 min", "1 h", "1 h 5 min".
String bookingWaitingLabel(int minutes) {
  if (minutes < 60) return '$minutes min';
  final h = minutes ~/ 60;
  final m = minutes % 60;
  return m == 0 ? '$h h' : '$h h $m min';
}

/// Late once it has waited the server's "unanswered" minutes; the row's own
/// flag when the server sent no limit.
bool bookingIsLate(Map<String, dynamic> row, int waited, num? unansweredAfter) {
  if (unansweredAfter != null && unansweredAfter > 0) {
    return waited >= unansweredAfter;
  }
  return row['unanswered'] == true;
}

/// "#6B143268", or "Not booked yet" for an offer.
String bookingRef(Map<String, dynamic> row) {
  if (isBookingOffer(row)) return 'Not booked yet';
  final id = (row['service_request_id'] ?? row['_id'] ?? '').toString();
  if (id.isEmpty) return '#';
  return '#${(id.length > 8 ? id.substring(id.length - 8) : id).toUpperCase()}';
}

String _known(dynamic v) {
  final s = (v ?? '').toString().trim();
  return s == 'Unknown' || s == 'null' ? '' : s;
}

/// Year, colour, make, model (as the website), then the plate.
String bookingVehicle(Map<String, dynamic> row) {
  final v = row['vehicle'];
  if (v is! Map) return '';
  return [
    v['year'],
    v['color'],
    v['make'],
    v['model'],
    v['plate'],
  ].map(_known).where((s) => s.isNotEmpty).join(' ');
}

/// The address the customer gave, else where the pin came from.
String bookingPlace(Map<String, dynamic> row) {
  final loc = row['location'];
  if (loc is! Map) return '';
  final address = (loc['address'] ?? '').toString().trim();
  if (address.isNotEmpty) return address;
  return loc['source'] == 'pin' ? 'Pin on the map' : 'The phone’s location';
}

/// "1 photo" / "3 photos".
String bookingPhotosLabel(int count) =>
    count == 1 ? '1 photo' : '$count photos';

/// Can staff open (or make) the booking's lead from the row?
bool bookingCanOpenLead(Map<String, dynamic> row) {
  final lead = (row['lead_id'] ?? '').toString();
  return row['status'] == 'pending' || lead.isNotEmpty;
}
