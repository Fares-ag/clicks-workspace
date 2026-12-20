import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../../core/auth/staff_countries.dart';
import '../jobs/job_list_query.dart';

/// Endpoints of the website's store/dashboardApi.js.
class DashboardApi {
  DashboardApi._();

  static const summary = '/dashboard/summary';
  static const earnings = '/dashboard/earnings';
  static const jobCompletion = '/dashboard/job-completion';
  static const technicianPerformance = '/dashboard/technician-performance';
  static const earningsByDate = '/dashboard/earnings-by-date';
}

/// The website's chart tabs, in its order.
const kTimeframes = <(String, String)>[
  ('12months', '12 months'),
  ('30days', '30 days'),
  ('7days', '7 days'),
  ('24hours', '24 hours'),
];

String timeframeLabel(String value) {
  for (final t in kTimeframes) {
    if (t.$1 == value) return t.$2;
  }
  return '24 hours';
}

int _int(dynamic v) => v is num ? v.toInt() : int.tryParse('${v ?? ''}') ?? 0;

num _num(dynamic v) => v is num ? v : num.tryParse('${v ?? ''}') ?? 0;

num? _numOrNull(dynamic v) => v is num ? v : num.tryParse('${v ?? ''}');

Map<String, dynamic> _map(dynamic v) =>
    v is Map ? Map<String, dynamic>.from(v) : <String, dynamic>{};

List<Map<String, dynamic>> _list(dynamic v) =>
    v is List
        ? v.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList()
        : <Map<String, dynamic>>[];

/// `1,234` / `1,234.5`, like the website's toLocaleString().
String formatCount(num value) => NumberFormat('#,##0.##').format(value);

/// `QAR 1,234.50`; without a [currency], the currency of the country the
/// app works in.
String formatMoney(num value, [String? currency]) =>
    '${currency ?? currentCurrency()} ${NumberFormat('#,##0.00').format(value)}';

/// Hidden system sources (website utils/systemSources.js).
bool isHiddenSourceName(String? name) =>
    (name ?? '').trim().toLowerCase() == 'historical import';

class SourceRow {
  const SourceRow({
    required this.name,
    required this.parent,
    required this.count,
    required this.percentage,
  });

  final String name;

  /// The main source of a sub-source; empty for a main source.
  final String parent;
  final int count;
  final num percentage;
}

class StatusSlice {
  const StatusSlice(this.label, this.value, this.percentage, this.color);
  final String label;
  final int value;
  final int percentage;
  final Color color;
}

/// GET /dashboard/summary, read once when it arrives (not in build).
class DashboardSummary {
  DashboardSummary._(Map<String, dynamic> d)
    : currency = (d['currency'] ?? currentCurrency()).toString(),
      jobs = _map(d['jobs']),
      techs = _map(d['technicians']),
      fleet = _map(d['fleet']),
      sos = _map(d['sos']),
      earnings = _map(d['earnings']),
      trends = _map(d['trends']),
      statsComputedAt =
          DateTime.tryParse('${d['stats_computed_at'] ?? ''}')?.toLocal(),
      sources =
          _list(_map(d['sources'])['top'])
              .where((r) => !isHiddenSourceName(r['name']?.toString()))
              .map(
                (r) => SourceRow(
                  name: (r['name'] ?? '').toString(),
                  parent: '',
                  count: _int(r['count']),
                  percentage: _num(r['percentage']),
                ),
              )
              .toList(),
      subSources =
          _list(_map(d['sources'])['subSources'])
              .where((r) => !isHiddenSourceName(r['sourceName']?.toString()))
              .map(
                (r) => SourceRow(
                  name: (r['name'] ?? r['subSource'] ?? '').toString(),
                  parent: (r['sourceName'] ?? '').toString(),
                  count: _int(r['count']),
                  percentage: _num(r['percentage']),
                ),
              )
              .toList(),
      pendingList = _list(_map(d['jobs'])['pendingList']),
      sosWaitingList = _list(_map(d['sos'])['waitingList']);

  factory DashboardSummary.fromJson(dynamic data) =>
      DashboardSummary._(_map(data));

  final String currency;
  final Map<String, dynamic> jobs;
  final Map<String, dynamic> techs;
  final Map<String, dynamic> fleet;
  final Map<String, dynamic> sos;
  final Map<String, dynamic> earnings;
  final Map<String, dynamic> trends;
  final DateTime? statsComputedAt;
  final List<SourceRow> sources;
  final List<SourceRow> subSources;
  final List<Map<String, dynamic>> pendingList;
  final List<Map<String, dynamic>> sosWaitingList;

