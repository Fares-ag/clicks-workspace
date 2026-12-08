/// The Jobs list's filters, query and "when" rules, as the website has them
/// (pages/JobManagement/Jobs.jsx, components/JobFilterDropdown.jsx and
/// store/jobApi.js buildJobListQueryParams). Pure Dart, so it is tested.
library;

/// The Filter menu's values (the website's EMPTY_JOB_FILTERS). Empty = any.
class JobFilters {
  const JobFilters({
    this.status = '',
    this.technician = '',
    this.dateFrom = '',
    this.dateTo = '',
    this.timeFrom = '',
    this.timeTo = '',
    this.paymentStatus = '',
    this.jobType = '',
    this.source = '',
    this.jobOrigin = '',
  });

  static const empty = JobFilters();

  final String status;

  /// The technician's full name, as the website sends it.
  final String technician;

  /// `yyyy-MM-dd` (Qatar calendar day).
  final String dateFrom;
  final String dateTo;

  /// `HH:mm`, 24-hour.
  final String timeFrom;
  final String timeTo;

  /// `paid` or `unpaid`.
  final String paymentStatus;
  final String jobType;

  /// The source's id.
  final String source;

  /// `dispatch`, `business` or `technician`.
  final String jobOrigin;

  Map<String, String> toMap() => {
    'status': status,
    'technician': technician,
    'dateFrom': dateFrom,
    'dateTo': dateTo,
    'timeFrom': timeFrom,
    'timeTo': timeTo,
    'paymentStatus': paymentStatus,
    'jobType': jobType,
    'source': source,
    'jobOrigin': jobOrigin,
  };

  /// The number on the Filter button.
  int get activeCount =>
      toMap().values.where((v) => v.trim().isNotEmpty).length;

  bool get hasDates => dateFrom.isNotEmpty || dateTo.isNotEmpty;

  JobFilters copyWith({
    String? status,
    String? technician,
    String? dateFrom,
    String? dateTo,
    String? timeFrom,
    String? timeTo,
    String? paymentStatus,
    String? jobType,
    String? source,
    String? jobOrigin,
  }) {
    return JobFilters(
      status: status ?? this.status,
      technician: technician ?? this.technician,
      dateFrom: dateFrom ?? this.dateFrom,
      dateTo: dateTo ?? this.dateTo,
      timeFrom: timeFrom ?? this.timeFrom,
      timeTo: timeTo ?? this.timeTo,
      paymentStatus: paymentStatus ?? this.paymentStatus,
      jobType: jobType ?? this.jobType,
      source: source ?? this.source,
      jobOrigin: jobOrigin ?? this.jobOrigin,
    );
  }

  @override
  bool operator ==(Object other) =>
      other is JobFilters && other.toMap().toString() == toMap().toString();

  @override
  int get hashCode => toMap().toString().hashCode;
}

/// The filters every list and count shares (not status, not the card).
void _putSharedFilters(Map<String, String> q, JobFilters f) {
  void put(String key, String value) {
    final v = value.trim();
    if (v.isNotEmpty) q[key] = v;
  }

  put('technician', f.technician);
  put('dateFrom', f.dateFrom);
  put('dateTo', f.dateTo);
  put('timeFrom', f.timeFrom);
  put('timeTo', f.timeTo);
  put('paymentStatus', f.paymentStatus);
  put('jobType', f.jobType);
  put('source', f.source);
  put('jobOrigin', f.jobOrigin);
}

/// GET /jobs query, as the website builds it: `search` is always sent, a
/// tapped count card (`kpi`) wins over the Filter menu's status.
Map<String, String> jobListQuery({
  String search = '',
  JobFilters filters = JobFilters.empty,
  String? kpi,
}) {
  final q = <String, String>{'search': search.trim()};
  if (kpi != null && kpi.isNotEmpty) {
    q['kpi'] = kpi;
  } else if (filters.status.trim().isNotEmpty) {
    q['status'] = filters.status.trim();
  }
  _putSharedFilters(q, filters);
  return q;
}

