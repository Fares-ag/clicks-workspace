import 'dart:async';

import 'package:flutter/material.dart';

import '../../core/api/dio_helper.dart';
import '../../core/components/admin_empty_state.dart';
import '../../core/components/admin_search_field.dart';
import '../../core/components/primary_button.dart';
import '../../core/helper/qatar_date.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_decorations.dart';
import '../../core/theme/app_spacing.dart';
import '../performance/csv_export.dart';
import '../performance/paged_loader.dart';
import 'technician_log_card.dart';
import 'technician_logs_filter_sheet.dart';

/// Endpoints of the website's store/technicianActivityApi.js.
class TechnicianActivityApi {
  TechnicianActivityApi._();
  static const list = '/technician-activity';
  static const filters = '/technician-activity/filters';
  static const summary = '/technician-activity/summary';
  static const export = '/technician-activity/export';
}

const _pageSize = 25;
const _summaryDays = 7;

List<LogOption> _options(dynamic raw) =>
    raw is List
        ? raw
            .whereType<Map>()
            .map(
              (m) => LogOption(
                (m['value'] ?? '').toString(),
                (m['label'] ?? m['value'] ?? '').toString(),
                (m['category'] ?? '').toString(),
              ),
            )
            .toList()
        : const [];

/// Technician Logs: every action in the technician app, with search,
/// filters, the 7-day summary and Export CSV. Full admins only.
///
/// [technicianId] shows one technician only (website `?technician=<id>`).
class TechnicianLogsScreen extends StatefulWidget {
  const TechnicianLogsScreen({super.key, this.technicianId});

  final String? technicianId;

  @override
  State<TechnicianLogsScreen> createState() => _TechnicianLogsScreenState();
}

class _TechnicianLogsScreenState extends State<TechnicianLogsScreen> {
  final _loader = PagedLoader(
    endpoint: TechnicianActivityApi.list,
    listKey: 'logs',
    limit: _pageSize,
  );
  final _scroll = ScrollController();

  bool _started = false;
  String _technicianId = '';
  String _search = '';
  LogFilters _filters = const LogFilters();

  List<LogOption> _categories = const [];
  List<LogOption> _events = const [];
  List<LogOption> _outcomes = const [];

  Map<String, dynamic>? _summary;
  bool _exporting = false;

