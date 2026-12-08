import 'dart:convert';
import 'dart:typed_data';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';

import '../../core/api/dio_helper.dart';
import '../../core/components/dispatch_ui.dart';
import '../../core/routing/routes.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_decorations.dart';
import '../../core/theme/app_spacing.dart';
import 'data_analysis_charts.dart';
import 'data_analysis_logic.dart';

/// Data Analysis: cleaned customers, vehicles, issues, services, sources and
/// locations, as the website's Data Analysis page (`/data-analysis/*`).
///
/// Speed: each tab asks only for its own sections, all at once; each section
/// shows as soon as its answer arrives (or at once from this session's
/// memory), and the old numbers stay on screen, faded, while new filters load.
class DataAnalysisScreen extends StatefulWidget {
  const DataAnalysisScreen({super.key});

  @override
  State<DataAnalysisScreen> createState() => _DataAnalysisScreenState();
}

/// One section's answer: what is on screen, and what is being asked for.
class _Slot {
  dynamic data;
  String dataKey = '';
  String key = '';
  bool loading = false;
  String? error;
  DateTime? at;

  bool get updating => loading && data != null && dataKey != key;
}

/// Answers are kept for five minutes, as on the website.
const _keepFor = Duration(minutes: 5);

class _DataAnalysisScreenState extends State<DataAnalysisScreen> {
  String _tab = 'overview';
  String _preset = '12m';
  String _jobStatus = 'completed';
  String _sourceId = '';
  String _view = 'canonical';
  bool _excludeHistorical = true;
  String _canonicalIssueId = '';
  String _qualityField = 'issue';
  int _page = 1;
  String _expanded = '';

  final _slots = <String, _Slot>{};
  List<Map> _sources = const [];
  List<Map> _issueCatalog = const [];

  final _aliasCtrl = TextEditingController();
  String _aliasIssue = '';
  bool _aliasing = false;
  bool _exporting = false;
  bool _applying = false;
  String? _previewing;

  @override
  void initState() {
    super.initState();
    _loadTab();
    _loadLists();
  }

  @override
  void dispose() {
    _aliasCtrl.dispose();
    super.dispose();
  }

  // --- Loading -------------------------------------------------------------

  /// The filters as the website builds them (booleans kept for POST bodies).
  Map<String, dynamic> get _filterParams {
    final r = rangeFromPreset(_preset);
    return {
      'from': r.from,
      'to': r.to,
      'jobStatus': _jobStatus,
      'sourceId': _sourceId,
      'view': _view,
      'excludeHistoricalImport': _excludeHistorical,
      'canonicalIssueId': _canonicalIssueId,
      'canonicalMake': '',
    };
  }

  Map<String, dynamic> get _filters => cleanQuery(_filterParams);

  List<(String, String, Map<String, dynamic>)> _plan(String tab) {
    final f = _filters;
    final paged = {...f, 'page': _page, 'limit': 20};
    switch (tab) {
      case 'overview':
        return [('dashboard', DaApi.dashboard, f)];
      case 'issues':
        return [
          ('issues', DaApi.issues, f),
          (
            'crosstabs',
            DaApi.crosstabs,
            {...f, 'rows': 'issue', 'cols': 'make'},
          ),
        ];
      case 'vehicles':
        return [('vehicles', DaApi.vehicles, f)];
      case 'customers':
        return [
          ('customers', DaApi.customers, paged),
          ('dashboard', DaApi.dashboard, f),
        ];
      case 'services':
        return [('services', DaApi.services, f)];
      case 'sources':
        return [('sources', DaApi.sources, f), ('time', DaApi.time, f)];
      case 'locations':
        return [('locations', DaApi.locations, f)];
      case 'quality':
        return [
          (
            'quality',
            DaApi.quality,
            {...f, 'field': _qualityField, 'page': _page, 'limit': 20},
          ),
        ];
      case 'jobs':
        return [('jobs', DaApi.jobs, paged)];
    }
    return const [];
  }

  /// Starts every section of the tab at once; none waits for another.
  Future<void> _loadTab({bool force = false}) => Future.wait([
    for (final (name, url, query) in _plan(_tab))
      _load(name, url, query, force: force),
  ]);

  Future<void> _load(
    String name,
    String url,
    Map<String, dynamic> query, {
    bool force = false,
  }) async {
    final key = queryKey(url, query);
    final slot = _slots.putIfAbsent(name, _Slot.new);
    final fresh =
        slot.at != null && DateTime.now().difference(slot.at!) < _keepFor;
    if (!force &&
        slot.key == key &&
        (slot.loading || (slot.dataKey == key && fresh))) {
      return;
    }
    slot
      ..key = key
      ..loading = true
      ..error = null;
    if (mounted) setState(() {});
    final res = await DioHelper.getWithMemory(
      url: url,
      query: query,
      onData: (d) {
        if (!mounted || slot.key != key) return;
        setState(() {
          slot.data = d;
          slot.dataKey = key;
        });
      },
    );
    if (!mounted || slot.key != key) return;
    setState(() {
      slot.loading = false;
      if (DioHelper.isOk(res)) {
        slot.at = DateTime.now();
      } else {
        slot.error =
            DioHelper.errorMessage(res) ?? 'Failed to load data analysis.';
      }
    });
  }

