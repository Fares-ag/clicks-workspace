import 'package:intl/intl.dart';

import '../../core/auth/staff_countries.dart';

/// Pure logic of the Data Analysis page, the same rules as the website's
/// `pages/DataAnalysis/DataAnalysis.jsx` and `DataAnalysisCharts.jsx`.

class DaApi {
  DaApi._();
  static const base = '/data-analysis';
  static const dashboard = '$base/dashboard';
  static const issues = '$base/issues';
  static const vehicles = '$base/vehicles';
  static const customers = '$base/customers';
  static const services = '$base/services';
  static const sources = '$base/sources';
  static const time = '$base/time';
  static const locations = '$base/locations';
  static const crosstabs = '$base/crosstabs';
  static const jobs = '$base/jobs';
  static const catalogs = '$base/catalogs';
  static const quality = '$base/quality';
  static const qualityPreview = '$base/quality/preview';
  static const qualityApply = '$base/quality/apply';
  static const qualityAliases = '$base/quality/aliases';
  static const export = '$base/export';
  static const sourceList = '/sources';
}

class DaTab {
  const DaTab(this.id, this.label);
  final String id;
  final String label;
}

const kDaTabs = <DaTab>[
  DaTab('overview', 'Overview'),
  DaTab('issues', 'Issues'),
  DaTab('vehicles', 'Vehicles'),
  DaTab('customers', 'Customers'),
  DaTab('services', 'Services'),
  DaTab('sources', 'Sources & time'),
  DaTab('locations', 'Locations'),
  DaTab('quality', 'Data quality'),
  DaTab('jobs', 'Jobs'),
];

class DaPreset {
  const DaPreset(this.id, this.label, this.days);
  final String id;
  final String label;
  final int? days;
}

const kDaPresets = <DaPreset>[
  DaPreset('30d', '30 days', 30),
  DaPreset('90d', '90 days', 90),
  DaPreset('12m', '12 months', 365),
  DaPreset('all', 'All time', null),
];

const kQualityFields = <String>[
  'issue',
  'vehicle',
  'jobType',
  'customerName',
  'location',
  'plate',
];

String _ymd(DateTime d) => DateFormat('yyyy-MM-dd').format(d);

/// `from` / `to` (yyyy-MM-dd, phone calendar) for a date preset.
({String from, String to}) rangeFromPreset(String preset, {DateTime? now}) {
  if (preset == 'all') return (from: '', to: '');
  var days = 365;
  for (final p in kDaPresets) {
    if (p.id == preset && p.days != null) days = p.days!;
  }
  final to = now ?? DateTime.now();
  final from = DateTime(to.year, to.month, to.day - days);
  return (from: _ymd(from), to: _ymd(to));
}

/// The query as the website sends it: empty values are left out.
Map<String, dynamic> cleanQuery(Map<String, dynamic> params) {
  final out = <String, dynamic>{};
  params.forEach((k, v) {
    if (v == null) return;
    if (v is String && v.isEmpty) return;
    out[k] = v is bool ? v.toString() : v;
  });
  return out;
}

String queryKey(String url, Map<String, dynamic> query) {
  final keys = query.keys.toList()..sort();
  return '$url?${keys.map((k) => '$k=${query[k]}').join('&')}';
}

double numOf(dynamic v) {
  if (v is num) return v.toDouble();
  return double.tryParse(v?.toString() ?? '') ?? 0;
}

final _num = NumberFormat('#,##0.###', 'en');
final _whole = NumberFormat('#,##0', 'en');
final _money = NumberFormat('#,##0.##', 'en');

/// The currency of the country the app works in (QAR when not known).
String get currencyCode => currentCurrency();

String formatNumber(dynamic v) => _num.format(numOf(v));

/// Chart money: whole units, as the website's charts.
String formatMoney(dynamic v) => '$currencyCode ${_whole.format(numOf(v))}';

/// Table money: as stored, as the website's tables.
String money(dynamic v) => '$currencyCode ${_money.format(numOf(v))}';

String compactNumber(double n) {
  final a = n.abs();
  String trim(double x) =>
      x == x.roundToDouble() ? x.toStringAsFixed(0) : x.toStringAsFixed(1);
  if (a >= 1000000) return '${trim(n / 1000000)}M';
  if (a >= 1000) return '${trim(n / 1000)}k';
  return n.round().toString();
}