  int get submitted => _int(jobs['total']);
  int get completed => _int(jobs['completed']);

  /// Completed today and yesterday (Qatar days), by completion time.
  int get completedToday => _int(jobs['completedToday']);
  int get completedYesterday => _int(jobs['completedYesterday']);
  int get ongoing => _int(jobs['ongoing']);
  int get onHold => _int(jobs['onHold']);
  int get pending => _int(jobs['pending']);
  int get cancelled => _int(jobs['cancelled']);
  int get enRoute => _int(jobs['enRoute']);
  int get arrived => _int(jobs['arrived']);
  int get inProgress => _int(jobs['inProgress']);

  /// Jobs with a technician who has not set off yet: assigned or accepted.
  /// The server's ongoing count (assigned, accepted, en route, arrived, in
  /// progress) less the later steps; never below 0, as each count is cached
  /// on its own and one may lag the others for a moment.
  int get assigned => math.max(0, ongoing - enRoute - arrived - inProgress);
  int get activeTechs => _int(techs['active']);
  int get techsOnline => _int(techs['online']);
  int get techsOnJob => _int(techs['onJob']);
  int get vehicles => _int(fleet['vehicles']);
  int get clients => _int(fleet['clients']);
  int get insuredVehicles => _int(fleet['insuredVehicles']);
  int get sosOpen => _int(sos['open']);

  /// SOS waiting now, for the strip at the top: the open count, or the
  /// waiting list when the (cached) count has not caught up with it yet.
  int get sosWaiting => math.max(sosOpen, sosWaitingList.length);

  /// The oldest waiting SOS (the list comes oldest first), if any.
  Map<String, dynamic>? get firstSos =>
      sosWaitingList.isEmpty ? null : sosWaitingList.first;
  num get totalEarnings => _num(earnings['totalAllTime']);
  num? get completedTrendPct => _numOrNull(trends['completedJobsPct']);
  num? get earningsTrendPct => _numOrNull(trends['earningsPct']);

  /// The website's Job Status Distribution rows and colours.
  List<StatusSlice> get statusSlices {
    int pct(int v) => submitted > 0 ? (v / submitted * 100).round() : 0;
    return [
      StatusSlice(
        'Completed',
        completed,
        pct(completed),
        const Color(0xFF039855),
      ),
      StatusSlice('Pending', pending, pct(pending), const Color(0xFFF79009)),
      StatusSlice(
        'In progress',
        ongoing,
        pct(ongoing),
        const Color(0xFF1570EF),
      ),
      StatusSlice('On hold', onHold, pct(onHold), const Color(0xFFF59E0B)),
      StatusSlice(
        'Cancelled',
        cancelled,
        pct(cancelled),
        const Color(0xFFDC6803),
      ),
    ];
  }
}

class ChartPoint {
  const ChartPoint(this.raw, this.value);

  /// The server's bucket: `2026-11`, `2026-11-26` or `2026-12-05 16:00`.
  final String raw;
  final double value;
}

/// Reads `{data: [{date, <key>}]}` from the earnings / job-completion charts.
List<ChartPoint> parseChart(dynamic body, String key) {
  return _list(_map(body)['data'])
      .map(
        (r) =>
            ChartPoint((r['date'] ?? '').toString(), _num(r[key]).toDouble()),
      )
      .toList();
}

/// Short axis label for a server bucket.
String shortChartLabel(String raw) {
  final s = raw.trim();
  final hour = RegExp(r'^\d{4}-\d{2}-\d{2}[ T](\d{2}:\d{2})').firstMatch(s);
  if (hour != null) return hour.group(1)!;
  final day = RegExp(r'^(\d{4})-(\d{2})-(\d{2})$').firstMatch(s);
  if (day != null) {
    final d = DateTime(
      int.parse(day.group(1)!),
      int.parse(day.group(2)!),
      int.parse(day.group(3)!),
    );
    return DateFormat('d MMM').format(d);
  }
  final month = RegExp(r'^(\d{4})-(\d{2})$').firstMatch(s);
  if (month != null) {
    final d = DateTime(int.parse(month.group(1)!), int.parse(month.group(2)!));
    return DateFormat('MMM yy').format(d);
  }
  return s;
}

/// Every how many points an axis label is drawn, so about [labels] fit.
int labelStep(int points, {int labels = 5}) =>
    points <= labels ? 1 : (points / labels).ceil();

class TechPerformanceRow {
  const TechPerformanceRow({
    required this.id,
    required this.name,
    required this.completed,
    required this.inProgress,
    required this.cancelled,
    required this.total,
  });