/// GET /jobs/stats query: the same search and filters, without status or card.
Map<String, String> jobStatsQuery({
  String search = '',
  JobFilters filters = JobFilters.empty,
}) {
  final q = <String, String>{'search': search.trim()};
  _putSharedFilters(q, filters);
  return q;
}

/// What the "when" line shows for a tapped card (the website's JOB_KPI_WHEN).
const jobKpiWhen = <String, ({String path, String label})>{
  'createdToday': (path: 'createdAt', label: 'Created'),
  'completedToday': (path: 'completed_at', label: 'Completed'),
  'revenueToday': (path: 'completed_at', label: 'Completed'),
  'cancelledToday': (path: 'cancelled_at', label: 'Cancelled'),
  'assigned': (path: 'assigned_at', label: 'Assigned'),
  'accepted': (path: 'accepted_at', label: 'Accepted'),
  'en_route': (path: 'en_route_at', label: 'En route'),
  'arrived': (path: 'arrived_at', label: 'Arrived'),
  'in_progress': (path: 'started_at', label: 'Started'),
  'on_hold': (path: 'on_hold_at', label: 'On hold'),
  'at_garage': (path: 'garage.sent_at', label: 'Sent to garage'),
  'returning': (path: 'garage.ready_at', label: 'Ready'),
  'pending': (path: 'dateTime', label: 'Scheduled'),
  'open': (path: 'dateTime', label: 'Scheduled'),
  'unpaid': (path: 'dateTime', label: 'Scheduled'),
};

/// `garage.sent_at` → job['garage']['sent_at'].
dynamic readJobPath(Map<String, dynamic> job, String path) {
  dynamic cur = job;
  for (final key in path.split('.')) {
    if (cur is! Map) return null;
    cur = cur[key];
  }
  return cur;
}

/// The time a card counted the job by, and its label; the scheduled time
/// (no label) when no card is tapped. Mirrors JobWhenCell.
({dynamic at, String? label, bool showScheduled}) jobWhen(
  Map<String, dynamic> job,
  String? kpi,
) {
  final meta = kpi == null ? null : jobKpiWhen[kpi];
  if (meta == null) {
    return (at: job['dateTime'], label: null, showScheduled: false);
  }
  final at = readJobPath(job, meta.path) ?? job['dateTime'];
  final scheduled = DateTime.tryParse('${job['dateTime'] ?? ''}')?.toLocal();
  final primary = DateTime.tryParse('${at ?? ''}')?.toLocal();
  final differentDay =
      scheduled != null &&
      primary != null &&
      (scheduled.year != primary.year ||
          scheduled.month != primary.month ||
          scheduled.day != primary.day);
  return (at: at, label: meta.label, showScheduled: differentDay);
}

/// "On hold: (reason)" cut at 60 characters, as the website's table.
String holdReasonLine(String reason) {
  final r = reason.trim();
  if (r.isEmpty) return '';
  return 'On hold: ${r.length > 60 ? '${r.substring(0, 60)}…' : r}';
}

/// The website's job label: the Job ID the technician typed, else
/// "#" + the last 6 characters of the id.
String jobDisplayId(Map<String, dynamic> job) {
  final ref = (job['job_reference'] ?? '').toString().trim();
  if (ref.isNotEmpty) return ref;
  final id = (job['_id'] ?? job['id'] ?? '').toString();
  if (id.isEmpty) return 'N/A';
  return '#${id.length > 6 ? id.substring(id.length - 6) : id}';
}