String formatHour(int hour) => '${hour.toString().padLeft(2, '0')}:00';

String formatMinutes(dynamic minutes) {
  if (minutes == null) return '—';
  final m = numOf(minutes).round();
  if (m < 60) return '$m min';
  return '${m ~/ 60} h ${(m % 60).toString().padLeft(2, '0')} min';
}

const kWeekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const kWeekdaysLong = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

String weekdayLong(dynamic weekday1, [dynamic fallback]) {
  final i = numOf(weekday1).round() - 1;
  if (i >= 0 && i < 7) return kWeekdaysLong[i];
  return fallback?.toString() ?? '';
}

const _paymentLabels = {
  'cash': 'Cash',
  'card': 'Card',
  'fawran': 'Fawran',
  'wallet': 'Wallet',
  'membership': 'Membership',
  'waived': 'Waived',
  'pay_later': 'Pay later',
};

String paymentLabel(dynamic method) {
  final m = method?.toString() ?? '';
  if (m.isEmpty || m == 'unknown') return 'Not recorded';
  return _paymentLabels[m] ?? m.replaceAll('_', ' ');
}

const _coverageLabels = {
  'issueMatched': 'issue matched',
  'vehicleMatched': 'vehicle matched',
  'hasPlate': 'has plate',
  'hasCoords': 'has coords',
};

String coverageLabel(String key) =>
    _coverageLabels[key] ??
    key.replaceAllMapped(RegExp('([A-Z])'), (m) => ' ${m[1]}').toLowerCase();

List<Map> mapList(dynamic v) =>
    v is List ? v.whereType<Map>().toList() : const [];

/// Adds each row's share of the total, for lists the server sends without one.
List<Map> withShare(dynamic rows, [String key = 'count']) {
  final list = mapList(rows);
  final total = list.fold<double>(0, (s, r) => s + numOf(r[key]));
  return [
    for (final r in list)
      {
        ...r,
        'share': total == 0 ? 0 : (numOf(r[key]) / total * 1000).round() / 10,
      },
  ];
}

String shareText(dynamic share) => '${formatNumber(share)}%';

/// The heat shade steps of the website (light to dark red).
const kHeatSteps = <int>[
  0xFFFBE6E6,
  0xFFF4C4C4,
  0xFFE79A9A,
  0xFFD36A6A,
  0xFFB84040,
  0xFF981F1F,
  0xFF6E1414,
];
const kHeatEmpty = 0xFFF4F5F7;

int heatShade(double value, double max) {
  if (value <= 0) return kHeatEmpty;
  final m = max < 1 ? 1.0 : max;
  final i = (value / m * kHeatSteps.length).floor().clamp(
    0,
    kHeatSteps.length - 1,
  );
  return kHeatSteps[i];
}

/// The busiest weekday/hour, from the server or worked out of the matrix.
Map? busiestTime(Map? time) {
  if (time == null) return null;
  if (time['busiest'] is Map) return time['busiest'] as Map;
  Map? best;
  final m = time['matrix'];
  if (m is! List) return null;
  for (var d = 0; d < m.length; d++) {
    final row = m[d];
    if (row is! List) continue;
    for (var h = 0; h < row.length; h++) {
      final c = numOf(row[h]);
      if (c > 0 && (best == null || c > numOf(best['count']))) {
        best = {'weekday': d + 1, 'hour': h, 'count': c};
      }
    }
  }
  return best;
}

class Highlight {
  const Highlight(this.title, this.text);
  final String title;
  final String text;
}

