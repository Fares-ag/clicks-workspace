/// The Leads list's filters, query and "when" rules, as the website has them
/// (pages/LeadManagement/Leads.jsx, components/LeadFilterDropdown.jsx and
/// store/leadApi.js buildLeadListQueryParams). Pure Dart, so it is tested.
library;

/// The Filter menu's values (the website's EMPTY_LEAD_FILTERS). Empty = any.
class LeadFilters {
  const LeadFilters({
    this.status = '',
    this.dateFrom = '',
    this.dateTo = '',
    this.timeFrom = '',
    this.timeTo = '',
    this.serviceType = '',
    this.source = '',
    this.leadOrigin = '',
    this.timing = '',
  });

  static const empty = LeadFilters();

  /// `open` (new + contacted + qualified) or one status.
  final String status;
  final String dateFrom;
  final String dateTo;
  final String timeFrom;
  final String timeTo;
  final String serviceType;

  /// The source's id.
  final String source;

  /// `admin`, `business` or `app`.
  final String leadOrigin;

  /// `immediate` or `scheduled`.
  final String timing;

  Map<String, String> toMap() => {
    'status': status,
    'dateFrom': dateFrom,
    'dateTo': dateTo,
    'timeFrom': timeFrom,
    'timeTo': timeTo,
    'serviceType': serviceType,
    'source': source,
    'leadOrigin': leadOrigin,
    'timing': timing,
  };

  int get activeCount =>
      toMap().values.where((v) => v.trim().isNotEmpty).length;

  bool get hasDates => dateFrom.isNotEmpty || dateTo.isNotEmpty;

  LeadFilters copyWith({
    String? status,
    String? dateFrom,
    String? dateTo,
    String? timeFrom,
    String? timeTo,
    String? serviceType,
    String? source,
    String? leadOrigin,
    String? timing,
  }) {
    return LeadFilters(
      status: status ?? this.status,
      dateFrom: dateFrom ?? this.dateFrom,
      dateTo: dateTo ?? this.dateTo,
      timeFrom: timeFrom ?? this.timeFrom,
      timeTo: timeTo ?? this.timeTo,
      serviceType: serviceType ?? this.serviceType,
      source: source ?? this.source,
      leadOrigin: leadOrigin ?? this.leadOrigin,
      timing: timing ?? this.timing,
    );
  }

  @override
  bool operator ==(Object other) =>
      other is LeadFilters && other.toMap().toString() == toMap().toString();

  @override
  int get hashCode => toMap().toString().hashCode;
}

/// GET /leads query, as the website builds it: `search` only when typed,
/// every filter that has a value, and a tapped card (`kpi`) instead of the
/// Filter menu's status.
Map<String, String> leadListQuery({
  String search = '',
  LeadFilters filters = LeadFilters.empty,
  String? kpi,
}) {
  final q = <String, String>{};
  if (search.trim().isNotEmpty) q['search'] = search.trim();
  filters.toMap().forEach((k, v) {
    if (v.trim().isNotEmpty) q[k] = v.trim();
  });
  if (kpi != null && kpi.isNotEmpty) {
    q['kpi'] = kpi;
    q.remove('status');
  }
  return q;
}

/// GET /leads/stats query: the search and every filter but status.
Map<String, String> leadStatsQuery({
  String search = '',
  LeadFilters filters = LeadFilters.empty,
}) {
  final q = leadListQuery(search: search, filters: filters);
  q.remove('status');
  return q;
}

/// The website's LEAD_KPI_WHEN: which time the list shows for a card.
const leadKpiWhen = <String, ({String path, String label})>{
  'createdToday': (path: 'createdAt', label: 'Received'),
  'convertedToday': (path: 'converted_at', label: 'Converted'),
  'lostToday': (path: 'lost_at', label: 'Lost'),
};

/// The time a card counted the lead by, with its label; received time
/// otherwise. A lost lead with no `lost_at` falls back to `updatedAt`.
({dynamic at, String? label}) leadWhen(Map<String, dynamic> lead, String? kpi) {
  final meta = kpi == null ? null : leadKpiWhen[kpi];
  if (meta == null) return (at: lead['createdAt'], label: null);
  final at =
      meta.path == 'lost_at'
          ? (lead['lost_at'] ?? lead['updatedAt'])
          : lead[meta.path];
  return (at: at ?? lead['createdAt'], label: meta.label);
}

/// "#6B143268" — the last 8 characters of the lead id, upper case.
String shortRef(dynamic id) {
  final s = (id ?? '').toString();
  if (s.isEmpty) return '#';
  return '#${(s.length > 8 ? s.substring(s.length - 8) : s).toUpperCase()}';
}

const leadStatusLabels = {
  'new': 'New',
  'contacted': 'Contacted',
  'qualified': 'Qualified',
  'converted': 'Converted',
  'lost': 'Lost',
};

String leadStatusLabel(String? s) => leadStatusLabels[s] ?? (s ?? '');

bool isOpenLeadStatus(String? s) =>
    s == 'new' || s == 'contacted' || s == 'qualified';

/// The Filter menu's choices, in the website's words.
const leadStatusFilterOptions = <(String, String)>[
  ('open', 'Open'),
  ('new', 'New'),
  ('contacted', 'Contacted'),
  ('qualified', 'Qualified'),
  ('converted', 'Converted'),
  ('lost', 'Lost'),
];

const leadOriginOptions = <(String, String)>[
  ('admin', 'Dispatch / admin'),
  ('business', 'Business portal'),
  ('app', 'Customer app'),
];

const leadTimingFilterOptions = <(String, String)>[
  ('immediate', 'Immediate'),
  ('scheduled', 'Scheduled'),
];

/// Every number in GET /leads/stats, read safely.
class LeadStats {
  const LeadStats(this.raw);
  final Map<String, dynamic> raw;

  Map get _leads => raw['leads'] is Map ? raw['leads'] as Map : const {};
  bool get scopedByDate => raw['scopedByDate'] == true;
  bool get scopedByFilters => raw['scopedByFilters'] == true;

  int count(String key) {
    final v = _leads[key];
    if (v is num) return v.toInt();
    return int.tryParse('${v ?? ''}') ?? 0;
  }
}