  @override
  void initState() {
    super.initState();
    _scroll.addListener(() {
      if (_scroll.position.extentAfter < 300 && _loader.error == null) {
        _loader.loadMore();
      }
    });
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_started) return;
    _started = true;
    var id = widget.technicianId ?? '';
    if (id.isEmpty) {
      // A link like /technician-logs?technician=<id>.
      final name = ModalRoute.of(context)?.settings.name ?? '';
      id = Uri.tryParse(name)?.queryParameters['technician'] ?? '';
    }
    _technicianId = id;
    // After this build: remembered answers call setState at once.
    scheduleMicrotask(_loadAll);
  }

  @override
  void dispose() {
    _scroll.dispose();
    _loader.dispose();
    super.dispose();
  }

  Map<String, dynamic> get _query => {
    'technician_id': _technicianId,
    'category': _filters.category,
    'event': _filters.event,
    'outcome': _filters.outcome,
    if (_filters.from != null) 'from': QatarDate.toServer(_filters.from!),
    if (_filters.to != null) 'to': QatarDate.toServer(_filters.to!),
  };

  Future<void> _loadAll() async {
    if (!mounted) return;
    await Future.wait([_loadList(), _loadFilters(), _loadSummary()]);
  }

  Future<void> _loadList() => _loader.reload(search: _search, filters: _query);

  Future<void> _loadFilters() async {
    await DioHelper.getWithMemory(
      url: TechnicianActivityApi.filters,
      onData: (d) {
        if (d is! Map || !mounted) return;
        setState(() {
          _categories = _options(d['categories']);
          _events = _options(d['events']);
          _outcomes = _options(d['outcomes']);
        });
      },
    );
  }

  Future<void> _loadSummary() async {
    await DioHelper.getWithMemory(
      url: TechnicianActivityApi.summary,
      query: {
        'days': _summaryDays,
        if (_technicianId.isNotEmpty) 'technician_id': _technicianId,
      },
      onData: (d) {
        if (d is Map && mounted) {
          setState(() => _summary = Map<String, dynamic>.from(d));
        }
      },
    );
  }

  Future<void> _openFilters() async {
    final result = await showLogFilterSheet(
      context,
      current: _filters,
      categories: _categories,
      events: _events,
      outcomes: _outcomes,
    );
    if (result == null || !mounted) return;
    final dropTech = result.clearedAll && _technicianId.isNotEmpty;
    setState(() {
      _filters = result.filters;
      if (dropTech) _technicianId = '';
    });
    _loadList();
    if (dropTech) _loadSummary();
  }

  void _showEveryone() {
    setState(() {
      _filters = const LogFilters();
      _technicianId = '';
    });
    _loadList();
    _loadSummary();
  }

  void _pickEvent(String event) {
    setState(() => _filters = _filters.copyWith(event: event, category: ''));
    _loadList();
  }

  Future<void> _export() async {
    setState(() => _exporting = true);
    final q = {
      for (final e in _query.entries)
        if ('${e.value}'.isNotEmpty) e.key: e.value,
      if (_search.isNotEmpty) 'search': _search,
    };
    final day = QatarDate.toLocalDateString(DateTime.now());
    await exportCsv(
      context,
      url: TechnicianActivityApi.export,
      query: q,
      fileName: 'technician-activity-$day.csv',
      failure: 'Failed to export the log. Please try again.',
      success: 'Log exported.',
    );
    if (mounted) setState(() => _exporting = false);
  }

  int get _activeFilterCount =>
      _filters.count + (_technicianId.isNotEmpty ? 1 : 0);

  @override
  Widget build(BuildContext context) {
    final count = _activeFilterCount;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(12, 12, 12, 8),
          child: Container(
            padding: const EdgeInsets.all(AppSpacing.sm),
            decoration: AppDecorations.toolbar(),
            child: Row(
              children: [
                Expanded(
                  child: AdminSearchField(
                    hint: 'Search name, phone or typed number…',
                    onChanged: (v) {
                      _search = v;
                      _loadList();
                    },
                  ),
                ),
                const SizedBox(width: AppSpacing.sm),
                OutlinedButton.icon(
                  onPressed: _openFilters,
                  style: OutlinedButton.styleFrom(
                    minimumSize: const Size(0, 44),
                    foregroundColor:
                        count > 0 ? AppColors.primary : AppColors.textMuted,
                    side: BorderSide(
                      color:
                          count > 0 ? AppColors.primary : AppColors.inputBorder,
                    ),
                  ),
                  icon: const Icon(Icons.tune, size: 18),
                  label: Text(count > 0 ? 'Filter ($count)' : 'Filter'),
                ),
              ],
            ),
          ),
        ),
        Expanded(
          child: ListenableBuilder(
            listenable: _loader,
            builder:
                (context, _) => RefreshIndicator(
                  color: AppColors.primary,
                  onRefresh: _loadAll,
                  child: _list(),
                ),
          ),
        ),
      ],
    );
  }

  Widget _list() {
    final l = _loader;
    final footer = l.items.isNotEmpty && l.hasMore;
    final Widget body;
    if (!l.hasData && l.loading) {
      body = const Padding(
        padding: EdgeInsets.all(32),
        child: Center(child: CircularProgressIndicator(strokeWidth: 2)),
      );
    } else if (l.items.isEmpty) {
      body = Container(
        height: 220,
        decoration: AppDecorations.card(),
        child: AdminEmptyState(message: l.error ?? 'No activity found'),
      );
    } else {
      body = const SizedBox.shrink();
    }
    final showRows = l.items.isNotEmpty;
    return ListView.separated(
      controller: _scroll,
      physics: const AlwaysScrollableScrollPhysics(),
      padding: const EdgeInsets.fromLTRB(12, 0, 12, 96),
      itemCount: 1 + (showRows ? l.items.length : 1) + (footer ? 1 : 0),
      separatorBuilder: (_, _) => const SizedBox(height: 10),
      itemBuilder: (context, i) {
        if (i == 0) return _header(l);
        if (!showRows) return body;
        final r = i - 1;
        if (r < l.items.length) return TechnicianLogCard(row: l.items[r]);
        return Padding(
          padding: const EdgeInsets.all(AppSpacing.md),
          child:
              l.error != null
                  ? Column(
                    children: [
                      Text(
                        l.error!,
                        style: AdminTypography.caption.copyWith(
                          color: AppColors.danger,
                        ),
                      ),
                      if (l.hasMore)
                        PrimaryButton(
                          label: 'Try again',
                          outlined: true,
                          onPressed: l.loadMore,
                        ),
                    ],
                  )
                  : const Center(
                    child: CircularProgressIndicator(strokeWidth: 2),
                  ),
        );
      },
    );
  }

  Widget _header(PagedLoader l) {
    final s = _summary;
    final top =
        (s?['events'] is List ? s!['events'] as List : const [])
            .whereType<Map>()
            .take(5)
            .toList();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Expanded(
              child: Text(
                'Every action in the technician app — logins (including failed '
                'attempts), availability, job steps and device events.',
                style: AdminTypography.caption,
              ),
            ),
            const SizedBox(width: 8),
            PrimaryButton(
              label: _exporting ? 'Exporting…' : 'Export CSV',
              compact: true,
              outlined: true,
              loading: _exporting,
              onPressed: _exporting || l.total == 0 ? null : _export,
            ),
          ],
        ),
        if (s != null) ...[
          const SizedBox(height: 10),
          Container(
            padding: const EdgeInsets.all(12),
            decoration: AppDecorations.card(),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Expanded(
                      child: _Stat(
                        value: '${s['total'] ?? 0}',
                        label:
                            'events in the last ${s['days'] ?? _summaryDays} days',
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: _Stat(
                        value: '${s['failed_logins'] ?? 0}',
                        label: 'failed logins',
                        alert: true,
                      ),
                    ),
                  ],
                ),
                if (top.isNotEmpty) ...[
                  const SizedBox(height: 10),
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: [
                      for (final e in top)
                        ActionChip(
                          onPressed:
                              () => _pickEvent((e['event'] ?? '').toString()),
                          backgroundColor:
                              _filters.event == e['event']
                                  ? AppColors.primaryTint
                                  : AppColors.surface,
                          side: BorderSide(
                            color:
                                _filters.event == e['event']
                                    ? AppColors.primary
                                    : AppColors.border,
                          ),
                          label: Text.rich(
                            TextSpan(
                              text: '${e['label'] ?? e['event']} ',
                              children: [
                                TextSpan(
                                  text: '${e['count'] ?? 0}',
                                  style: const TextStyle(
                                    fontWeight: FontWeight.w700,
                                  ),
                                ),
                              ],
                            ),
                            style: AdminTypography.caption.copyWith(
                              color: AppColors.textPrimary,
                            ),
                          ),
                        ),
                    ],
                  ),
                ],
              ],
            ),
          ),
        ],
        if (_technicianId.isNotEmpty) ...[
          const SizedBox(height: 10),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
            decoration: BoxDecoration(
              color: AppColors.primaryTint,
              borderRadius: BorderRadius.circular(10),
              border: Border.all(color: AppColors.primaryLine),
            ),
            child: Row(
              children: [
                const Expanded(child: Text('Showing one technician only.')),
                TextButton(
                  onPressed: _showEveryone,
                  child: const Text('Show everyone'),
                ),
              ],
            ),
          ),
        ],
        if (l.error != null && l.items.isNotEmpty && !l.hasMore) ...[
          const SizedBox(height: 8),
          Text(
            l.error!,
            style: AdminTypography.caption.copyWith(color: AppColors.danger),
          ),
        ],
      ],
    );
  }
}

class _Stat extends StatelessWidget {
  const _Stat({required this.value, required this.label, this.alert = false});

  final String value;
  final String label;
  final bool alert;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(10),
      decoration: BoxDecoration(
        color: alert ? const Color(0xFFFEF3F2) : AppColors.selection,
        borderRadius: BorderRadius.circular(8),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            value,
            style: AdminTypography.heading.copyWith(
              color: alert ? const Color(0xFFB42318) : AppColors.textPrimary,
            ),
          ),
          Text(label, style: AdminTypography.caption),
        ],
      ),
    );
  }
}