/// The SOS inspection fee's line under the status (InspectionFeeTag): only
/// the states where dispatch waits or must act. Null when there is none.
({String label, bool alert})? inspectionFeeTag(Map<String, dynamic> job) {
  final fee = job['inspection_fee'];
  if (fee is! Map) return null;
  final status = (fee['status'] ?? '').toString();
  final unassigned =
      job['job_status'] == 'pending' && job['assignedTechnician'] == null;
  switch (status) {
    case 'due':
      return (label: 'Awaiting inspection fee', alert: false);
    case 'expired':
      return (label: 'Fee not paid: call the customer', alert: true);
    case 'paid':
      return unassigned
          ? (label: 'Fee paid: assign a technician', alert: true)
          : null;
  }
  return null;
}

/// The website's WhatsApp "Share" text for a job.
String jobShareText(
  Map<String, dynamic> job, {
  required String location,
  required String mapsLink,
  required String vehicle,
}) {
  String or(dynamic v) {
    final s = (v ?? '').toString().trim();
    return s.isEmpty ? 'N/A' : s;
  }

  final place = (job['location_label'] ?? '').toString().trim();
  final note = (job['customer_note'] ?? '').toString().trim();
  final price = job['price'] == null ? 'N/A' : 'QR ${job['price']}';
  return [
    '*Sanad RSA Job Details*',
    '',
    '*Job ID:* ${jobDisplayId(job)}',
    '*Customer:* ${or(job['clientName'])}',
    '*Mobile:* ${or(job['clientMobileNumber'])}',
    '*Location:* ${mapsLink.isNotEmpty ? mapsLink : or(location)}',
    if (place.isNotEmpty) '*Place:* $place',
    if (note.isNotEmpty) '*Note:* $note',
    '*Vehicle:* ${vehicle.isEmpty ? 'N/A' : vehicle}',
    '*Issue:* ${or(job['issue'])}',
    '*Job type:* ${or(job['jobType'])}',
    '*Price:* $price',
  ].join('\n');
}

/// Choices in the Filter menu, in the website's words.
const jobStatusFilterOptions = <(String, String)>[
  ('pending', 'Pending'),
  ('assigned', 'Assigned'),
  ('accepted', 'Accepted'),
  ('en_route', 'En route'),
  ('arrived', 'Arrived'),
  ('in_progress', 'In progress'),
  ('on_hold', 'On hold'),
  ('completed', 'Completed'),
  ('cancelled', 'Cancelled'),
];

const jobPaymentOptions = <(String, String)>[
  ('paid', 'Paid'),
  ('unpaid', 'Unpaid'),
];

const jobOriginOptions = <(String, String)>[
  ('dispatch', 'Dispatch / admin'),
  ('business', 'Business portal'),
  ('technician', 'Technician-created'),
];

/// Every number in GET /jobs/stats, read safely.
class JobStats {
  const JobStats(this.raw);
  final Map<String, dynamic> raw;

  Map get _jobs => raw['jobs'] is Map ? raw['jobs'] as Map : const {};
  Map get _earnings =>
      raw['earnings'] is Map ? raw['earnings'] as Map : const {};
  Map get _trends => raw['trends'] is Map ? raw['trends'] as Map : const {};

  bool get scopedByDate => raw['scopedByDate'] == true;
  bool get scopedByFilters => raw['scopedByFilters'] == true;

  int count(String key) {
    final v = _jobs[key];
    if (v is num) return v.toInt();
    return int.tryParse('${v ?? ''}') ?? 0;
  }

  int get createdOrScheduled =>
      _jobs.containsKey('createdToday')
          ? count('createdToday')
          : count('total');
  int get cancelledToday =>
      _jobs.containsKey('cancelledToday')
          ? count('cancelledToday')
          : count('cancelled');

  /// Revenue reaches only full admins (the server leaves it out otherwise).
  bool get hasRevenue => _earnings.containsKey('today');
  num get revenueToday {
    final v = _earnings['today'];
    return v is num ? v : num.tryParse('${v ?? ''}') ?? 0;
  }

  num? trend(String key) {
    final v = _trends[key];
    if (v is num) return v;
    return num.tryParse('${v ?? ''}');
  }
}