/// Plain sentences worked out from the numbers on screen, as the website.
List<Highlight> buildHighlights(Map? data) {
  if (data == null || numOf(data['jobs']) == 0) return const [];
  final lines = <Highlight>[];
  final busiest =
      (data['time'] is Map) ? (data['time'] as Map)['busiest'] : null;
  if (busiest is Map && numOf(busiest['count']) > 0) {
    lines.add(
      Highlight(
        'Busiest time',
        '${weekdayLong(busiest['weekday'], busiest['label'])} around ${formatHour(numOf(busiest['hour']).round())}, '
            'with ${formatNumber(busiest['count'])} jobs in that hour over the period.',
      ),
    );
  }
  final issues = mapList(data['topIssues']);
  final issue = issues.where((r) => r['id'] != 'unmapped').firstOrNull;
  if (issue != null) {
    lines.add(
      Highlight(
        'Most common issue',
        '${issue['label']}: ${formatNumber(issue['share'])}% of jobs and ${formatMoney(issue['revenue'])} in revenue.',
      ),
    );
  }
  final priced = mapList(
    data['services'],
  ).where((r) => r['jobType'] != 'Unmapped' && numOf(r['share']) >= 3);
  Map? dearest;
  for (final r in priced) {
    if (numOf(r['avgTicket']) > numOf(dearest?['avgTicket'])) dearest = r;
  }
  if (dearest != null &&
      numOf(dearest['avgTicket']) > numOf(data['avgTicket'])) {
    lines.add(
      Highlight(
        'Highest average ticket',
        '${dearest['jobType']} at ${formatMoney(dearest['avgTicket'])} a job, against ${formatMoney(data['avgTicket'])} overall.',
      ),
    );
  }
  if (numOf(data['repeatCustomers']) > 0) {
    lines.add(
      Highlight(
        'Repeat customers',
        '${formatNumber(data['repeatRate'])}% of customers booked more than once and brought '
            '${formatNumber(data['repeatRevenueShare'])}% of the revenue.',
      ),
    );
  }
  final unmapped = issues.where((r) => r['id'] == 'unmapped').firstOrNull;
  if (unmapped != null && numOf(unmapped['share']) >= 10) {
    lines.add(
      Highlight(
        'Issue text to clean',
        '${formatNumber(unmapped['share'])}% of jobs have an issue the cleaner could not match. '
            'Approving fixes in Data quality will sharpen every chart here.',
      ),
    );
  }
  return lines.take(4).toList();
}

/// The issue x make grid: the top rows and columns by total, and the largest cell.
class MatrixData {
  const MatrixData(this.rows, this.cols, this.lookup, this.max);
  final List<({String key, String label})> rows;
  final List<({String key, String label})> cols;
  final Map<String, double> lookup;
  final double max;

  double at(String r, String c) => lookup['$r|$c'] ?? 0;
}

MatrixData prepareMatrix(Map? data, {int rowLimit = 8, int colLimit = 8}) {
  final rowTotals = <String, double>{};
  final colTotals = <String, double>{};
  final lookup = <String, double>{};
  for (final cell in mapList(data?['cells'])) {
    final r = cell['rowKey']?.toString() ?? '';
    final c = cell['colKey']?.toString() ?? '';
    final n = numOf(cell['count']);
    rowTotals[r] = (rowTotals[r] ?? 0) + n;
    colTotals[c] = (colTotals[c] ?? 0) + n;
    lookup['$r|$c'] = n;
  }
  String label(dynamic list, String key) {
    for (final item in mapList(list)) {
      if (item['key']?.toString() == key) {
        return (item['label'] ?? key).toString();
      }
    }
    return key.isEmpty ? 'Unmapped' : key;
  }

  List<String> top(Map<String, double> totals, int limit) {
    final e =
        totals.entries.toList()..sort((a, b) => b.value.compareTo(a.value));
    return e.take(limit).map((x) => x.key).toList();
  }

  final rows = [
    for (final k in top(rowTotals, rowLimit))
      (key: k, label: label(data?['rows'], k)),
  ];
  final cols = [
    for (final k in top(colTotals, colLimit))
      (key: k, label: label(data?['cols'], k)),
  ];
  var max = 0.0;
  for (final r in rows) {
    for (final c in cols) {
      final v = lookup['${r.key}|${c.key}'] ?? 0;
      if (v > max) max = v;
    }
  }
  return MatrixData(rows, cols, lookup, max);
}

/// What the "Suggested" column shows for a data-quality row.
String suggestedText(dynamic suggested) {
  if (suggested is! Map) return '—';
  String s(String k) => (suggested[k] ?? '').toString();
  final vehicle = [
    s('vehicleMake'),
    s('vehicleModel'),
  ].where((x) => x.isNotEmpty).join(' ');
  for (final v in [
    s('issue'),
    vehicle,
    s('jobType'),
    s('clientName'),
    s('areaLabel'),
    s('licensePlate'),
  ]) {
    if (v.isNotEmpty) return v;
  }
  return '—';
}