  /// The filter lists (sources, issues), loaded beside the first tab.
  void _loadLists() {
    DioHelper.getWithMemory(
      url: DaApi.sourceList,
      onData: (d) {
        if (!mounted || d is! Map) return;
        setState(() {
          _sources =
              mapList(d['sources'])
                  .where(
                    (s) =>
                        (s['mainSourceName'] ?? '')
                            .toString()
                            .trim()
                            .toLowerCase() !=
                        'historical import',
                  )
                  .toList();
        });
      },
    );
    DioHelper.getWithMemory(
      url: DaApi.catalogs,
      onData: (d) {
        if (!mounted || d is! Map) return;
        setState(() => _issueCatalog = mapList(d['issues']));
      },
    );
  }

  /// After a fix is applied every number may change (the website drops all
  /// its Data Analysis answers too).
  void _invalidateAll() {
    for (final s in _slots.values) {
      s.at = null;
    }
    _loadTab(force: true);
  }

  void _setFilter(VoidCallback change) {
    setState(() {
      change();
      _page = 1;
    });
    _loadTab();
  }

  void _setTab(String id) {
    setState(() {
      _tab = id;
      _page = 1;
      _expanded = '';
    });
    _loadTab();
  }

  void _setPage(int page) {
    setState(() => _page = page);
    _loadTab();
  }

  Map? _data(String name) {
    final d = _slots[name]?.data;
    return d is Map ? d : null;
  }

  // --- Actions -----------------------------------------------------------------

  Future<void> _export() async {
    final dataset = _tab == 'overview' ? 'issues' : _tab;
    setState(() => _exporting = true);
    final res = await DioHelper.getBytes(
      url: DaApi.export,
      query: {..._filters, 'dataset': dataset},
    );
    if (!mounted) return;
    setState(() => _exporting = false);
    if (!DioHelper.isOk(res) || res.data == null) {
      showToast(
        context,
        'Export failed (${res.statusCode ?? 0}). Try again.',
        error: true,
      );
      return;
    }
    try {
      final saved = await FilePicker.saveFile(
        fileName: 'data-analysis-$dataset.csv',
        bytes: Uint8List.fromList(res.data!),
        mimeType: 'text/csv',
      );
      if (mounted && saved != null) showToast(context, 'CSV saved');
    } catch (_) {
      if (mounted) {
        showToast(context, 'This phone could not save the file.', error: true);
      }
    }
  }