  final String id;
  final String name;
  final int completed;
  final int inProgress;
  final int cancelled;
  final int total;

  /// The website's "Acceptance Rate": (completed + in progress) / total.
  int get acceptanceRate =>
      total > 0 ? ((completed + inProgress) / total * 100).round() : 0;

  int get stacked => completed + inProgress + cancelled;
}

List<TechPerformanceRow> parseTechPerformance(dynamic body) {
  return _list(_map(body)['data'])
      .map(
        (r) => TechPerformanceRow(
          id: (r['technicianId'] ?? '').toString(),
          name: (r['name'] ?? '').toString(),
          completed: _int(r['completed']),
          inProgress: _int(r['inProgress']),
          cancelled: _int(r['cancelled']),
          total: _int(r['total']),
        ),
      )
      .toList();
}

/// A technician of GET /technicians/live-map: Online or On Job.
class LiveTechnician {
  const LiveTechnician({
    required this.id,
    required this.name,
    required this.firstName,
    required this.onJob,
  });

  final String id;

  /// First and last name.
  final String name;

  /// Under the avatar.
  final String firstName;

  /// On Job (blue dot); otherwise Online (green dot).
  final bool onJob;
}

/// Reads `{technicians: [...]}`: only Online / On Job, On Job first, each
/// group by name (so the row does not reshuffle on every read).
List<LiveTechnician> parseLiveTechnicians(dynamic body) {
  final all = <LiveTechnician>[];
  for (final t in _list(_map(body)['technicians'])) {
    final status = (t['currentStatus'] ?? '').toString().trim().toLowerCase();
    if (status != 'online' && status != 'on job') continue;
    final first = (t['firstName'] ?? '').toString().trim();
    final last = (t['lastName'] ?? '').toString().trim();
    final name = [first, last].where((p) => p.isNotEmpty).join(' ');
    all.add(
      LiveTechnician(
        id: (t['_id'] ?? t['id'] ?? '').toString(),
        name: name.isEmpty ? 'Technician' : name,
        firstName:
            first.isNotEmpty ? first : (last.isNotEmpty ? last : 'Technician'),
        onJob: status == 'on job',
      ),
    );
  }
  int byName(LiveTechnician a, LiveTechnician b) =>
      a.name.toLowerCase().compareTo(b.name.toLowerCase());
  return [
    ...all.where((t) => t.onJob).toList()..sort(byName),
    ...all.where((t) => !t.onJob).toList()..sort(byName),
  ];
}

/// "Today: not paid yet (not cancelled)": the `unpaid` count of GET
/// /jobs/stats asked with no query (today's Jobs snapshot).
int unpaidToday(dynamic body) =>
    body is Map ? JobStats(Map<String, dynamic>.from(body)).count('unpaid') : 0;

/// "1 SOS waiting" / "3 SOS waiting" (the old banner's words).
String sosWaitingTitle(int count) => '${formatCount(count)} SOS waiting';

/// The oldest caller's name, and " · In call" once someone has picked up.
String sosWaitingSubtitle(String name, {required bool inCall}) {
  final who = name.trim().isEmpty ? 'Customer' : name.trim();
  return inCall ? '$who · In call' : who;
}

/// "Today", "Yesterday" or "Dec 3", like the website's date button.
String earningsDateButtonLabel(DateTime day, {DateTime? now}) {
  final n = now ?? DateTime.now();
  final today = DateTime(n.year, n.month, n.day);
  final d = DateTime(day.year, day.month, day.day);
  if (d == today) return 'Today';
  if (d == today.subtract(const Duration(days: 1))) return 'Yesterday';
  return DateFormat('MMM d').format(d);
}

/// "+12% vs yesterday" / "-5% vs yesterday".
String trendText(num pct) =>
    '${pct >= 0 ? '+' : ''}${formatCount(pct)}% vs yesterday';

/// The website's source icons, as Material icons.
IconData sourceIcon(String? name) {
  final n = (name ?? '').toLowerCase();
  if (n.contains('google ads')) return Icons.campaign_outlined;
  if (n.contains('google')) return Icons.search;
  if (n.contains('instagram')) return Icons.camera_alt_outlined;
  if (n.contains('facebook')) return Icons.facebook;
  if (n.contains('whatsapp')) return Icons.chat_outlined;
  if (n.contains('business')) return Icons.business_outlined;
  if (n.contains('technician')) return Icons.engineering_outlined;
  if (n.contains('app') || n.contains('store')) return Icons.phone_iphone;
  return Icons.work_outline;
}