  Future<void> _openPreview(Map row) async {
    final id = jsonEncode(row['raw']);
    setState(() => _previewing = id);
    final res = await DioHelper.postData(
      url: DaApi.qualityPreview,
      data: {
        ..._filterParams,
        'field': _qualityField,
        'raw': row['raw'],
        'canonical': row['suggested'],
      },
    );
    if (!mounted) return;
    setState(() => _previewing = null);
    if (!reportResult(context, res, failure: 'Preview failed')) return;
    final result = res.data is Map ? res.data as Map : const {};
    final apply = await showDialog<bool>(
      context: context,
      builder: (ctx) {
        final error = (result['error'] ?? '').toString();
        final pretty = const JsonEncoder.withIndent(
          '  ',
        ).convert(result['wouldChange'] ?? row['suggested']);
        return AlertDialog(
          title: const Text('Preview apply'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(
                  '${formatNumber(result['matchedCount'])} jobs match this raw value.${error.isNotEmpty ? ' $error' : ''}',
                ),
                const SizedBox(height: 10),
                Container(
                  padding: const EdgeInsets.all(10),
                  color: AppColors.selection,
                  child: Text(
                    pretty,
                    style: const TextStyle(
                      fontFamily: 'monospace',
                      fontSize: 12,
                    ),
                  ),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx, false),
              child: const Text('Cancel'),
            ),
            FilledButton(
              onPressed:
                  error.isNotEmpty ? null : () => Navigator.pop(ctx, true),
              child: const Text('Apply'),
            ),
          ],
        );
      },
    );
    if (apply != true || !mounted) return;
    setState(() => _applying = true);
    final applied = await DioHelper.postData(
      url: DaApi.qualityApply,
      data: {
        ..._filterParams,
        'field': _qualityField,
        'raw': row['raw'],
        'canonical': row['suggested'],
        'alsoUpdateLeads': true,
        'matchedCount': result['matchedCount'],
      },
    );
    if (!mounted) return;
    setState(() => _applying = false);
    if (reportResult(
      context,
      applied,
      success: 'Fix applied',
      failure: 'Apply failed',
    )) {
      _invalidateAll();
    }
  }

  Future<void> _saveAlias() async {
    final alias = _aliasCtrl.text.trim();
    if (alias.isEmpty || _aliasIssue.isEmpty) return;
    setState(() => _aliasing = true);
    final res = await DioHelper.postData(
      url: DaApi.qualityAliases,
      data: {'field': 'issue', 'alias': alias, 'canonicalIssueId': _aliasIssue},
    );
    if (!mounted) return;
    setState(() => _aliasing = false);
    if (reportResult(
      context,
      res,
      success: 'Alias saved',
      failure: 'Could not save the alias',
    )) {
      _aliasCtrl.clear();
      _invalidateAll();
    }
  }

  void _openJob(String id) {
    if (id.isEmpty) return;
    Navigator.of(context).pushNamed(Routes.jobDetailPath(id));
  }

  Future<String?> _pick(
    String title,
    List<(String, String)> options,
    String selected,
  ) {
    return showModalBottomSheet<String>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      showDragHandle: true,
      builder:
          (ctx) => ConstrainedBox(
            constraints: BoxConstraints(
              maxHeight: MediaQuery.sizeOf(ctx).height * 0.75,
            ),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Padding(
                  padding: const EdgeInsets.fromLTRB(20, 0, 20, 8),
                  child: Text(title, style: AdminTypography.heading),
                ),
                Flexible(
                  child: ListView(
                    shrinkWrap: true,
                    padding: const EdgeInsets.only(bottom: 16),
                    children: [
                      for (final o in options)
                        ListTile(
                          title: Text(o.$2),
                          selected: o.$1 == selected,
                          selectedColor: AppColors.primary,
                          trailing:
                              o.$1 == selected
                                  ? const Icon(
                                    Icons.check,
                                    color: AppColors.primary,
                                  )
                                  : null,
                          onTap: () => Navigator.pop(ctx, o.$1),
                        ),
                    ],
                  ),
                ),
              ],
            ),
          ),
    );
  }

  // --- Build -------------------------------------------------------------------

  @override
  Widget build(BuildContext context) {
    final sections =
        _plan(_tab).map((s) => _slots[s.$1]).whereType<_Slot>().toList();
    final updating = sections.any((s) => s.updating);
    final error = sections.map((s) => s.error).whereType<String>().firstOrNull;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        _tabBar(updating),
        Expanded(
          child: RefreshIndicator(
            onRefresh: () => _loadTab(force: true),
            child: ListView(
              padding: const EdgeInsets.fromLTRB(
                AppSpacing.md,
                AppSpacing.sm,
                AppSpacing.md,
                AppSpacing.xxl,
              ),
              children: [
                _filtersCard(),
                if (error != null)
                  Container(
                    margin: const EdgeInsets.only(bottom: AppSpacing.md),
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: const Color(0xFFFEF3F2),
                      borderRadius: BorderRadius.circular(AppRadii.md),
                      border: Border.all(color: const Color(0xFFFECDCA)),
                    ),
                    child: Row(
                      children: [
                        Expanded(
                          child: Text(
                            error,
                            style: AdminTypography.caption.copyWith(
                              color: AppColors.danger,
                            ),
                          ),
                        ),
                        TextButton(
                          onPressed: () => _loadTab(force: true),
                          child: const Text('Try again'),
                        ),
                      ],
                    ),
                  ),
                AnimatedOpacity(
                  duration: const Duration(milliseconds: 150),
                  opacity: updating ? 0.55 : 1,
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: _tabBody(),
                  ),
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }

  Widget _tabBar(bool updating) {
    return Container(
      decoration: const BoxDecoration(
        color: AppColors.surface,
        border: Border(bottom: BorderSide(color: AppColors.border)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.fromLTRB(
              AppSpacing.md,
              8,
              AppSpacing.md,
              8,
            ),
            child: Row(
              children: [
                for (final t in kDaTabs)
                  Padding(
                    padding: const EdgeInsets.only(right: 8),
                    child: ChoiceChip(
                      label: Text(t.label),
                      selected: _tab == t.id,
                      onSelected: (_) => _setTab(t.id),
                    ),
                  ),
              ],
            ),
          ),
          SizedBox(
            height: 2,
            child:
                updating ? const LinearProgressIndicator(minHeight: 2) : null,
          ),
        ],
      ),
    );
  }

  Widget _pill(String label, bool active, VoidCallback onTap) {
    final color = active ? AppColors.primary : AppColors.textMuted;
    return Material(
      color: active ? AppColors.primaryTint : AppColors.surface,
      borderRadius: BorderRadius.circular(999),
      child: InkWell(
        borderRadius: BorderRadius.circular(999),
        onTap: onTap,
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(999),
            border: Border.all(
              color: active ? AppColors.primary : AppColors.border,
            ),
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 160),
                child: Text(
                  label,
                  overflow: TextOverflow.ellipsis,
                  style: AdminTypography.caption.copyWith(
                    fontWeight: FontWeight.w600,
                    color: color,
                  ),
                ),
              ),
              Icon(Icons.arrow_drop_down, size: 18, color: color),
            ],
          ),
        ),
      ),
    );
  }

  Widget _filtersCard() {
    final sourceName =
        _sources
            .where((s) => s['_id']?.toString() == _sourceId)
            .map((s) => s['mainSourceName']?.toString())
            .firstOrNull ??
        'All sources';
    final issueName =
        _issueCatalog
            .where((s) => s['id']?.toString() == _canonicalIssueId)
            .map((s) => s['label']?.toString())
            .firstOrNull ??
        (_canonicalIssueId.isEmpty ? 'All issues' : _canonicalIssueId);
    return Container(
      margin: const EdgeInsets.only(bottom: AppSpacing.md),
      padding: const EdgeInsets.all(12),
      decoration: AppDecorations.card(),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            'Numbers use cleaned values by default. Toggle raw to see stored text, or open Data quality to approve fixes.',
            style: AdminTypography.caption.copyWith(color: AppColors.muted),
          ),
          const SizedBox(height: 10),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              for (final p in kDaPresets)
                ChoiceChip(
                  label: Text(p.label),
                  selected: _preset == p.id,
                  onSelected: (_) => _setFilter(() => _preset = p.id),
                ),
            ],
          ),
          const SizedBox(height: 10),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              _pill(
                _jobStatus == 'completed' ? 'Completed' : 'All statuses',
                _jobStatus != 'completed',
                () async {
                  final v = await _pick('Job status', const [
                    ('completed', 'Completed'),
                    ('all', 'All statuses'),
                  ], _jobStatus);
                  if (v != null) _setFilter(() => _jobStatus = v);
                },
              ),
              _pill(sourceName, _sourceId.isNotEmpty, () async {
                final v = await _pick('Source', [
                  ('', 'All sources'),
                  for (final s in _sources)
                    (
                      s['_id'].toString(),
                      (s['mainSourceName'] ?? '').toString(),
                    ),
                ], _sourceId);
                if (v != null) _setFilter(() => _sourceId = v);
              }),
              _pill(issueName, _canonicalIssueId.isNotEmpty, () async {
                final v = await _pick('Issue', [
                  ('', 'All issues'),
                  for (final s in _issueCatalog)
                    (s['id'].toString(), (s['label'] ?? '').toString()),
                ], _canonicalIssueId);
                if (v != null) _setFilter(() => _canonicalIssueId = v);
              }),
            ],
          ),
          const SizedBox(height: 6),
          InkWell(
            onTap:
                () =>
                    _setFilter(() => _excludeHistorical = !_excludeHistorical),
            child: Row(
              children: [
                Checkbox(
                  value: _excludeHistorical,
                  visualDensity: VisualDensity.compact,
                  onChanged:
                      (v) => _setFilter(() => _excludeHistorical = v ?? true),
                ),
                Expanded(
                  child: Text(
                    'Hide historical import',
                    style: AdminTypography.caption.copyWith(
                      color: AppColors.textPrimary,
                    ),
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 4),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              SegmentedButton<String>(
                showSelectedIcon: false,
                style: const ButtonStyle(
                  visualDensity: VisualDensity.compact,
                  tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                ),
                segments: const [
                  ButtonSegment(value: 'canonical', label: Text('Canonical')),
                  ButtonSegment(value: 'raw', label: Text('Raw')),
                ],
                selected: {_view},
                onSelectionChanged: (s) => _setFilter(() => _view = s.first),
              ),
              SmallAction(
                label: 'Export CSV',
                icon: Icons.download_outlined,
                loading: _exporting,
                onPressed: _export,
              ),
            ],
          ),
        ],
      ),
    );
  }

  Widget _skeleton({int blocks = 3}) => Column(
    children: [
      for (var i = 0; i < blocks; i++)
        Container(
          height: i == 0 ? 110 : 220,
          margin: const EdgeInsets.only(bottom: AppSpacing.md),
          decoration: BoxDecoration(
            color: AppColors.selection,
            borderRadius: BorderRadius.circular(AppRadii.lg),
          ),
        ),
    ],
  );

  /// The section's data, or a placeholder while it has never loaded.
  Widget _section(
    String name,
    Widget Function(Map data) build, {
    int blocks = 1,
  }) {
    final slot = _slots[name];
    final d = _data(name);
    if (d != null) return build(d);
    if (slot?.error != null) return const SizedBox.shrink();
    return _skeleton(blocks: blocks);
  }

  List<Widget> _tabBody() {
    switch (_tab) {
      case 'overview':
        return [_section('dashboard', _overview, blocks: 4)];
      case 'issues':
        return [
          _section('issues', _issuesList),
          _section(
            'crosstabs',
            (d) => MatrixCard(
              title: 'Issue × make',
              subtitle: 'Which issues come with which cars',
              data: d,
            ),
          ),
        ];
      case 'vehicles':
        return [_section('vehicles', _vehicles, blocks: 2)];
      case 'customers':
        return [
          _section('dashboard', (d) => CustomersCard(data: d)),
          _section('customers', _customers, blocks: 2),
        ];
      case 'services':
        return [_section('services', _services, blocks: 2)];
      case 'sources':
        return [
          _section(
            'sources',
            (d) => DaCard(
              title: 'Sources',
              subtitle: 'Where the jobs came from',
              child: BarList(
                rows: withShare(d['items']),
                labelKey: 'name',
                labelTitle: 'Source',
                limit: 20,
                columns: [
                  shareColumn,
                  revenueColumn,
                  DaColumn(
                    'Top issue',
                    (r) => (r['topIssue'] ?? '—').toString(),
                  ),
                ],
              ),
            ),
          ),
          _section('time', _time, blocks: 3),
        ];
      case 'locations':
        return [
          _section(
            'locations',
            (d) => DaCard(
              title: 'Areas',
              subtitle: 'Jobs by area, with how each area was recognised',
              child: BarList(
                rows: withShare(d['items']),
                labelKey: 'areaLabel',
                labelTitle: 'Area',
                limit: 60,
                columns: [
                  shareColumn,
                  DaColumn('Match', (r) => (r['method'] ?? '—').toString()),
                ],
              ),
            ),
          ),
        ];
      case 'quality':
        return [_section('quality', _quality, blocks: 2)];
      case 'jobs':
        return [_section('jobs', _jobs, blocks: 2)];
    }
    return const [];
  }

  // --- Overview ----------------------------------------------------------------

  Widget _overview(Map board) {
    final trend = board['trend'] is Map ? board['trend'] as Map : null;
    final items = mapList(trend?['items']);
    final changes = board['changes'] is Map ? board['changes'] as Map : null;
    final coverage =
        board['coverage'] is Map ? board['coverage'] as Map : const {};
    final time = board['time'] is Map ? board['time'] as Map : null;
    final tiles = [
      KpiTile(
        label: 'Jobs',
        value: formatNumber(board['jobs']),
        change: changes?['jobs'],
        spark: [for (final r in items) numOf(r['jobs'])],
      ),
      KpiTile(
        label: 'Revenue',
        value: money(board['revenue']),
        change: changes?['revenue'],
        spark: [for (final r in items) numOf(r['revenue'])],
      ),
      KpiTile(
        label: 'Avg ticket',
        value: money(board['avgTicket']),
        change: changes?['avgTicket'],
        spark: [
          for (final r in items)
            if (numOf(r['jobs']) > 0) numOf(r['avgTicket']),
        ],
      ),
      KpiTile(
        label: 'Customers',
        value: formatNumber(board['uniqueCustomers']),
        change: changes?['uniqueCustomers'],
      ),
      KpiTile(
        label: 'Repeat rate',
        value: '${formatNumber(board['repeatRate'])}%',
        note:
            '${formatNumber(board['repeatCustomers'])} customers booked again',
      ),
    ];
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        LayoutBuilder(
          builder: (context, c) {
            final w = (c.maxWidth - 10) / 2;
            return Wrap(
              spacing: 10,
              runSpacing: 10,
              children: [for (final t in tiles) SizedBox(width: w, child: t)],
            );
          },
        ),
        const SizedBox(height: AppSpacing.md),
        if (coverage.isNotEmpty)
          Container(
            margin: const EdgeInsets.only(bottom: AppSpacing.md),
            padding: const EdgeInsets.all(12),
            decoration: AppDecorations.card(),
            child: LayoutBuilder(
              builder:
                  (context, c) => Wrap(
                    spacing: 12,
                    runSpacing: 10,
                    children: [
                      for (final e in coverage.entries)
                        SizedBox(
                          width: (c.maxWidth - 12) / 2,
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text.rich(
                                TextSpan(
                                  children: [
                                    TextSpan(
                                      text: '${formatNumber(e.value)}% ',
                                      style: const TextStyle(
                                        fontWeight: FontWeight.w700,
                                      ),
                                    ),
                                    TextSpan(
                                      text: coverageLabel(e.key.toString()),
                                    ),
                                  ],
                                ),
                                style: AdminTypography.caption.copyWith(
                                  color: AppColors.textPrimary,
                                ),
                              ),
                              const SizedBox(height: 4),
                              ClipRRect(
                                borderRadius: BorderRadius.circular(3),
                                child: LinearProgressIndicator(
                                  value: (numOf(e.value) / 100).clamp(0.0, 1.0),
                                  minHeight: 5,
                                  color: AppColors.primary,
                                  backgroundColor: AppColors.border,
                                ),
                              ),
                            ],
                          ),
                        ),
                    ],
                  ),
            ),
          ),
        if (board['sampled'] == true)
          Padding(
            padding: const EdgeInsets.only(bottom: AppSpacing.md),
            child: Text(
              'This period has more jobs than one screen can summarise: the charts use the most recent 60,000.',
              style: AdminTypography.caption.copyWith(color: AppColors.warning),
            ),
          ),
        HighlightsCard(data: board),
        TrendCard(trend: trend),
        DaCard(
          title: 'Top issues',
          subtitle: 'What customers called about',
          child: BarList(
            rows: mapList(board['topIssues']),
            labelKey: 'label',
            labelTitle: 'Issue',
            subKey: 'jobType',
            columns: [shareColumn, revenueColumn],
          ),
        ),
        DaCard(
          title: 'Services',
          subtitle: 'Jobs by service type, with what a job brings in',
          child: BarList(
            rows: mapList(board['services']),
            labelKey: 'jobType',
            labelTitle: 'Service',
            columns: [shareColumn, ticketColumn],
          ),
        ),
        BusyTimesCard(time: time),
        DaCard(
          title: 'Sources',
          subtitle: 'Where the jobs came from',
          child: BarList(
            rows: mapList(board['sources']),
            labelKey: 'name',
            labelTitle: 'Source',
            columns: [shareColumn, revenueColumn],
          ),
        ),
        DaCard(
          title: 'Top areas',
          subtitle: 'Where the jobs were',
          child: BarList(
            rows: mapList(board['topAreas']),
            labelKey: 'areaLabel',
            labelTitle: 'Area',
            columns: [shareColumn],
          ),
        ),
        DaCard(
          title: 'Top makes',
          subtitle: 'Which cars we served',
          child: BarList(
            rows: mapList(board['topMakes']),
            labelKey: 'make',
            labelTitle: 'Make',
            columns: [shareColumn],
          ),
        ),
        DaCard(
          title: 'Payment methods',
          subtitle: 'How customers paid',
          child: BarList(
            rows: [
              for (final r in mapList(board['payments']))
                {...r, 'name': paymentLabel(r['method'])},
            ],
            labelKey: 'name',
            labelTitle: 'Method',
            columns: [shareColumn],
          ),
        ),
        SpeedCard(
          durations:
              board['durations'] is Map ? board['durations'] as Map : null,
          statuses: board['statuses'] is Map ? board['statuses'] as Map : null,
        ),
        RatingsCard(
          ratings: board['ratings'] is Map ? board['ratings'] as Map : null,
        ),
        CustomersCard(data: board),
        TechniciansCard(technicians: board['technicians']),
      ],
    );
  }

  // --- Other tabs ----------------------------------------------------------------

  Widget _rowCard({required List<Widget> children, VoidCallback? onTap}) =>
      Padding(
        padding: const EdgeInsets.only(bottom: 8),
        child: DispatchCard(
          onTap: onTap,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: children,
          ),
        ),
      );

  Widget _kv(String k, String v) => Padding(
    padding: const EdgeInsets.only(top: 2),
    child: Text.rich(
      TextSpan(
        children: [
          TextSpan(
            text: '$k: ',
            style: const TextStyle(color: AppColors.muted),
          ),
          TextSpan(text: v.trim().isEmpty ? '—' : v),
        ],
      ),
      style: AdminTypography.caption.copyWith(color: AppColors.textPrimary),
    ),
  );

  Widget _issuesList(Map d) {
    final items = mapList(d['items']);
    final max = items.fold<double>(
      1,
      (m, r) => numOf(r['count']) > m ? numOf(r['count']) : m,
    );
    return DaCard(
      title: 'Issues',
      subtitle: 'Tap an issue to see the original spellings behind the number.',
      child:
          items.isEmpty
              ? const DaEmpty()
              : Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  for (final r in items)
                    Builder(
                      builder: (context) {
                        final id = (r['id'] ?? '').toString();
                        final open = _expanded == id;
                        return _rowCard(
                          onTap:
                              () => setState(() => _expanded = open ? '' : id),
                          children: [
                            Row(
                              children: [
                                Expanded(
                                  child: Text(
                                    (r['label'] ?? '').toString(),
                                    style: AdminTypography.body.copyWith(
                                      fontWeight: FontWeight.w600,
                                      color: AppColors.primary,
                                    ),
                                  ),
                                ),
                                Text(
                                  '${formatNumber(r['count'])} jobs',
                                  style: AdminTypography.body.copyWith(
                                    fontWeight: FontWeight.w700,
                                  ),
                                ),
                              ],
                            ),
                            const SizedBox(height: 4),
                            LayoutBuilder(
                              builder:
                                  (context, c) => Container(
                                    height: 6,
                                    width: c.maxWidth * numOf(r['count']) / max,
                                    decoration: BoxDecoration(
                                      color: AppColors.primary,
                                      borderRadius: BorderRadius.circular(3),
                                    ),
                                  ),
                            ),
                            _kv('Job type', (r['jobType'] ?? '').toString()),
                            _kv('Revenue', money(r['revenue'])),
                            _kv('%', formatNumber(r['percentage'])),
                            _kv('Top make', (r['topMake'] ?? '').toString()),
                            _kv('Top area', (r['topArea'] ?? '').toString()),
                            if (open)
                              Container(
                                width: double.infinity,
                                margin: const EdgeInsets.only(top: 6),
                                padding: const EdgeInsets.all(8),
                                color: AppColors.selection,
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    for (final raw in mapList(r['rawValues']))
                                      Text(
                                        '${(raw['raw'] ?? '').toString().isEmpty ? '(blank)' : raw['raw']} — ${formatNumber(raw['count'])}',
                                        style: AdminTypography.caption.copyWith(
                                          color: AppColors.textPrimary,
                                        ),
                                      ),
                                  ],
                                ),
                              ),
                            CardActions(
                              children: [
                                SmallAction(
                                  label: 'View jobs',
                                  icon: Icons.list_alt,
                                  onPressed: () {
                                    setState(() {
                                      _canonicalIssueId = id;
                                      _tab = 'jobs';
                                      _page = 1;
                                    });
                                    _loadTab();
                                  },
                                ),
                              ],
                            ),
                          ],
                        );
                      },
                    ),
                ],
              ),
    );
  }

  Widget _vehicles(Map d) {
    final models = mapList(d['models']);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        DaCard(
          title: 'Makes',
          subtitle: 'Jobs and revenue by make',
          child: BarList(
            rows: withShare(d['makes']),
            labelKey: 'make',
            labelTitle: 'Make',
            limit: 12,
            columns: [shareColumn, revenueColumn],
          ),
        ),
        DaCard(
          title: 'Top models',
          subtitle: 'With the issue seen most on each',
          child: BarList(
            rows: [
              for (final r in models)
                {
                  ...r,
                  'name': [r['make'], r['model']]
                      .where((x) => (x ?? '').toString().isNotEmpty)
                      .join(' ')
                      .ifEmpty('Unmapped'),
                },
            ],
            labelKey: 'name',
            labelTitle: 'Model',
            limit: 12,
            columns: [
              DaColumn('Top issue', (r) => (r['topIssue'] ?? '—').toString()),
            ],
          ),
        ),
        DaCard(
          title: 'Models',
          child:
              models.isEmpty
                  ? const DaEmpty()
                  : Column(
                    children: [
                      for (final r in models)
                        _rowCard(
                          children: [
                            Text(
                              '${r['make'] ?? ''} ${r['model'] ?? ''}'
                                  .trim()
                                  .ifEmpty('—'),
                              style: AdminTypography.body.copyWith(
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                            _kv('Jobs', formatNumber(r['count'])),
                            _kv('Top issue', (r['topIssue'] ?? '').toString()),
                            _kv(
                              'Raw spellings',
                              mapList(r['rawValues'])
                                  .map((x) => (x['raw'] ?? '').toString())
                                  .where((x) => x.isNotEmpty)
                                  .take(4)
                                  .join(' · '),
                            ),
                          ],
                        ),
                    ],
                  ),
        ),
      ],
    );
  }

  Widget _pager(Map d) {
    final limit = numOf(d['limit']) > 0 ? numOf(d['limit']).round() : 20;
    final total = numOf(d['total']).round();
    final pages = total == 0 ? 1 : (total / limit).ceil();
    final page = numOf(d['page']) > 0 ? numOf(d['page']).round() : _page;
    return Padding(
      padding: const EdgeInsets.only(top: 8),
      child: Row(
        children: [
          SmallAction(
            label: 'Previous',
            onPressed: _page <= 1 ? null : () => _setPage(_page - 1),
          ),
          Expanded(
            child: Text(
              'Page $page of $pages',
              textAlign: TextAlign.center,
              style: AdminTypography.caption,
            ),
          ),
          SmallAction(
            label: 'Next',
            onPressed:
                _page * limit >= total ? null : () => _setPage(_page + 1),
          ),
        ],
      ),
    );
  }

  Widget _customers(Map d) {
    final items = mapList(d['items']);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        DaCard(
          title: 'Most frequent customers',
          subtitle: 'Jobs in this period, on this page of the list',
          child: BarList(
            rows: items,
            labelKey: 'displayName',
            labelTitle: 'Customer',
            subKey: 'topIssue',
            valueKey: 'jobs',
            limit: 8,
            columns: [revenueColumn],
          ),
        ),
        DaCard(
          title: 'Repeat customers',
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              if (items.isEmpty) const DaEmpty(),
              for (final r in items)
                _rowCard(
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            (r['displayName'] ?? '').toString().ifEmpty('—'),
                            style: AdminTypography.body.copyWith(
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                        ),
                        Text(
                          '${formatNumber(r['jobs'])} jobs',
                          style: AdminTypography.body.copyWith(
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                      ],
                    ),
                    _kv('Phone key', (r['phoneKey'] ?? '').toString()),
                    _kv('Revenue', money(r['revenue'])),
                    _kv('Top issue', (r['topIssue'] ?? '').toString()),
                    _kv('Car', (r['topMake'] ?? '').toString()),
                    _kv('Name variants', formatNumber(r['nameVariantCount'])),
                  ],
                ),
              _pager(d),
            ],
          ),
        ),
      ],
    );
  }

  Widget _services(Map d) {
    final items = mapList(d['items']);
    final byRevenue = [
      for (final r in items)
        {
          ...r,
          'avgTicket':
              numOf(r['count']) > 0
                  ? numOf(r['revenue']) / numOf(r['count'])
                  : 0,
        },
    ]..sort((a, b) => numOf(b['revenue']).compareTo(numOf(a['revenue'])));
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        DaCard(
          title: 'Jobs by service',
          subtitle: 'How often each service is asked for',
          child: BarList(
            rows: withShare(items),
            labelKey: 'jobType',
            labelTitle: 'Service',
            limit: 12,
            columns: [shareColumn],
          ),
        ),
        DaCard(
          title: 'Revenue by service',
          subtitle: 'What each service brings in',
          child: BarList(
            rows: byRevenue,
            labelKey: 'jobType',
            labelTitle: 'Service',
            valueKey: 'revenue',
            valueTitle: 'Revenue',
            valueFormat: formatMoney,
            limit: 12,
            columns: [ticketColumn],
          ),
        ),
        DaCard(
          title: 'Services',
          child:
              items.isEmpty
                  ? const DaEmpty()
                  : Column(
                    children: [
                      for (final r in items)
                        _rowCard(
                          children: [
                            Row(
                              children: [
                                Expanded(
                                  child: Text(
                                    (r['jobType'] ?? '').toString().ifEmpty(
                                      '—',
                                    ),
                                    style: AdminTypography.body.copyWith(
                                      fontWeight: FontWeight.w600,
                                    ),
                                  ),
                                ),
                                Text(
                                  '${formatNumber(r['count'])} jobs',
                                  style: AdminTypography.body.copyWith(
                                    fontWeight: FontWeight.w700,
                                  ),
                                ),
                              ],
                            ),
                            _kv('Revenue', money(r['revenue'])),
                            _kv(
                              'Nested issues',
                              mapList(r['issues'])
                                  .map(
                                    (x) =>
                                        '${x['label']} (${formatNumber(x['count'])})',
                                  )
                                  .join(' · '),
                            ),
                          ],
                        ),
                    ],
                  ),
        ),
      ],
    );
  }

  Widget _time(Map d) {
    final hours = mapList(d['hours']);
    final max = hours.fold<double>(
      1,
      (m, r) => numOf(r['count']) > m ? numOf(r['count']) : m,
    );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        BusyTimesCard(time: d),
        HourCard(hours: d['hours']),
        WeekdayCard(weekdays: d['weekdays']),
        Container(
          margin: const EdgeInsets.only(bottom: AppSpacing.md),
          decoration: AppDecorations.card(),
          child: ExpansionTile(
            shape: const Border(),
            collapsedShape: const Border(),
            title: Text(
              'Hour of day as a table',
              style: AdminTypography.body.copyWith(fontWeight: FontWeight.w600),
            ),
            childrenPadding: const EdgeInsets.fromLTRB(14, 0, 14, 12),
            children: [
              for (final r in hours)
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 2),
                  child: Row(
                    children: [
                      SizedBox(
                        width: 36,
                        child: Text(
                          formatNumber(r['hour']),
                          style: AdminTypography.caption,
                        ),
                      ),
                      SizedBox(
                        width: 40,
                        child: Text(
                          formatNumber(r['count']),
                          style: AdminTypography.caption.copyWith(
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ),
                      Expanded(
                        child: LayoutBuilder(
                          builder:
                              (context, c) => Align(
                                alignment: Alignment.centerLeft,
                                child: Container(
                                  height: 6,
                                  width: c.maxWidth * numOf(r['count']) / max,
                                  decoration: BoxDecoration(
                                    color: AppColors.primary,
                                    borderRadius: BorderRadius.circular(3),
                                  ),
                                ),
                              ),
                        ),
                      ),
                    ],
                  ),
                ),
            ],
          ),
        ),
      ],
    );
  }

  Widget _confidence(dynamic value) {
    final score = numOf(value);
    final color =
        score >= 0.85
            ? AppColors.success
            : (score < 0.6 ? AppColors.danger : AppColors.warning);
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.1),
        borderRadius: BorderRadius.circular(999),
      ),
      child: Text(
        '${(score * 100).round()}%',
        style: AdminTypography.caption.copyWith(
          color: color,
          fontWeight: FontWeight.w700,
        ),
      ),
    );
  }

  Widget _quality(Map d) {
    final items = mapList(d['items']);
    return DaCard(
      title: 'Data quality',
      action: Align(
        alignment: Alignment.centerLeft,
        child: _pill('Field: $_qualityField', false, () async {
          final v = await _pick('Field', [
            for (final f in kQualityFields) (f, f),
          ], _qualityField);
          if (v != null) _setFilter(() => _qualityField = v);
        }),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (items.isEmpty) const DaEmpty('No dirty clusters for this field.'),
          for (final r in items)
            _rowCard(
              children: [
                _kv('Raw', jsonEncode(r['raw'])),
                _kv('Suggested', suggestedText(r['suggested'])),
                Padding(
                  padding: const EdgeInsets.only(top: 4),
                  child: Wrap(
                    spacing: 4,
                    runSpacing: 4,
                    crossAxisAlignment: WrapCrossAlignment.center,
                    children: [
                      Text(
                        'Confidence',
                        style: AdminTypography.caption.copyWith(
                          color: AppColors.muted,
                        ),
                      ),
                      _confidence(r['confidence']),
                      const SizedBox(width: 12),
                      Text(
                        'Jobs: ${formatNumber(r['jobCount'])}',
                        style: AdminTypography.caption.copyWith(
                          color: AppColors.textPrimary,
                        ),
                      ),
                    ],
                  ),
                ),
                CardActions(
                  children: [
                    SmallAction(
                      label: 'Preview',
                      icon: Icons.visibility_outlined,
                      loading: _previewing == jsonEncode(r['raw']),
                      onPressed: _applying ? null : () => _openPreview(r),
                    ),
                  ],
                ),
              ],
            ),
          const SizedBox(height: AppSpacing.md),
          Text(
            'Add issue alias',
            style: AdminTypography.heading.copyWith(fontSize: 16),
          ),
          const SizedBox(height: 8),
          TextField(
            controller: _aliasCtrl,
            decoration: const InputDecoration(
              hintText: 'Alias (EN or Arabic)',
              isDense: true,
            ),
            onChanged: (_) => setState(() {}),
          ),
          const SizedBox(height: 8),
          _pill(
            _issueCatalog
                    .where((s) => s['id']?.toString() == _aliasIssue)
                    .map((s) => s['label'].toString())
                    .firstOrNull ??
                'Canonical issue',
            _aliasIssue.isNotEmpty,
            () async {
              final v = await _pick('Canonical issue', [
                for (final s in _issueCatalog)
                  (s['id'].toString(), (s['label'] ?? '').toString()),
              ], _aliasIssue);
              if (v != null) setState(() => _aliasIssue = v);
            },
          ),
          const SizedBox(height: 8),
          Align(
            alignment: Alignment.centerLeft,
            child: SmallAction(
              label: 'Save alias',
              primary: true,
              loading: _aliasing,
              onPressed:
                  _aliasCtrl.text.trim().isEmpty || _aliasIssue.isEmpty
                      ? null
                      : _saveAlias,
            ),
          ),
        ],
      ),
    );
  }

  Widget _jobs(Map d) {
    final items = mapList(d['items']);
    return DaCard(
      title: 'Jobs behind this filter',
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (items.isEmpty) const DaEmpty(),
          for (final r in items)
            Builder(
              builder: (context) {
                final id = (r['id'] ?? '').toString();
                final ref = (r['jobReference'] ?? '').toString();
                return _rowCard(
                  onTap: () => _openJob(id),
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            ref.isNotEmpty
                                ? ref
                                : (id.length > 6
                                    ? id.substring(id.length - 6)
                                    : id),
                            style: AdminTypography.body.copyWith(
                              fontWeight: FontWeight.w700,
                              color: AppColors.primary,
                            ),
                          ),
                        ),
                        Text(
                          money(r['price']),
                          style: AdminTypography.body.copyWith(
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ],
                    ),
                    _kv('Customer', (r['clientName'] ?? '').toString()),
                    _kv('Raw issue', (r['rawIssue'] ?? '').toString()),
                    _kv(
                      'Cleaned issue',
                      (r['canonicalIssue'] ?? '').toString(),
                    ),
                    _kv('Raw vehicle', (r['rawVehicle'] ?? '').toString()),
                    _kv(
                      'Cleaned vehicle',
                      (r['canonicalVehicle'] ?? '').toString(),
                    ),
                  ],
                );
              },
            ),
          _pager(d),
        ],
      ),
    );
  }
}

extension on String {
  String ifEmpty(String other) => isEmpty ? other : this;
}
